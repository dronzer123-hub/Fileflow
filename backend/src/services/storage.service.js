import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { storageConfig } from "../config/storage.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";

/*
 * One interface, two places to keep files:
 *   STORAGE_DRIVER=local  files live in UPLOAD_DIR on this machine (development)
 *   STORAGE_DRIVER=s3     files live in a private S3-compatible bucket (Backblaze B2)
 *
 * The rest of the app only ever sees a "storagePath" string:
 *   local -> the file name inside UPLOAD_DIR
 *   s3    -> the object key inside the bucket
 * so nothing outside this file changes when you switch.
 *
 *   UPLOAD_DIR                 -> folder where multer writes uploads (used by middleware/upload.js)
 *   saveFile(multerFile)       -> { storedName, storagePath, sizeBytes }   (API, after upload)
 *   getFileStream(storagePath) -> Readable                                  (API, download route)
 *   deleteFile(storagePath)    -> true                                      (API, delete / cleanup)
 *   fileExists(storagePath)    -> true / false
 *   withLocalFile(path, work)  -> runs work(localPath), cleans up           (WORKER, before extraction)
 *   getFilePath(storagePath)   -> local path (local driver only)
 */

const { isRemote, uploadDir, downloadDir, remote } = storageConfig;

// Where multer saves the uploaded file first (an absolute path). Both drivers use it:
// with "s3" it is only a temporary landing place before the upload to the bucket.
export const UPLOAD_DIR = uploadDir;

// ---------------------------------------------------------------- helpers
// A storagePath comes from our own database, but it still becomes part of a file path or a key:
// accept only a plain name. No folders, no "..", no odd characters.
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const assertSafe = (storagePath) => {
    if (typeof storagePath !== "string" || !SAFE_NAME.test(storagePath) || storagePath.includes("..")) {
        throw ApiError.notFound("File not found.");
    }
    return storagePath;
};

const notFound = () => ApiError.notFound("File not found.");
const isMissingObject = (error) =>
    error?.name === "NoSuchKey" || error?.name === "NotFound" || error?.$metadata?.httpStatusCode === 404;
const isMissingFile = (error) => error?.code === "ENOENT";

// ---------------------------------------------------------------- bucket client (loaded only when needed)
// The AWS package is imported on first use, so with STORAGE_DRIVER=local it does not even have to be installed.
let sdk = null;
let client = null;
const getClient = async () => {
    if (!client) {
        sdk = await import("@aws-sdk/client-s3");
        client = new sdk.S3Client({
            region: remote.region,
            endpoint: remote.endpoint,
            credentials: { accessKeyId: remote.accessKeyId, secretAccessKey: remote.secretAccessKey },
            // Newer SDK versions add extra checksums that Backblaze does not accept on every request;
            // these two lines turn them off unless the API truly requires them
            requestChecksumCalculation: "WHEN_REQUIRED",
            responseChecksumValidation: "WHEN_REQUIRED",
            maxAttempts: 3,
        });
    }
    return client;
};
const send = async (makeCommand) => {
    const bucketClient = await getClient();
    return bucketClient.send(makeCommand(sdk));
};

// ---------------------------------------------------------------- saveFile
/**
 * Called by the upload controller right after multer has written the file to UPLOAD_DIR.
 *   local: nothing to move, the multer file IS the stored file
 *   s3:    upload it to the bucket, then delete the temporary local copy
 * If the upload fails the local copy is removed too and the error is thrown,
 * so a failed upload never leaves a file behind.
 */
export const saveFile = async (file) => {
    if (!file?.filename) throw new Error("saveFile needs the file object multer put on req.file.");
    const storedName = assertSafe(file.filename);

    if (!isRemote) {
        return { storedName, storagePath: storedName, sizeBytes: file.size };
    }

    const localPath = file.path ?? path.join(uploadDir, storedName);
    try {
        const { size } = await fsp.stat(localPath);
        await send(({ PutObjectCommand }) =>
            new PutObjectCommand({
                Bucket: remote.bucket,
                Key: storedName,
                Body: fs.createReadStream(localPath),
                ContentLength: size, // required for a stream body: tells the bucket how much is coming
                ContentType: file.mimetype || "application/octet-stream",
            })
        );
        return { storedName, storagePath: storedName, sizeBytes: size };
    } catch (error) {
        logger.error({ err: error, key: storedName }, "Upload to the bucket failed");
        throw error;
    } finally {
        // Success or failure, the temporary copy on this machine is no longer needed
        await fsp.rm(localPath, { force: true }).catch(() => {});
    }
};

