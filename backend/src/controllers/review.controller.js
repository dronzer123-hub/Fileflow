import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { Job } from "../models/Job.js";
import { ExtractionResult } from "../models/ExtractionResult.js";
import { recordEvent } from "../services/event.service.js";
import { getFieldRegistry } from "../pipeline/fieldRegistry.js";
import { convertByType } from "../pipeline/normalizer/index.js";
import { validateInvoice } from "../pipeline/validation/validator.js";
import { rememberVendor } from "../services/vendorMemory.service.js";

const CORE_FIELDS = ["invoiceNumber", "invoiceDate", "vendorName", "totalAmount", "currency"];
const REQUIRED_FIELDS = ["invoiceNumber", "invoiceDate", "vendorName", "totalAmount"]; // a completed invoice must have these
const MAX_EXTRA_FIELDS = 50; // same limit as the ExtractionResult model

const FIELD_NAMES = {
    invoiceNumber: "Invoice number",
    invoiceDate: "Invoice date",
    vendorName: "Vendor",
    totalAmount: "Total amount",
};

// ---------------------------------------------------------------- small helpers
const isEmpty = (value) => value === null || value === undefined || value === "";
const same = (a, b) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);
// Dates are stored in corrections as YYYY-MM-DD: readable, and no time zone surprises
const plain = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : value ?? null);
const prettify = (key) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// The typed value for an extra whose key the registry knows (the same conversion the pipeline uses)
const typed = (definition, value) => {
    const dataType = definition?.dataType ?? "text";
    if (dataType === "text") return { parsedValue: null, valueType: "text" };
    const parsedValue = convertByType(dataType, value);
    return parsedValue === null ? { parsedValue: null, valueType: "text" } : { parsedValue, valueType: dataType };
};

// ---------------------------------------------------------------- the pure part (no database)
/**
 * Compares the submitted values with the stored result and works out everything that must change.
 *   result  the stored ExtractionResult (plain object)
 *   body    req.validated.body from review.schema.js
 * Returns { set, corrections, summary, validationErrors }
 * Throws ApiError when the result could not be completed (required fields missing, too many extras).
 */
export const buildReviewUpdate = ({ result, body, registry = [], now = new Date() }) => {
    const corrections = [];
    const set = {};
    const summary = { fields: [], extrasAdded: [], extrasEdited: [], extrasRemoved: [], extrasIgnored: [] };

    // ---- core fields
    const nextFields = Object.fromEntries(CORE_FIELDS.map((field) => [field, result[field] ?? null]));

    for (const [field, value] of Object.entries(body.fields ?? {})) {
        const old = result[field] ?? null;
        if (same(old, value)) continue; // submitted but unchanged: not a correction

        corrections.push({ field, oldValue: plain(old), newValue: plain(value), changeType: isEmpty(old) ? "added" : "edited", at: now });
        set[field] = value;
        set[`fieldConfidence.${field}`] = 1; // a person checked it
        nextFields[field] = value;
        summary.fields.push(field);
    }

    // ---- extra fields
    const definitions = new Map((registry ?? []).map((definition) => [definition.key, definition]));
    const extras = (result.extraFields ?? []).map((extra) => ({ ...extra }));

    for (const { key, label, value } of body.extraFields?.set ?? []) {
        const definition = definitions.get(key);
        const index = extras.findIndex((extra) => extra.key === key);

        if (index === -1) {
            extras.push({
                key,
                label: label ?? definition?.displayLabel ?? prettify(key),
                value,
                ...typed(definition, value),
                confidence: 1,
                isKnown: Boolean(definition),
                edited: true,
            });
            corrections.push({ field: `extraFields.${key}`, oldValue: null, newValue: value, changeType: "added", at: now });
            summary.extrasAdded.push(key);
        } else if (extras[index].value !== value) {
            corrections.push({ field: `extraFields.${key}`, oldValue: extras[index].value, newValue: value, changeType: "edited", at: now });
            extras[index] = { ...extras[index], label: label ?? extras[index].label, value, ...typed(definition, value), confidence: 1, edited: true };
            summary.extrasEdited.push(key);
        }
    }

    for (const key of body.extraFields?.remove ?? []) {
        const index = extras.findIndex((extra) => extra.key === key);
        if (index === -1) {
            summary.extrasIgnored.push(key); // already gone: removing it again is harmless
            continue;
        }
        corrections.push({ field: `extraFields.${key}`, oldValue: extras[index].value, newValue: null, changeType: "removed", at: now });
        extras.splice(index, 1);
        summary.extrasRemoved.push(key);
    }

    if (extras.length > MAX_EXTRA_FIELDS) {
        throw ApiError.badRequest(`An invoice can have at most ${MAX_EXTRA_FIELDS} extra fields (this change would make ${extras.length}).`);
    }
    if (summary.extrasAdded.length || summary.extrasEdited.length || summary.extrasRemoved.length) set.extraFields = extras;

    // ---- line items (the table is replaced as a whole)
    const stored = result.lineItems ?? [];
    let lineItems = stored;
    if (body.lineItems) {
        const clean = (item) => ({
            description: item.description || undefined,
            quantity: item.quantity ?? undefined,
            unitPrice: item.unitPrice ?? undefined,
            amount: item.amount ?? undefined,
        });
        const next = body.lineItems.map((item) => ({ ...clean(item), extraColumns: stored[item.row]?.extraColumns }));
        if (JSON.stringify(next.map(clean)) !== JSON.stringify(stored.map(clean))) {
            lineItems = next;
            set.lineItems = next;
            corrections.push({ field: "lineItems", oldValue: stored.map(clean), newValue: next.map(clean), changeType: "edited", at: now });
            summary.lineItems = true;
        }
    }

    // ---- a reviewed invoice must at least have its three key values
    const missing = REQUIRED_FIELDS.filter((field) => isEmpty(nextFields[field]));
    if (missing.length) {
        throw ApiError.badRequest(
            "Fill in the missing fields before completing the review.",
            missing.map((field) => ({ field: `fields.${field}`, message: `${FIELD_NAMES[field]} is required.` }))
        );
    }

    // ---- re-run validation on the corrected values. Anything left (an old date, items that do not
    // add up) is kept as a note: the person has seen the invoice, so it does not block completion.
    const validationErrors = validateInvoice({
        fields: nextFields,
        lineItems,
        extraFields: extras,
        registry,
        text: result.rawText,
    });
    set.validationErrors = validationErrors;

    return { set, corrections, summary, validationErrors };
};

