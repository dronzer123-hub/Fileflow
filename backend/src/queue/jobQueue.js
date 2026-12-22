import { Queue } from "bullmq";
import { producerConnection } from "../config/redis.js";
import { QUEUE_NAME, QUEUE_TIMEOUT_MS, defaultJobOptions } from "../config/queue.js";
import { logger } from "../utils/logger.js";

/*
 * The producer side of the queue: the API only ADDS messages here; the worker (a separate process)
 * reads them. The message holds just the job id and type: the worker loads everything else from MongoDB.
 */

let queue = null;

const getQueue = () => {
    if (!queue) {
        queue = new Queue(QUEUE_NAME, { connection: producerConnection, defaultJobOptions });
        // Without this listener a Redis outage would crash the API with "unhandled error event"
        queue.on("error", (error) => {
            logger.warn({ err: { message: error.message, code: error.code } }, "Redis queue connection problem");
        });
    }
    return queue;
};

// BullMQ waits forever for a Redis that is down, so every wait here gets a time limit
const withTimeout = (promise, message, ms = QUEUE_TIMEOUT_MS) => {
    promise = Promise.resolve(promise);
    promise.catch(() => {}); // if the timeout wins, a later failure of this promise must not become "unhandled"
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const UNAVAILABLE = "The job queue (Redis) is not reachable.";

// Whatever went wrong (timeout, refused connection, dropped stream), callers get ONE clear error
const unavailable = (cause) => Object.assign(new Error(UNAVAILABLE, { cause }), { code: "QUEUE_UNAVAILABLE" });

// A live check. waitUntilReady() would say "ready" forever once Redis has been reached once, even after it
// has gone down. isPaused() is a real (cheap) Redis command: it is answered only if Redis is there right now,
// fails at once when the connection dropped, and on a cold start waits for the first connection (time-limited).
const ensureReady = (q) => withTimeout(q.isPaused(), UNAVAILABLE);

/**
 * Adds a job to the queue and returns the BullMQ job (its `.id` is stored on the Job document).
 * The queue job id IS the MongoDB job id, so the same job can never be waiting twice.
 * Rejects quickly (within QUEUE_TIMEOUT_MS) with code "QUEUE_UNAVAILABLE" when Redis is down:
 * the caller marks the job failed.
 */
export const addProcessingJob = async (jobId, jobType) => {
    const id = String(jobId);
    const q = getQueue();

    try {
        // Check Redis BEFORE adding: a timed-out add could still succeed later, when Redis returns,
        // and the job would run although the API already told the user it failed.
        await ensureReady(q);

        const existing = await withTimeout(q.getJob(id), UNAVAILABLE);
        if (existing) {
            const state = await withTimeout(existing.getState(), UNAVAILABLE);
            if (state === "failed" || state === "completed") {
                // A finished job with this id is still kept as history, and BullMQ ignores an add with an id
                // that exists: a "Retry" would silently do nothing. Remove the old entry so the retry runs.
                await withTimeout(existing.remove(), UNAVAILABLE);
            } else {
                return existing; // already waiting, delayed or running: nothing to add
            }
        }

        return await withTimeout(q.add(jobType, { jobId: id, jobType }, { jobId: id }), UNAVAILABLE);
    } catch (error) {
        throw unavailable(error);
    }
};

/**
 * Adds MANY new jobs in one Redis round trip (BullMQ addBulk).
 * jobs: [{ id, jobType }]. Ids must be new (fresh Mongo ids), so no "already exists" checks are needed.
 * Returns the BullMQ jobs in the same order. Rejects with code "QUEUE_UNAVAILABLE" when Redis is down.
 */
export const addProcessingJobs = async (jobs) => {
    if (jobs.length === 0) return [];
    const q = getQueue();
    try {
        await ensureReady(q);
        const entries = jobs.map(({ id, jobType }) => ({
            name: jobType,
            data: { jobId: String(id), jobType },
            opts: { jobId: String(id) },
        }));
        // Bigger limit than a single add: a few thousand entries take a moment
        return await withTimeout(q.addBulk(entries), UNAVAILABLE, QUEUE_TIMEOUT_MS * 4);
    } catch (error) {
        throw unavailable(error);
    }
};

/** true when Redis answers right now (for the health check) */
export const isQueueReady = async () => {
    try {
        await ensureReady(getQueue());
        return true;
    } catch {
        return false;
    }
};

/** Closes the queue connection on shutdown. Safe to call more than once. */
export const closeQueue = async () => {
    if (!queue) return;
    const closing = queue;
    queue = null;
    try {
        await closing.close();
    } catch (error) {
        logger.warn({ err: { message: error.message } }, "Could not close the queue cleanly");
    }
};