import fs from "fs";
import path from "path";
import crypto from "crypto";
import multer from "multer";
import { ApiError } from "../utils/ApiError.js";

import { UPLOAD_DIR } from "../services/storage.service.js"
import { LIMITS } from "../config/limits.js";
const MAX_FILE_SIZE_MB = LIMITS.maxFileSizeMb;

// Allowed mime types and the extension we will use for each.
// The extension comes from this table, never from the client's file name.
export const ALLOWED_FILE_TYPES = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "text/csv": ".csv",
    "application/vnd.ms-excel": ".csv", // Windows browsers often label CSV files this way
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
};

// Create the folder once at startup if it is missing
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => {
        const extension = ALLOWED_FILE_TYPES[file.mimetype] ?? "";
        cb(null, `${crypto.randomUUID()}${extension}`);
    },
});

const fileFilter = (req, file, cb) => {
    if (!ALLOWED_FILE_TYPES[file.mimetype]) {
        return cb(
            ApiError.badRequest("Unsupported file type. Upload a PDF, PNG, JPEG, CSV or XLSX file.")
        );
    }
    cb(null, true);
};

const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: MAX_FILE_SIZE_MB * 1024 * 1024,
        files: 1,
        fields: 10,
    },
});

// Expects one file in a form-data field named "file"
export const uploadSingle = upload.single("file");
export { UPLOAD_DIR, MAX_FILE_SIZE_MB };

// Many files in one request (field name "files"). Unsupported types are NOT refused here: they are
// reported per file by the ingest step, so one bad file does not cancel the other 99.
const batchUpload = multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE_MB * 1024 * 1024, files: LIMITS.maxBatchFiles, fields: 10 },
});
export const uploadBatch = batchUpload.array("files", LIMITS.maxBatchFiles);

// One ZIP archive (field name "archive")
const zipStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.zip`),
});
const ZIP_MIMES = ["application/zip", "application/x-zip-compressed", "application/octet-stream", "multipart/x-zip"];
const zipUpload = multer({
    storage: zipStorage,
    fileFilter: (req, file, cb) =>
        ZIP_MIMES.includes(file.mimetype) && /\.zip$/i.test(file.originalname)
            ? cb(null, true)
            : cb(ApiError.badRequest("Upload a .zip file.")),
    limits: { fileSize: LIMITS.zipMaxSizeMb * 1024 * 1024, files: 1, fields: 10 },
});
export const uploadZip = zipUpload.single("archive");
