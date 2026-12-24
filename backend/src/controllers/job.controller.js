import { pipeline } from "node:stream/promises";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { verifyUploadedFile } from "../utils/fileTypeDetector.js";
import { saveFile, deleteFile, getFileStream } from "../services/storage.service.js";
import * as jobService from "../services/job.service.js";
import * as exportService from "../services/export.service.js";
import { hashFile } from "../utils/fileHash.js";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import { ingestFiles } from "../services/ingest.service.js";
import { ingestZip } from "../services/zip.service.js";
import { Job } from "../models/Job.js";
import * as vendorService from "../services/vendor.service.js";
import { getInsights } from "../services/insights.service.js";

// The fields the client needs for a job in a list, after an upload, or after a retry.
// Never storagePath, storedName or queueJobId: where files live on the server is private.
const toJobSummary = (job) => ({
    id: job._id,
    originalName: job.originalName,
    mimeType: job.mimeType,
    sizeBytes: job.sizeBytes,
    jobType: job.jobType,
    status: job.status,
    attempts: job.attempts,
    lastError: job.lastError ?? null,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt ?? null,
    paidAt: job.paidAt ?? null,
});

const toJobDetail = (job) => ({
    ...toJobSummary(job),
    maxAttempts: job.maxAttempts,
    startedAt: job.startedAt ?? null,
    updatedAt: job.updatedAt,
});

const toEvent = (event) => ({
    id: event._id,
    type: event.type,
    message: event.message,
    metadata: event.metadata ?? {},
    createdAt: event.createdAt,
});

const toResult = (result) => {
    if (!result) return null;
    const { _id, __v, job, ...rest } = result;
    return { id: _id, ...rest };
};

// Validated input lives in req.validated (the validate middleware); Express 5 makes req.query read-only
const idFrom = (req) => req.validated?.params?.id ?? req.params.id;

// ---------------------------------------------------------------- upload
export const uploadFile = asyncHandler(async (req, res) => {
    // Multer does not complain when no file is sent, so check here
    if (!req.file) {
        throw ApiError.badRequest("No file received. Send it in a form-data field named file.");
    }

    let stored;
    let job;

    try {
        const verified = await verifyUploadedFile(req.file); // checks the real type, deletes the file if rejected
        const fileHash = await hashFile(req.file.path); // before saveFile: with s3 the local copy is removed
        stored = await saveFile(req.file);
        job = await jobService.createJobFromUpload({
            ownerId: req.user._id,
            file: req.file,
            stored,
            verified,
            fileHash,
        });
    } catch (error) {
        // Safety net: whichever step failed, make sure no orphan file stays on disk.
        // Deleting an already-deleted file is harmless.
        await deleteFile(stored?.storagePath ?? req.file.filename);
        throw error;
    }

    res.status(201).json({
        success: true,
        message: "File uploaded.",
        data: { job: toJobSummary(job) },
    });
});

// ---------------------------------------------------------------- batch upload (many files, one request)
const newBatchId = () => crypto.randomUUID();

export const uploadBatchFiles = asyncHandler(async (req, res) => {
    const files = req.files ?? [];
    if (files.length === 0) {
        throw ApiError.badRequest("No files received. Send them in form-data fields named files.");
    }

    const batchId = newBatchId();
    let result;
    try {
        result = await ingestFiles({ ownerId: req.user._id, files, batchId });
    } catch (error) {
        await Promise.all(files.map((f) => deleteFile(f.filename).catch(() => {})));
        throw error;
    }

    const { accepted, rejected } = result;
    res.status(accepted.length > 0 ? 201 : 422).json({
        success: accepted.length > 0,
        message: `${accepted.length} of ${files.length} files accepted.`,
        data: {
            batchId,
            acceptedCount: accepted.length,
            rejectedCount: rejected.length,
            jobs: accepted.map(toJobSummary),
            rejected,
        },
    });
});

export const uploadZipArchive = asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest("No ZIP received. Send it in a form-data field named archive.");

    const batchId = newBatchId();
    try {
        const result = await ingestZip({ ownerId: req.user._id, zipPath: req.file.path, batchId });
        res.status(result.accepted > 0 ? 201 : 422).json({
            success: result.accepted > 0,
            message: `${result.accepted} files from the ZIP were queued.`,
            data: { batchId, acceptedCount: result.accepted, rejectedCount: result.rejectedCount, rejected: result.rejected },
        });
    } finally {
        await fsp.rm(req.file.path, { force: true }).catch(() => {});
    }
});

