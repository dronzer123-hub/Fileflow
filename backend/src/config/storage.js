import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = fileURLToPath(new URL("../../", import.meta.url)); // .../server/

// local = files on this machine (development)
// s3    = an S3-compatible bucket: Backblaze B2 (this project), but AWS S3 or R2 work the same way
const driver = (process.env.STORAGE_DRIVER ?? "local").trim().toLowerCase();
if (!["local", "s3"].includes(driver)) {
    throw new Error(`STORAGE_DRIVER must be "local" or "s3" (got "${process.env.STORAGE_DRIVER}").`);
}

const env = (name) => process.env[name]?.trim();

let remote = null;
if (driver === "s3") {
    // Fail at start-up with a clear message, not on the first upload with a cryptic AWS error
    const required = ["S3_ENDPOINT", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_BUCKET"];
    const missing = required.filter((name) => !env(name));
    if (missing.length) throw new Error(`STORAGE_DRIVER=s3 needs these variables in .env: ${missing.join(", ")}`);

    const endpoint = /^https?:\/\//.test(env("S3_ENDPOINT")) ? env("S3_ENDPOINT") : `https://${env("S3_ENDPOINT")}`;
    // A Backblaze endpoint looks like https://s3.us-west-004.backblazeb2.com: the region is inside it
    const region = env("S3_REGION") || endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/)?.[1];
    if (!region) throw new Error("Set S3_REGION in .env (for Backblaze it is the part after 's3.' in the endpoint, e.g. us-west-004).");

    remote = {
        endpoint,
        region,
        bucket: env("S3_BUCKET"),
        accessKeyId: env("S3_ACCESS_KEY_ID"),
        secretAccessKey: env("S3_SECRET_ACCESS_KEY"),
    };
}

export const storageConfig = {
    driver,
    isRemote: driver === "s3",
    // local driver: where multer saves uploads (the folder your upload middleware already uses)
    uploadDir: path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR ?? "uploads"),
    remote,
    // where the worker puts a downloaded copy while it processes a file (deleted straight afterwards)
    downloadDir: path.resolve(process.env.STORAGE_TEMP_DIR ?? path.join(os.tmpdir(), "fileflow-downloads")),
};