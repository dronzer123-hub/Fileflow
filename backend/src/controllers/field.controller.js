import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { FieldDefinition } from "../models/FieldDefinition.js";
import { ExtractionResult } from "../models/ExtractionResult.js";

const isAdmin = (req) => req.user?.role === "admin";

// What the review form needs. Admins also see the matching words and the active flag.
const present = (definition, { admin }) => ({
    key: definition.key,
    displayLabel: definition.displayLabel,
    dataType: definition.dataType,
    category: definition.category,
    ...(admin ? { synonyms: definition.synonyms ?? [], isActive: definition.isActive !== false } : {}),
});

const bodyOf = (req) => req.validated?.body ?? req.body;
const queryOf = (req) => req.validated?.query ?? {};
const keyOf = (req) => req.validated?.params?.key ?? req.params.key;

// Two active definitions sharing a synonym would make the parser's choice arbitrary
const findSynonymConflict = (synonyms, exceptKey) => {
    if (!synonyms?.length) return null;
    const filter = { isActive: true, synonyms: { $in: synonyms } };
    if (exceptKey) filter.key = { $ne: exceptKey };
    return FieldDefinition.findOne(filter).select("key synonyms").lean();
};

const conflictError = (conflict, synonyms) => {
    const shared = (conflict.synonyms ?? []).filter((word) => synonyms.includes(word));
    return ApiError.conflict(`The label "${shared[0] ?? synonyms[0]}" is already used by the field "${conflict.key}".`);
};

// Database errors that mean "the request was wrong", not "the server broke"
const translateDbError = (error) => {
    if (error?.code === 11000) return ApiError.conflict("A field with this key already exists.");
    if (error?.name === "ValidationError") {
        const details = Object.values(error.errors ?? {}).map((item) => ({ field: item.path, message: item.message }));
        return ApiError.badRequest("Validation failed.", details);
    }
    return error;
};

// ---------------------------------------------------------------- GET /api/fields
export const listFields = asyncHandler(async (req, res) => {
    const admin = isAdmin(req);
    // Only admins may see retired definitions
    const includeInactive = admin && queryOf(req).includeInactive === true;

    const definitions = await FieldDefinition.find(includeInactive ? {} : { isActive: { $ne: false } })
        .sort({ category: 1, displayLabel: 1 })
        .lean();

    res.json({ success: true, data: { fields: definitions.map((definition) => present(definition, { admin })) } });
});

// ---------------------------------------------------------------- POST /api/fields (admin)
export const createField = asyncHandler(async (req, res) => {
    const body = bodyOf(req);

    const existing = await FieldDefinition.findOne({ key: body.key }).select("isActive").lean();
    if (existing) {
        throw ApiError.conflict(
            existing.isActive === false
                ? `The field "${body.key}" exists but is deactivated. Reactivate it instead of creating it again.`
                : `A field with the key "${body.key}" already exists.`
        );
    }

    const conflict = await findSynonymConflict(body.synonyms);
    if (conflict) throw conflictError(conflict, body.synonyms);

    let created;
    try {
        created = await FieldDefinition.create({ ...body, isActive: true });
    } catch (error) {
        throw translateDbError(error);
    }

    res.status(201).json({
        success: true,
        message: "Field added. Workers pick it up within a few minutes.",
        data: { field: present(created.toObject ? created.toObject() : created, { admin: true }) },
    });
});

// ---------------------------------------------------------------- PUT /api/fields/:key (admin)
export const updateField = asyncHandler(async (req, res) => {
    const key = keyOf(req);
    const body = bodyOf(req);

    const current = await FieldDefinition.findOne({ key }).lean();
    if (!current) throw ApiError.notFound("Field not found.");

    // Re-check labels whenever the result will be an active definition and its labels or state changed
    const willBeActive = body.isActive ?? current.isActive !== false;
    const synonymsAfter = body.synonyms ?? current.synonyms ?? [];
    if (willBeActive && (body.synonyms !== undefined || body.isActive === true)) {
        const conflict = await findSynonymConflict(synonymsAfter, key);
        if (conflict) throw conflictError(conflict, synonymsAfter);
    }

    let updated;
    try {
        updated = await FieldDefinition.findOneAndUpdate({ key }, { $set: body }, { new: true, runValidators: true }).lean();
    } catch (error) {
        throw translateDbError(error);
    }
    if (!updated) throw ApiError.notFound("Field not found.");

    res.json({
        success: true,
        message: "Field updated. Workers pick up the change within a few minutes.",
        data: { field: present(updated, { admin: true }) },
    });
});

// ---------------------------------------------------------------- DELETE /api/fields/:key (admin)
// Never removes anything: old results may still use the key. It only stops the field being offered.
export const deactivateField = asyncHandler(async (req, res) => {
    const key = keyOf(req);

    const updated = await FieldDefinition.findOneAndUpdate({ key }, { $set: { isActive: false } }, { new: true }).lean();
    if (!updated) throw ApiError.notFound("Field not found.");

    res.json({
        success: true,
        message: "Field deactivated. Existing results keep their values.",
        data: { field: present(updated, { admin: true }) },
    });
});

// ---------------------------------------------------------------- GET /api/fields/unknown-labels (admin)
/**
 * Labels the parser found on invoices that the registry does not know, most frequent first.
 * Each row comes with a ready-made `suggestion` that can be sent to POST /api/fields as it is.
 * "edited" counts how many of those values a reviewer also corrected or added by hand,
 * which is a good sign the label is a real field and not noise.
 */
export const listUnknownLabels = asyncHandler(async (req, res) => {
    const { limit = 20, minCount = 2 } = queryOf(req);

    // Keys already in the registry (active or not) are not "unknown" any more,
    // even though older results still have them marked as unknown
    const registryKeys = (await FieldDefinition.find().select("key").lean()).map((definition) => definition.key);

    const rows = await ExtractionResult.aggregate([
        { $unwind: "$extraFields" },
        { $match: { "extraFields.isKnown": false, "extraFields.key": { $nin: registryKeys } } },
        {
            $group: {
                _id: "$extraFields.key",
                label: { $first: "$extraFields.label" },
                invoices: { $sum: 1 },
                edited: { $sum: { $cond: [{ $eq: ["$extraFields.edited", true] }, 1, 0] } },
                values: { $push: "$extraFields.value" },
            },
        },
        { $match: { invoices: { $gte: minCount } } },
        { $sort: { invoices: -1, edited: -1, _id: 1 } },
        { $limit: limit },
        { $project: { _id: 0, key: "$_id", label: 1, invoices: 1, edited: 1, sampleValues: { $slice: ["$values", 3] } } },
    ]);

    const labels = rows.map((row) => ({
        key: row.key,
        label: row.label,
        invoices: row.invoices,
        edited: row.edited,
        sampleValues: row.sampleValues,
        suggestion: {
            key: row.key,
            displayLabel: row.label,
            dataType: "text",
            category: "other",
            synonyms: [String(row.label ?? "").toLowerCase().replace(/\s+/g, " ").replace(/\s*:+\s*$/, "").trim()].filter(Boolean),
        },
    }));

    res.json({ success: true, data: { labels, minCount, limit } });
});