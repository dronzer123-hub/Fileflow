import { ExtractionResult } from "../models/ExtractionResult.js";
import { Job } from "../models/Job.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { recordEvent } from "./event.service.js";
import { rememberVendor, suggestFromKnown } from "./vendorMemory.service.js";

/** Map(job id -> suggested vendor) for those of the owner's invoices in `jobIds` that have no vendor. */
export const suggestVendors = async ({ ownerId, jobIds }) => {
    if (!jobIds.length) return new Map();
    const completed = await Job.find({ owner: ownerId, status: "completed" }).distinct("_id");
    const fields = "job vendorName extraFields +rawText";
    const [missing, known] = await Promise.all([
        ExtractionResult.find({ job: { $in: jobIds } }).select(fields).lean(),
        ExtractionResult.find({ job: { $in: completed }, vendorName: { $nin: [null, ""] } }).select(fields).sort({ _id: -1 }).limit(500).lean(),
    ]);
    return suggestFromKnown(missing.filter((r) => !r.vendorName), known);
};

/** Fills in the vendor of a completed invoice that has none. */
export const setVendor = async ({ jobId, ownerId, vendorName }) => {
    // Another user's job and a missing job are the same 404
    const job = await Job.findOne({ _id: jobId, owner: ownerId }).select("status").lean();
    if (!job) throw ApiError.notFound("Job not found.");
    // one still waiting for review has other things to check: it goes through the review form
    if (job.status !== "completed") throw ApiError.conflict("Open this invoice and review it instead.");

    const result = await ExtractionResult.findOne({ job: job._id }).select("+rawText").lean();
    if (!result) throw ApiError.conflict("This job has no extraction result.");
    if (result.vendorName) throw ApiError.conflict("This invoice already has a vendor.");

    const saved = await ExtractionResult.findOneAndUpdate(
        { _id: result._id, __v: result.__v },
        {
            $set: { vendorName, "fieldConfidence.vendorName": 1, reviewedBy: ownerId, reviewedAt: new Date() },
            $pull: { validationErrors: "Vendor is missing." },
            $push: { corrections: { field: "vendorName", oldValue: null, newValue: vendorName, changeType: "added", at: new Date() } },
            $inc: { __v: 1 },
        },
        { new: true, runValidators: true }
    ).lean();
    if (!saved) throw ApiError.conflict("This result was changed just now. Reload and try again.");

    await rememberVendor({ ownerId, result, vendorName, log: logger });
    await recordEvent(job._id, "reviewed", "Vendor filled in.", { fields: ["vendorName"] });
    return { vendorName };
};
