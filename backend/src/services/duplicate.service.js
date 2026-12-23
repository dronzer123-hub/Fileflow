import { Job } from "../models/Job.js";
import { ExtractionResult } from "../models/ExtractionResult.js";

/*
 * Duplicate detection. Two independent signals:
 *   1. same file    - identical bytes (SHA-256 stored on the job at upload)
 *   2. same invoice - decided by the first of these that BOTH invoices have:
 *        a. invoice number (a match is dropped if the other details contradict it)
 *        b. invoice date, backed by the total (or by the vendor when a total is missing)
 *        c. total amount, when there is no number or date to compare
 *      File names are never compared.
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

// true = both have it and it matches, false = both have it and it differs, null = cannot compare
const compare = (a, b) => (a && b ? a === b : null);

const compareTotals = (a, b) => {
    if (typeof a?.totalAmount !== "number" || typeof b?.totalAmount !== "number") return null;
    if (a.currency && b.currency && a.currency !== b.currency) return false;
    return Math.abs(a.totalAmount - b.totalAmount) < 0.01;
};

const usableNumber = (value) => {
    const key = numberKey(value);
    return key.length >= 2 ? key : "";
};

export const isSameInvoice = (a, b) => {
    if (!a || !b) return false;
    const vendor = compare(vendorKey(a.vendorName), vendorKey(b.vendorName));
    const date = compare(dayOf(a.invoiceDate), dayOf(b.invoiceDate));
    const total = compareTotals(a, b);

    const number = compare(usableNumber(a.invoiceNumber), usableNumber(b.invoiceNumber));
    if (number !== null) {
        if (!number) return false;
        // Many vendors use "INV-001": another vendor needs both date and total to agree
        if (vendor === false) return date === true && total === true;
        return date === true || total === true || (date === null && total === null);
    }

    if (vendor === false) return false;
    if (date !== null) return date && (total === true || (total === null && vendor === true));
    return total === true;
};

const match = (other, reason) => ({
    jobId: String(other._id),
    originalName: other.originalName,
    createdAt: other.createdAt,
    reason, // "same_file" | "same_invoice"
});

const detailKeys = (result) => [
    usableNumber(result?.invoiceNumber) && `n:${usableNumber(result.invoiceNumber)}`,
    dayOf(result?.invoiceDate) && `d:${dayOf(result.invoiceDate)}`,
    typeof result?.totalAmount === "number" && `t:${result.totalAmount.toFixed(2)}`,
].filter(Boolean);

/**
 * For many jobs at once (the export). Pure: no database.
 *   jobs: [{ _id, originalName, fileHash, createdAt }]   results: Map(jobId string -> result)
 * Returns Map(jobId string -> [match]) holding only the jobs that have a duplicate.
 */
export const groupDuplicates = (jobs, results) => {
    const byHash = new Map();
    const byDetail = new Map(); // number, date or total -> jobs worth comparing
    const add = (map, key, job) => (map.has(key) ? map.get(key).push(job) : map.set(key, [job]));

    for (const job of jobs) {
        if (job.fileHash) add(byHash, job.fileHash, job);
        for (const key of detailKeys(results.get(String(job._id)))) add(byDetail, key, job);
    }

    const out = new Map();
    for (const job of jobs) {
        const id = String(job._id);
        const found = new Map();
        for (const other of byHash.get(job.fileHash) ?? []) {
            if (String(other._id) !== id) found.set(String(other._id), match(other, "same_file"));
        }
        const result = results.get(id);
        for (const other of detailKeys(result).flatMap((key) => byDetail.get(key) ?? [])) {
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

    const clauses = [];
    const key = usableNumber(result?.invoiceNumber);
    if (key) {
        // "INV-001", "inv 001" and "INV001" are the same number
        const pattern = `^${SEPARATORS}${[...key].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(SEPARATORS)}${SEPARATORS}$`;
        clauses.push({ invoiceNumber: { $regex: pattern, $options: "i" } });
    }
    const day = dayOf(result?.invoiceDate);
    if (day) {
        const start = new Date(`${day}T00:00:00.000Z`);
        clauses.push({ invoiceDate: { $gte: start, $lt: new Date(start.getTime() + 86_400_000) } });
    }
    if (typeof result?.totalAmount === "number") {
        clauses.push({ totalAmount: { $gt: result.totalAmount - 0.01, $lt: result.totalAmount + 0.01 } });
    }

    if (clauses.length && found.size < MAX_MATCHES) {
        const jobIds = await Job.find(others).distinct("_id");
        const candidates = await ExtractionResult.find({ job: { $in: jobIds }, $or: clauses })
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
