/*
 * Names and defaults for the queue. One queue; the job's name inside it is its type
 * ("invoice_extraction" or "csv_import").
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

export const QUEUE_NAME = "file-processing";

// Same variable the Job model uses for maxAttempts, so the two always agree
export const JOB_ATTEMPTS = readInt("JOB_MAX_ATTEMPTS", 3, { max: 20 });

// First retry after this long, then double each time: 5 s, 10 s, 20 s, ...
export const BACKOFF_DELAY_MS = readInt("JOB_BACKOFF_MS", 5000, { min: 10, max: 3_600_000 });

// How long the API waits for Redis before telling the user the queue is unavailable
export const QUEUE_TIMEOUT_MS = readInt("QUEUE_TIMEOUT_MS", 5000, { min: 100, max: 60_000 });

const DAY_SECONDS = 24 * 60 * 60;

export const defaultJobOptions = {
    attempts: JOB_ATTEMPTS,
    backoff: { type: "exponential", delay: BACKOFF_DELAY_MS },
    // Redis keeps only a limited history, so it never fills up. MongoDB is the permanent record.
    removeOnComplete: { age: DAY_SECONDS, count: 1000 },
    removeOnFail: { age: 7 * DAY_SECONDS, count: 5000 }, // failed jobs stay longer, for inspection
};