/*
 * Upload and throughput limits in ONE place. Everything is configurable through .env.
 */
const readInt = (name, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) => {
    const raw = process.env[name];
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${name} must be a whole number between ${min} and ${max} (got "${raw}"). Check your .env file.`);
    }
    return value;
};

export const LIMITS = {
    // One uploaded file
    maxFileSizeMb: readInt("MAX_FILE_SIZE_MB", 10, { max: 200 }),
    // Files per POST /api/jobs/batch request
    maxBatchFiles: readInt("MAX_BATCH_FILES", 100, { max: 500 }),
    // Rate limit window for upload routes (minutes)
    rateWindowMin: readInt("UPLOAD_RATE_WINDOW_MIN", 15),
    // Single-file requests per user per window (the frontend can send many of these in parallel)
    singleUploadsPerWindow: readInt("UPLOAD_RATE_LIMIT", 5000),
    // Batch / ZIP requests per user per window (each carries up to maxBatchFiles / zipMaxEntries files)
    batchRequestsPerWindow: readInt("BATCH_RATE_LIMIT", 600),
    // ZIP import
    zipMaxSizeMb: readInt("ZIP_MAX_MB", 500, { max: 5000 }),
    zipMaxEntries: readInt("ZIP_MAX_ENTRIES", 5000, { max: 50000 }),
    zipMaxUncompressedMb: readInt("ZIP_MAX_UNCOMPRESSED_MB", 2000, { max: 20000 }),
    // How many files are verified + stored at the same time inside one request
    ingestConcurrency: readInt("INGEST_CONCURRENCY", 8, { max: 64 }),
    // Backpressure: refuse new uploads while this many of the user's jobs are waiting in the queue
    maxQueuedPerUser: readInt("MAX_QUEUED_PER_USER", 20000),
};
