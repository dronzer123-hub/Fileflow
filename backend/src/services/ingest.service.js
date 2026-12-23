import path from "node:path";
import mongoose from "mongoose";
import { Job } from "../models/Job.js";
import { JobEvent } from "../models/JobEvent.js";
import { verifyUploadedFile } from "../utils/fileTypeDetector.js";
import { saveFile, deleteFile } from "./storage.service.js";
import { addProcessingJobs } from "../queue/jobQueue.js";
import { LIMITS } from "../config/limits.js";
import { mapLimit } from "../utils/mapLimit.js";
import { hashFile } from "../utils/fileHash.js";
import { logger } from "../utils/logger.js";

const CHUNK_SIZE = 200; // jobs inserted + queued per round trip

const cleanOriginalName = (name) =>
    path.basename(String(name ?? "")).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200) || "upload";

const jobTypeFor = (category) => (category === "csv" ? "csv_import" : "invoice_extraction");

/**
 * Many files in, many jobs out, with a handful of database/Redis calls per 200 files
 * instead of several calls per file.
 *
 *   files: [{ path, filename, originalname, mimetype, size }]   (multer-style objects on disk)
 *
 * Returns { accepted: [jobDoc], rejected: [{ name, reason }] }. Never throws for a bad file:
 * a bad file is reported in `rejected` and the rest carry on.
 */
export const ingestFiles = async ({ ownerId, files, batchId = null }) => {
    const accepted = [];
    const rejected = [];

    for (let offset = 0; offset < files.length; offset += CHUNK_SIZE) {
        const chunk = files.slice(offset, offset + CHUNK_SIZE);

        // 1. verify the real type and store each file (a few at a time)
        const stored = (
            await mapLimit(chunk, LIMITS.ingestConcurrency, async (file) => {
                const name = cleanOriginalName(file.originalname);
                try {
                    const verified = await verifyUploadedFile(file); // deletes the file itself when rejected
                    const fileHash = await hashFile(file.path); // before saveFile: with s3 the local copy is removed
                    const saved = await saveFile(file);
                    return { name, verified, saved, file, fileHash };
                } catch (error) {
                    await deleteFile(file.filename).catch(() => {});
                    rejected.push({ name, reason: error.statusCode ? error.message : "Could not store the file." });
                    return null;
                }
            })
        ).filter(Boolean);
        if (stored.length === 0) continue;

        // 2. all Job documents of this chunk in ONE insert
        const base = Date.now();
        const docs = stored.map(({ name, verified, saved, fileHash }) => ({
            _id: new mongoose.Types.ObjectId(),
            owner: ownerId,
            originalName: name,
            storedName: saved.storedName,
            storagePath: saved.storagePath,
            sizeBytes: saved.sizeBytes,
            fileHash,
            mimeType: verified.mimeType,
            jobType: jobTypeFor(verified.category),
            status: "queued",
            batchId,
        }));

        let jobs;
        try {
            jobs = await Job.insertMany(docs, { ordered: true });
        } catch (error) {
            logger.error({ err: error }, "Bulk insert of jobs failed");
            await Promise.all(stored.map(({ saved }) => deleteFile(saved.storagePath).catch(() => {})));
            stored.forEach(({ name }) => rejected.push({ name, reason: "Could not save the job. Try again." }));
            continue;
        }

        // 3. history entries, one insert (best effort: a failed history write must not stop the upload)
        const events = jobs.flatMap((job) => [
            { job: job._id, type: "uploaded", message: "File uploaded.", metadata: { originalName: job.originalName, sizeBytes: job.sizeBytes, mimeType: job.mimeType, ...(batchId ? { batchId } : {}) }, createdAt: new Date(base) },
            { job: job._id, type: "queued", message: "Queued for processing.", metadata: { jobType: job.jobType }, createdAt: new Date(base + 1) },
        ]);
        await JobEvent.insertMany(events, { ordered: false }).catch((error) =>
            logger.error({ err: error }, "Could not record upload events")
        );

        // 4. all queue messages in ONE Redis round trip
        try {
            const queued = await addProcessingJobs(jobs.map((job) => ({ id: job._id, jobType: job.jobType })));
            await Job.bulkWrite(
                jobs.map((job, i) => ({
                    updateOne: { filter: { _id: job._id }, update: { $set: { queueJobId: String(queued[i]?.id ?? job._id) } } },
                })),
                { ordered: false }
            ).catch(() => {}); // only a cross-reference: not worth failing for
        } catch (error) {
            logger.error({ err: error }, "Could not add the batch to the queue");
            const message = "Could not add the job to the queue. Please try again later.";
            const now = new Date();
            await Job.updateMany(
                { _id: { $in: jobs.map((j) => j._id) } },
                { $set: { status: "failed", lastError: message, finishedAt: now } }
            );
            await JobEvent.insertMany(
                jobs.map((job) => ({ job: job._id, type: "failed", message, metadata: {} })),
                { ordered: false }
            ).catch(() => {});
            jobs.forEach((job) => { job.status = "failed"; job.lastError = message; job.finishedAt = now; });
        }

        accepted.push(...jobs);
    }

    return { accepted, rejected };
};