// ---------------------------------------------------------------- the handler
const REVIEWABLE = ["needs_review", "completed"]; // completed jobs can be corrected again

export const submitReview = asyncHandler(async (req, res) => {
    const jobId = req.validated?.params?.id ?? req.params.id;
    const ownerId = req.user._id;

    // Another user's job and a missing job are the same 404
    const job = await Job.findOne({ _id: jobId, owner: ownerId }).select("status finishedAt").lean();
    if (!job) throw ApiError.notFound("Job not found.");

    if (job.status === "queued" || job.status === "processing") {
        throw ApiError.conflict("This job is still being processed. Review it when it has finished.");
    }
    if (!REVIEWABLE.includes(job.status)) {
        throw ApiError.conflict("This job failed, so there is nothing to review. Retry it first.");
    }

    const [result, registry] = await Promise.all([
        ExtractionResult.findOne({ job: job._id }).select("+rawText").lean(),
        getFieldRegistry(),
    ]);
    if (!result) throw ApiError.conflict("This job has no extraction result to review.");

    const { set, corrections, summary, validationErrors } = buildReviewUpdate({
        result,
        body: req.validated.body,
        registry,
    });

    const reviewedAt = new Date();
    set.reviewedBy = ownerId;
    set.reviewedAt = reviewedAt;

    // Saved only if nobody changed the result since we read it (__v is the version we read);
    // two people (or two tabs) submitting at once cannot overwrite each other's corrections
    const saved = await ExtractionResult.findOneAndUpdate(
        { _id: result._id, __v: result.__v },
        { $set: set, $push: { corrections: { $each: corrections } }, $inc: { __v: 1 } },
        { new: true, runValidators: true }
    ).lean();
    if (!saved) throw ApiError.conflict("This result was changed while you were editing it. Reload it and try again.");

    // needs_review -> completed (or completed stays completed)
    const updatedJob = await Job.findOneAndUpdate(
        { _id: job._id, owner: ownerId, status: { $in: REVIEWABLE } },
        { $set: { status: "completed", lastError: null, finishedAt: job.finishedAt ?? reviewedAt } },
        { new: true }
    ).lean();
    if (!updatedJob) {
        logger.warn({ jobId: job._id }, "Job changed while its review was being saved");
        throw ApiError.conflict("The job changed while you were saving. Reload it and check the result.");
    }

    if (summary.fields.includes("vendorName")) {
        await rememberVendor({ ownerId, result, vendorName: saved.vendorName, log: logger });
    }

    await recordEvent(job._id, "reviewed", corrections.length ? "Reviewed and corrected." : "Reviewed and confirmed without changes.", {
        corrections: corrections.length,
        fields: summary.fields,
        extrasAdded: summary.extrasAdded,
        extrasEdited: summary.extrasEdited,
        extrasRemoved: summary.extrasRemoved,
        remainingValidationNotes: validationErrors.length,
    });

    res.json({
        success: true,
        message: corrections.length ? "Review saved." : "Confirmed. No changes were needed.",
        data: {
            job: { id: updatedJob._id, status: updatedJob.status },
            result: {
                ...Object.fromEntries(CORE_FIELDS.map((field) => [field, saved[field] ?? null])),
                extraFields: saved.extraFields ?? [],
                lineItems: saved.lineItems ?? [],
                fieldConfidence: saved.fieldConfidence ?? {},
                validationErrors,
                reviewedAt,
            },
            correctionsAdded: corrections.length,
        },
    });
});