// ---------------------------------------------------------------- getFileStream
/** A readable stream of the stored file. Throws a 404 ApiError when the file does not exist. */
export const getFileStream = async (storagePath) => {
    const name = assertSafe(storagePath);

    if (!isRemote) {
        const fullPath = path.join(uploadDir, name);
        try {
            await fsp.access(fullPath, fs.constants.R_OK);
        } catch (error) {
            if (isMissingFile(error)) throw notFound();
            throw error;
        }
        return fs.createReadStream(fullPath);
    }

    try {
        const response = await send(({ GetObjectCommand }) => new GetObjectCommand({ Bucket: remote.bucket, Key: name }));
        return response.Body; // a Node Readable
    } catch (error) {
        if (isMissingObject(error)) throw notFound();
        throw error;
    }
};

// ---------------------------------------------------------------- fileExists
/** true if the stored file is there. Never throws for "not found". */
export const fileExists = async (storagePath) => {
    let name;
    try {
        name = assertSafe(storagePath);
    } catch {
        return false;
    }

    if (!isRemote) {
        try {
            await fsp.access(path.join(uploadDir, name), fs.constants.R_OK);
            return true;
        } catch (error) {
            if (isMissingFile(error)) return false;
            throw error;
        }
    }

    try {
        await send(({ HeadObjectCommand }) => new HeadObjectCommand({ Bucket: remote.bucket, Key: name }));
        return true;
    } catch (error) {
        if (isMissingObject(error)) return false;
        throw error;
    }
};

// ---------------------------------------------------------------- deleteFile
/** Deletes the stored file. Deleting something that is already gone is fine (returns true). */
export const deleteFile = async (storagePath) => {
    let name;
    try {
        name = assertSafe(storagePath);
    } catch {
        return true; // not a name we could ever have stored: nothing to delete
    }

    if (!isRemote) {
        await fsp.rm(path.join(uploadDir, name), { force: true });
        return true;
    }

    try {
        await send(({ DeleteObjectCommand }) => new DeleteObjectCommand({ Bucket: remote.bucket, Key: name }));
    } catch (error) {
        if (!isMissingObject(error)) throw error;
    }
    return true;
};

// ---------------------------------------------------------------- withLocalFile (worker side)
/**
 * The OCR and PDF tools need a real file on disk. This gives them one, whichever driver is in use:
 *   local: the path inside UPLOAD_DIR (nothing is copied)
 *   s3:    the file is downloaded to a private temporary folder, and that folder is deleted
 *          when `work` finishes, whether it succeeded or threw
 *
 *   const result = await withLocalFile(job.storagePath, (filePath) => extractContent({ filePath, ... }));
 */
export const withLocalFile = async (storagePath, work) => {
    const name = assertSafe(storagePath);

    if (!isRemote) {
        const fullPath = path.join(uploadDir, name);
        try {
            await fsp.access(fullPath, fs.constants.R_OK);
        } catch (error) {
            if (isMissingFile(error)) throw notFound();
            throw error;
        }
        return work(fullPath);
    }

    await fsp.mkdir(downloadDir, { recursive: true });
    const folder = await fsp.mkdtemp(path.join(downloadDir, "dl-"));
    try {
        const localPath = path.join(folder, name);
        const body = await getFileStream(name);
        await pipeline(body, fs.createWriteStream(localPath));
        return await work(localPath);
    } finally {
        await fsp.rm(folder, { recursive: true, force: true }).catch((error) => {
            logger.warn({ err: error, folder }, "Could not remove a downloaded temp folder");
        });
    }
};

/**
 * Local path of a stored file. Only works with the local driver:
 * with a bucket there is no path to give back, use withLocalFile instead.
 */
export const getFilePath = (storagePath) => {
    if (isRemote) {
        throw new Error("getFilePath() cannot be used with STORAGE_DRIVER=s3. Use withLocalFile(storagePath, work).");
    }
    return path.join(uploadDir, assertSafe(storagePath));
};

/** Start-up message: which driver is active (never prints keys) */
export const describeStorage = () =>
    isRemote ? `S3 bucket "${remote.bucket}" (${remote.endpoint})` : `local folder ${uploadDir}`;