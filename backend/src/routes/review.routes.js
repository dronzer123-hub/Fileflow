import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { jobIdParamSchema } from "../validators/job.schema.js";
import { validateReviewBody } from "../validators/review.schema.js";
import { submitReview } from "../controllers/review.controller.js";

const router = Router();

// Saving a review is cheap, but it writes to the database: a per-user limit stops a stuck script
const reviewLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user._id),
    message: { success: false, message: "Too many review submissions. Please wait a few minutes." },
});

// Order matters: who is it -> which job -> how many times -> are the values valid -> save
// (the id is checked before the body, so a bad URL never costs a body validation, and
//  authenticate runs before the limiter because the limiter needs req.user)
router.put(
    "/:id/review",
    authenticate,
    validate(jobIdParamSchema, "params"),
    reviewLimiter,
    validateReviewBody,
    submitReview
);

export default router;