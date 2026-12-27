import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../middleware/auth.js";
import { uploadSingle, uploadBatch, uploadZip } from "../middleware/upload.js";
import { LIMITS } from "../config/limits.js";
import { ApiError } from "../utils/ApiError.js";
import { Job } from "../models/Job.js";
import { validate } from "../middleware/validate.js";
import { exportQuerySchema, insightsQuerySchema, jobIdParamSchema, listJobsQuerySchema, nextReviewQuerySchema, paidBodySchema, vendorBodySchema } from "../validators/job.schema.js";
import {
    deleteJob,
    downloadFile,
    getJob,
    getStats,
    listJobs,
    retryJob,
    uploadFile,
    uploadBatchFiles,
    uploadZipArchive,
    getBatch,
    exportJobs,
    reprocessJob,
    setPaid,
    setVendor,
    nextForReview,
    insights,
} from "../controllers/job.controller.js";

const router = Router();

// Every job route requires a logged-in user
router.use(authenticate);

// Per-user limits (not per IP): the expensive routes are the ones that start OCR work
const perUser = (max, message, windowMin = 15) =>
    rateLimit({
        windowMs: windowMin * 60 * 1000,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: (req) => String(req.user._id),
        message: { success: false, message },
    });

// Limits are configurable (.env): see config/limits.js. Defaults allow thousands of files per window.
const uploadLimiter = perUser(LIMITS.singleUploadsPerWindow, "Too many uploads. Please wait a few minutes.", LIMITS.rateWindowMin);
const batchLimiter = perUser(LIMITS.batchRequestsPerWindow, "Too many batch uploads. Please wait a few minutes.", LIMITS.rateWindowMin);

// Backpressure: when a user already has a huge backlog waiting, ask the client to slow down (429)
// instead of letting Redis and the disk fill up.
const backpressure = async (req, res, next) => {
    try {
        const waiting = await Job.countDocuments({ owner: req.user._id, status: "queued" });
        if (waiting >= LIMITS.maxQueuedPerUser) {
            res.set("Retry-After", "30");
            return next(new ApiError(429, `You already have ${waiting} files waiting to be processed. Wait for some to finish, then upload more.`));
        }
        next();
    } catch (error) {
        next(error);
    }
};
const retryLimiter = perUser(30, "Too many retries. Please wait a few minutes.");
const exportLimiter = perUser(30, "Too many exports. Please wait a few minutes.");

const validId = validate(jobIdParamSchema, "params");

// ---- collection routes
// Order matters: identity -> limit -> save the file -> controller
router.post("/", uploadLimiter, backpressure, uploadSingle, uploadFile);
router.post("/batch", batchLimiter, backpressure, uploadBatch, uploadBatchFiles);
router.post("/zip", batchLimiter, backpressure, uploadZip, uploadZipArchive);
router.get("/batches/:batchId", getBatch);
router.get("/", validate(listJobsQuerySchema, "query"), listJobs);

// MUST be before "/:id", or Express reads the word "stats" as a job id
router.get("/stats", getStats);
router.get("/next-review", validate(nextReviewQuerySchema, "query"), nextForReview);
router.get("/insights", validate(insightsQuerySchema, "query"), insights);
router.get("/export", exportLimiter, validate(exportQuerySchema, "query"), exportJobs);

// ---- one job
router.get("/:id", validId, getJob);
router.get("/:id/file", validId, downloadFile);
router.post("/:id/retry", validId, retryLimiter, retryJob);
router.post("/:id/reprocess", validId, retryLimiter, reprocessJob);
router.put("/:id/paid", validId, validate(paidBodySchema, "body"), setPaid);
router.put("/:id/vendor", validId, validate(vendorBodySchema, "body"), setVendor);
router.delete("/:id", validId, deleteJob);

export default router;