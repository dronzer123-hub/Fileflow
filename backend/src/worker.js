import "dotenv/config"; // must be first, so settings are loaded before anything reads them
import os from "node:os";
import { Worker, UnrecoverableError } from "bullmq";
import { connectDB, disconnectDB } from "./db/index.js";
import { redisConnection } from "./config/redis.js";
import { QUEUE_NAME } from "./config/queue.js";
import { Job } from "./models/Job.js";
import { recordEvent } from "./services/event.service.js";
import { processJob } from "./pipeline/processor.js";
import { shutdownOcrEngine } from "./pipeline/ocr/ocrEngine.js";
import { PIPELINE_VERSION } from "./pipeline/version.js";
import { logger } from "./utils/logger.js";
import { sweepStaleTempDirs } from "./utils/tempFiles.js";

// Jobs processed at the same time by THIS worker process. Text PDFs are light, OCR is heavy:
// default = OCR engines + 2. Start more worker processes (other terminals / machines) to scale further.
// Jobs wait for a free OCR engine, so we run a little more jobs than engines: the extras overlap
// their database / storage time with the OCR of the others.
const OCR_POOL = Number(process.env.OCR_WORKERS) || Math.min(6, Math.max(1, os.availableParallelism() - 1));
const DEFAULT_CONCURRENCY = OCR_POOL + 2;
const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY) || DEFAULT_CONCURRENCY;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 60000; // normal stop: let running jobs finish
const FATAL_SHUTDOWN_TIMEOUT_MS = 10000; // after a crash: do not wait for anything

let worker;
let shuttingDown = false;

// BullMQ calls "failed" after every failed attempt. This is true only on the last one.
const isFinalFailure = (queueJob, error) =>
    error instanceof UnrecoverableError ||
    (queueJob && queueJob.attemptsMade >= (queueJob.opts?.attempts ?? 1));

// Safety net: the processor normally marks the job failed itself. But if BullMQ gives up
// without the processor running to the end (for example a job that stalled too many
// times), the job would stay "processing" forever. Fix that here.
const ensureJobMarkedFailed = async (queueJob, error) => {
    const jobId = queueJob?.data?.jobId;
    if (!jobId) return;

    const message = String(error?.message ?? error ?? "The job failed.").slice(0, 500);
    const result = await Job.updateOne(
        { _id: jobId, status: { $in: ["queued", "processing"] } },
        { $set: { status: "failed", lastError: message, finishedAt: new Date() } }
    );
    if (result.modifiedCount > 0) {
        await recordEvent(jobId, "failed", message, { reason: "queue gave up" });
    }
};

const start = async () => {
    await connectDB();

    // Remove OCR temp folders left behind by a worker that was killed earlier.
    // Only folders older than an hour are touched. A failure here must never stop the worker.
    try {
        await sweepStaleTempDirs();
    } catch (error) {
        logger.warn({ err: error }, "Could not clean old OCR temp folders");
    }

    worker = new Worker(QUEUE_NAME, processJob, {
        connection: redisConnection,
        concurrency: CONCURRENCY,
        // How long a job can go without renewing its lock before it counts as stalled
        lockDuration: Number(process.env.WORKER_LOCK_MS) || 60000,
    });

    worker.on("completed", (queueJob) => {
        logger.info({ jobId: queueJob.data?.jobId, queueJobId: queueJob.id }, "Job completed");
    });

    worker.on("failed", async (queueJob, error) => {
        const final = isFinalFailure(queueJob, error);
        logger.error(
            {
                err: error,
                jobId: queueJob?.data?.jobId,
                attempt: queueJob?.attemptsMade,
                maxAttempts: queueJob?.opts?.attempts,
                final,
            },
            final ? "Job failed for good" : "Job attempt failed, will retry"
        );

        if (final) {
            try {
                await ensureJobMarkedFailed(queueJob, error);
            } catch (err) {
                logger.error({ err }, "Could not mark failed job in the database");
            }
        }
    });

    worker.on("stalled", (queueJobId) => {
        logger.warn({ queueJobId }, "Job stalled and will be picked up again");
    });

    // Without this listener a Redis error would crash the process
    worker.on("error", (error) => {
        logger.error({ err: error }, "Worker error");
    });

    logger.info({ queue: QUEUE_NAME, concurrency: CONCURRENCY, ocrEngines: OCR_POOL, pipelineVersion: PIPELINE_VERSION }, "Worker started");
};

/**
 * Stops the worker.
 *   normal (Ctrl+C, deploy): let the job that is running finish, then close everything
 *   fatal  (crash):          do not wait; the unfinished job is handed to another worker
 *                            once its lock expires, and the process exits with code 1
 *                            so Docker / the host restarts it
 */
const shutdown = async (reason, { fatal = false } = {}) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason, fatal }, "Shutting down worker...");

    // If something hangs, exit anyway
    const forceTimer = setTimeout(() => {
        logger.error("Shutdown took too long, forcing exit");
        process.exit(1);
    }, fatal ? FATAL_SHUTDOWN_TIMEOUT_MS : SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    let failed = false;
    // Each step runs even if an earlier one failed: one stuck step must not leave the others open
    const step = async (name, work) => {
        try {
            await work();
        } catch (error) {
            failed = true;
            logger.error({ err: error, step: name }, "Shutdown step failed");
        }
    };

    await step("queue worker", async () => {
        if (worker) await worker.close(fatal); // false: waits for jobs running right now. true: does not wait
    });
    await step("OCR engine", () => shutdownOcrEngine());
    await step("redis", async () => {
        // redisConnection is normally plain settings, and BullMQ closes its own connections.
        // If you made it a real connection object, close it here.
        if (typeof redisConnection?.quit === "function") await redisConnection.quit();
    });
    await step("database", () => disconnectDB());
    const code = fatal || failed ? 1 : 0;
    logger.info({ code }, "Worker stopped");
    process.exit(code);
};

// Ctrl+C or a deploy: stop cleanly. A second signal while stopping means "now".
const onSignal = (signal) => {
    if (shuttingDown) {
        logger.warn({ signal }, "Second stop signal, exiting now");
        process.exit(1);
    }
    shutdown(signal);
};
process.on("SIGINT", () => onSignal("SIGINT"));
process.on("SIGTERM", () => onSignal("SIGTERM"));

// After these the process may be in a bad state: stop fast and exit with an error code
process.on("unhandledRejection", (error) => {
    logger.error({ err: error }, "Unhandled promise rejection");
    shutdown("unhandledRejection", { fatal: true });
});
process.on("uncaughtException", (error) => {
    logger.error({ err: error }, "Uncaught exception");
    shutdown("uncaughtException", { fatal: true });
});

start().catch((error) => {
    logger.error({ err: error }, "Worker failed to start");
    process.exit(1);
});