// Progress of one batch: counts per status
export const getBatch = asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId).slice(0, 64);
    const rows = await Job.aggregate([
        { $match: { owner: req.user._id, batchId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    const counts = { queued: 0, processing: 0, completed: 0, needs_review: 0, failed: 0 };
    rows.forEach((r) => { counts[r._id] = r.count; });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total === 0) throw ApiError.notFound("Batch not found.");
    const finished = total - counts.queued - counts.processing;
    res.json({ success: true, data: { batchId, total, finished, counts, done: finished === total } });
});

// ---------------------------------------------------------------- list, detail, stats
export const listJobs = asyncHandler(async (req, res) => {
    const { items, total, page, limit, totalPages } = await jobService.listJobs({
        ownerId: req.user._id,
        ...req.validated.query,
    });

    res.json({
        success: true,
        data: {
            jobs: items.map(toJobSummary),
            pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
        },
    });
});

export const getJob = asyncHandler(async (req, res) => {
    const { job, result, events, duplicates, math } = await jobService.getJobDetail({ jobId: idFrom(req), ownerId: req.user._id });

    const suggestions = result && !result.vendorName ? await vendorService.suggestVendors({ ownerId: req.user._id, jobIds: [job._id] }) : null;

    res.json({
        success: true,
        data: { job: toJobDetail(job), result: toResult(result), events: events.map(toEvent), duplicates, math, vendorSuggestion: suggestions?.get(String(job._id)) ?? null },
    });
});

export const getStats = asyncHandler(async (req, res) => {
    const stats = await jobService.getStats({ ownerId: req.user._id });
    res.json({ success: true, data: stats });
});

// ---------------------------------------------------------------- retry, delete
export const retryJob = asyncHandler(async (req, res) => {
    const job = await jobService.retryJob({ jobId: idFrom(req), ownerId: req.user._id });

    // The service never throws for queue trouble: it returns the job, "queued" or marked "failed" again
    const queued = job.status === "queued";
    res.status(queued ? 202 : 503).json({
        success: queued,
        message: queued ? "Job queued again." : "The job could not be queued. Please try again later.",
        data: { job: toJobSummary(job) },
    });
});

export const reprocessJob = asyncHandler(async (req, res) => {
    const job = await jobService.reprocessJob({ jobId: idFrom(req), ownerId: req.user._id });
    const queued = job.status === "queued";
    res.status(queued ? 202 : 503).json({
        success: queued,
        message: queued ? "Reading the invoice again." : "The job could not be queued. Please try again later.",
        data: { job: toJobSummary(job) },
    });
});

export const setPaid = asyncHandler(async (req, res) => {
    const data = await jobService.setPaid({ jobId: idFrom(req), ownerId: req.user._id, paid: req.validated.body.paid });
    res.json({ success: true, data });
});

export const setVendor = asyncHandler(async (req, res) => {
    const data = await vendorService.setVendor({ jobId: idFrom(req), ownerId: req.user._id, vendorName: req.validated.body.vendorName });
    res.json({ success: true, data });
});

export const nextForReview = asyncHandler(async (req, res) => {
    const data = await jobService.nextForReview({ ownerId: req.user._id, after: req.validated.query.after });
    res.json({ success: true, data });
});

export const insights = asyncHandler(async (req, res) => {
    const data = await getInsights({ ownerId: req.user._id, today: req.validated.query.today });
    res.json({ success: true, data });
});

export const deleteJob = asyncHandler(async (req, res) => {
    await jobService.deleteJob({ jobId: idFrom(req), ownerId: req.user._id });
    res.json({ success: true, message: "Job deleted." });
});

// ---------------------------------------------------------------- export (Excel / CSV)
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const exportJobs = asyncHandler(async (req, res) => {
    const { format, ...filters } = req.validated.query;
    const tables = await exportService.collectExport({ ownerId: req.user._id, ...filters });
    const body = format === "csv" ? Buffer.from(exportService.toCsv(tables), "utf8") : await exportService.toXlsx(tables);

    res.attachment(`fileflow-invoices-${new Date().toISOString().slice(0, 10)}.${format}`);
    res.type(format === "csv" ? "text/csv; charset=utf-8" : XLSX_TYPE);
    res.set("Cache-Control", "private, no-store");
    res.send(body);
});

// ---------------------------------------------------------------- download
export const downloadFile = asyncHandler(async (req, res) => {
    // 404 for a missing job AND for someone else's job
    const file = await jobService.getJobFile({ jobId: idFrom(req), ownerId: req.user._id });

    // Open the file BEFORE touching the headers: if it is missing we can still send a normal JSON 404
    const stream = await getFileStream(file.storagePath);

    // attachment(): "Content-Disposition: attachment" with the name encoded safely (quotes, accents, spaces)
    res.attachment(file.originalName);
    res.type(file.mimeType); // the type we verified at upload, not whatever the name's extension suggests
    res.set("X-Content-Type-Options", "nosniff"); // the browser must not guess "this is HTML" and run it
    res.set("Cache-Control", "private, no-store"); // an invoice is personal: no shared caches

    try {
        await pipeline(stream, res);
    } catch (error) {
        // After the first bytes are sent we can no longer send an error page: just cut the connection.
        // A user closing the tab mid-download is normal, not an error.
        if (!res.headersSent) throw error;
        res.destroy();
    }
});