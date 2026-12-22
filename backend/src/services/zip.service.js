import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";
import { UPLOAD_DIR } from "./storage.service.js";
import { LIMITS } from "../config/limits.js";
import { ApiError } from "../utils/ApiError.js";
import { ingestFiles } from "./ingest.service.js";
import { mapLimit } from "../utils/mapLimit.js";

const BY_EXTENSION = {
    ".pdf": { mime: "application/pdf", ext: ".pdf" },
    ".png": { mime: "image/png", ext: ".png" },
    ".jpg": { mime: "image/jpeg", ext: ".jpg" },
    ".jpeg": { mime: "image/jpeg", ext: ".jpg" },
    ".csv": { mime: "text/csv", ext: ".csv" },
    ".xlsx": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: ".xlsx" },
};

const EXTRACT_CHUNK = 100; // extracted to disk, ingested, then the next 100: disk use stays small
const MAX_REPORTED_REJECTIONS = 200;

const openZip = (zipPath) =>
    new Promise((resolve, reject) => {
        yauzl.open(zipPath, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (err, zip) =>
            err ? reject(err) : resolve(zip)
        );
    });

const readEntries = (zip) =>
    new Promise((resolve, reject) => {
        const entries = [];
        zip.on("entry", (entry) => {
            entries.push(entry);
            if (entries.length > LIMITS.zipMaxEntries) return reject(ApiError.badRequest(`The ZIP has more than ${LIMITS.zipMaxEntries} files.`));
            zip.readEntry();
        });
        zip.on("end", () => resolve(entries));
        zip.on("error", reject);
        zip.readEntry();
    });

const openEntry = (zip, entry) =>
    new Promise((resolve, reject) => zip.openReadStream(entry, (err, stream) => (err ? reject(err) : resolve(stream))));

// Copies at most maxBytes of the REAL decompressed data: a ZIP that lies about its sizes cannot fill the disk
const extractEntry = async (zip, entry, destination, maxBytes) => {
    const source = await openEntry(zip, entry);
    let written = 0;
    const limiter = new Transform({
        transform(chunk, _enc, cb) {
            written += chunk.length;
            if (written > maxBytes) return cb(new Error("too large"));
            cb(null, chunk);
        },
    });
    try {
        await pipeline(source, limiter, fs.createWriteStream(destination));
        return written;
    } catch (error) {
        await fs.promises.rm(destination, { force: true });
        throw error;
    }
};

/**
 * Safely unpacks an uploaded ZIP and sends every supported file through the normal ingest.
 * Protections: entry-count cap, per-file size cap, total uncompressed cap (checked on real bytes),
 * folder paths are never used (files get random names), no nested ZIPs, hidden/system files skipped.
 */
export const ingestZip = async ({ ownerId, zipPath, batchId }) => {
    await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
    let zip;
    try {
        zip = await openZip(zipPath);
    } catch {
        throw ApiError.badRequest("This is not a valid ZIP file.");
    }

    const rejected = [];
    let acceptedCount = 0;
    let rejectedTotal = 0;
    const reject = (name, reason) => {
        rejectedTotal++;
        if (rejected.length < MAX_REPORTED_REJECTIONS) rejected.push({ name, reason });
    };

    try {
        const entries = await readEntries(zip);
        const maxFileBytes = LIMITS.maxFileSizeMb * 1024 * 1024;
        const maxTotalBytes = LIMITS.zipMaxUncompressedMb * 1024 * 1024;

        const usable = [];
        let declaredTotal = 0;
        for (const entry of entries) {
            const name = path.posix.basename(entry.fileName.replace(/\\/g, "/"));
            if (entry.fileName.endsWith("/")) continue; // a folder
            if (entry.fileName.startsWith("__MACOSX/") || name.startsWith(".") || name === "Thumbs.db") continue;

            const kind = BY_EXTENSION[path.extname(name).toLowerCase()];
            if (!kind) { reject(name, "Unsupported file type."); continue; }
            if (entry.uncompressedSize > maxFileBytes) { reject(name, `Larger than ${LIMITS.maxFileSizeMb} MB.`); continue; }
            if (entry.uncompressedSize === 0) { reject(name, "The file is empty."); continue; }

            declaredTotal += entry.uncompressedSize;
            if (declaredTotal > maxTotalBytes) {
                throw ApiError.badRequest(`The ZIP expands to more than ${LIMITS.zipMaxUncompressedMb} MB.`);
            }
            usable.push({ entry, name, kind });
        }
        if (usable.length === 0) throw ApiError.badRequest(`The ZIP contains no usable files (PDF, PNG, JPG, CSV, XLSX up to ${LIMITS.maxFileSizeMb} MB).${rejected[0] ? ` Example: ${rejected[0].name}: ${rejected[0].reason}` : ""}`);

        let realTotal = 0;
        for (let i = 0; i < usable.length; i += EXTRACT_CHUNK) {
            const group = usable.slice(i, i + EXTRACT_CHUNK);

            const extracted = (
                await mapLimit(group, 4, async ({ entry, name, kind }) => {
                    const filename = `${crypto.randomUUID()}${kind.ext}`;
                    const destination = path.join(UPLOAD_DIR, filename);
                    try {
                        const size = await extractEntry(zip, entry, destination, maxFileBytes);
                        realTotal += size;
                        return { path: destination, filename, originalname: name, mimetype: kind.mime, size };
                    } catch {
                        reject(name, "Could not unpack this file.");
                        return null;
                    }
                })
            ).filter(Boolean);

            if (realTotal > maxTotalBytes) {
                await Promise.all(extracted.map((f) => fs.promises.rm(f.path, { force: true })));
                throw ApiError.badRequest(`The ZIP expands to more than ${LIMITS.zipMaxUncompressedMb} MB.`);
            }

            const result = await ingestFiles({ ownerId, files: extracted, batchId });
            acceptedCount += result.accepted.length;
            result.rejected.forEach((r) => reject(r.name, r.reason));
        }
    } finally {
        // Streams that were cancelled may still have a read in flight: closing at once would crash on them
        setTimeout(() => zip.close(), 1000).unref();
    }

    return { accepted: acceptedCount, rejectedCount: rejectedTotal, rejected };
};
