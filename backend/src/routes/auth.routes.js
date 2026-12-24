import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema } from "../validators/auth.schema.js";
import { register, login, me, refresh, logout, forgotPassword, completePasswordReset, providers, googleStart, googleCallback } from "../controllers/auth.controller.js";

const router = Router();

// Guessing passwords and mass sign-ups are the classic attacks on these routes: limit them per IP.
// AUTH_RATE_LIMIT is how many attempts one IP gets per 15 minutes (default 30).
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.AUTH_RATE_LIMIT) || 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many attempts. Please wait a few minutes and try again." },
});

// Mounted at /api/auth in app.js, so these are:
//   POST /api/auth/register   POST /api/auth/login   POST /api/auth/refresh
//   GET  /api/auth/me         POST /api/auth/logout
router.post("/register", authLimiter, validate(registerSchema, "body"), register);
router.post("/login", authLimiter, validate(loginSchema, "body"), login);
router.post("/refresh", authLimiter, refresh); // no access token needed: it reads the httpOnly cookie
router.post("/forgot-password", authLimiter, validate(forgotPasswordSchema, "body"), forgotPassword);
router.post("/reset-password", authLimiter, validate(resetPasswordSchema, "body"), completePasswordReset);
router.get("/providers", providers);
router.get("/google", authLimiter, googleStart);
router.get("/google/callback", authLimiter, googleCallback);
router.get("/me", authenticate, me);
router.post("/logout", authenticate, logout);

export default router;