import { Job } from "../models/Job.js";
import { ExtractionResult } from "../models/ExtractionResult.js";

/*
 * Duplicate detection. Two independent signals:
 *   1. same file    - identical bytes (SHA-256 stored on the job at upload)
 *   2. same invoice - same invoice number AND at least two of: vendor, date, total.
 *                     This also catches a re-scan or a photo of an invoice already uploaded.
 *                     The number alone is not enough: many vendors use "INV-001".
 * It is worked out when asked for, so it stays right after review corrections and deletions.
 * Every query starts from the owner's jobs: one user never sees another's files.
 */

const MAX_MATCHES = 5;
const SEPARATORS = "[\\s\\-_/\\\\.#:|,()]*";
const SEPARATOR_REGEX = new RegExp(SEPARATORS.slice(0, -1), "g");
const RESULT_FIELDS = "job invoiceNumber invoiceDate vendorName totalAmount currency";

export const numberKey = (value) => String(value ?? "").toLowerCase().replace(SEPARATOR_REGEX, "");

const COMPANY_SUFFIX = /\b(?:pvt|private|ltd|limited|inc|llc|llp|co|corp|corporation|company)\b/g;
export const vendorKey = (value) =>
    String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(COMPANY_SUFFIX, "").replace(/\s+/g, "");

const dayOf = (value) => (value ? new Date(value).toISOString().slice(0, 10) : "");

export const isSameInvoice = (a, b) => {
    const key = numberKey(a?.invoiceNumber);
    if (key.length < 2 || key !== numberKey(b?.invoiceNumber)) return false;

    let agreeing = 0;
    if (vendorKey(a.vendorName) && vendorKey(a.vendorName) === vendorKey(b.vendorName)) agreeing++;
    if (dayOf(a.invoiceDate) && dayOf(a.invoiceDate) === dayOf(b.invoiceDate)) agreeing++;

    const sameCurrency = !a.currency || !b.currency || a.currency === b.currency;
    if (sameCurrency && typeof a.totalAmount === "number" && typeof b.totalAmount === "number" && Math.abs(a.totalAmount - b.totalAmount) < 0.01) agreeing++;

    return agreeing >= 2;
};

const match = (other, reason) => ({
    jobId: String(other._id),
    originalName: other.originalName,
    createdAt: other.createdAt,
    reason, // "same_file" | "same_invoice"
});

/**
 * For many jobs at once (the export). Pure: no database.
 *   jobs: [{ _id, originalName, fileHash, createdAt }]   results: Map(jobId string -> result)
 * Returns Map(jobId string -> [match]) holding only the jobs that have a duplicate.
 */
export const groupDuplicates = (jobs, results) => {
    const byHash = new Map();
    const byNumber = new Map();
    const add = (map, key, job) => (map.has(key) ? map.get(key).push(job) : map.set(key, [job]));

    for (const job of jobs) {
        if (job.fileHash) add(byHash, job.fileHash, job);
        const key = numberKey(results.get(String(job._id))?.invoiceNumber);
        if (key.length >= 2) add(byNumber, key, job);
    }

    const out = new Map();
    for (const job of jobs) {
        const id = String(job._id);
        const found = new Map();
        for (const other of byHash.get(job.fileHash) ?? []) {
            if (String(other._id) !== id) found.set(String(other._id), match(other, "same_file"));
        }
        const result = results.get(id);
        for (const other of byNumber.get(numberKey(result?.invoiceNumber)) ?? []) {
            const otherId = String(other._id);
            if (otherId !== id && !found.has(otherId) && isSameInvoice(result, results.get(otherId))) {
                found.set(otherId, match(other, "same_invoice"));
            }
        }
        if (found.size) out.set(id, [...found.values()]);
    }
    return out;
};

/**
 * Duplicates of ONE job.
 *   job          { _id, fileHash }
 *   result       its extraction result (may be null)
 *   earlierOnly  only jobs uploaded before this one (the worker: the first copy is the original)
 */
export const findDuplicates = async ({ ownerId, job, result, earlierOnly = false }) => {
    // ObjectIds grow with time, so "_id less than mine" means "uploaded before me"
    const others = { owner: ownerId, _id: earlierOnly ? { $lt: job._id } : { $ne: job._id } };
    const found = new Map();

    if (job.fileHash) {
        const sameFile = await Job.find({ ...others, fileHash: job.fileHash })
            .select("originalName createdAt")
            .sort({ _id: 1 })
            .limit(MAX_MATCHES)
            .lean();
        for (const other of sameFile) found.set(String(other._id), match(other, "same_file"));
    }

    const key = numberKey(result?.invoiceNumber);
    if (key.length >= 2 && found.size < MAX_MATCHES) {
        const jobIds = await Job.find(others).distinct("_id");
        // "INV-001", "inv 001" and "INV001" are the same number
        const pattern = `^${SEPARATORS}${[...key].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(SEPARATORS)}${SEPARATORS}$`;
        const candidates = await ExtractionResult.find({ job: { $in: jobIds }, invoiceNumber: { $regex: pattern, $options: "i" } })
            .select(RESULT_FIELDS)
            .lean();
        const matching = candidates.filter((other) => isSameInvoice(result, other)).map((other) => other.job);

        if (matching.length) {
            const jobs = await Job.find({ _id: { $in: matching }, owner: ownerId }).select("originalName createdAt").sort({ _id: 1 }).lean();
            for (const other of jobs) {
                if (found.size >= MAX_MATCHES) break;
                if (!found.has(String(other._id))) found.set(String(other._id), match(other, "same_invoice"));
            }
        }
    }

    return [...found.values()];
};
