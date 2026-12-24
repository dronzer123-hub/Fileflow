import crypto from "node:crypto";
import { asyncHandler } from "../utils/asyncHandler.js";
import { clientUrl } from "../utils/clientUrl.js";
import { logger } from "../utils/logger.js";
import { findOrCreateGoogleUser, googleAuthUrl, googleEnabled, googleProfile } from "../services/google.service.js";
import { requestPasswordReset, resetPassword } from "../services/passwordReset.service.js";
import {
    registerUser,
    loginUser,
    refreshSession,
    logoutUser,
    getCurrentUser,
    issueTokens,
} from "../services/auth.service.js";

// Keep this in step with REFRESH_TOKEN_EXPIRY (here: 7 days)
const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const refreshCookieOptions = {
    httpOnly: true, // not readable by browser JavaScript
    secure: process.env.NODE_ENV === "production", // HTTPS only in production
    sameSite: "lax", // use "none" if the client and API are on different sites
    path: "/api/auth", // only sent to the auth routes
};

export const register = asyncHandler(async (req, res) => {
    // req.body was already validated and cleaned by the validate middleware
    const user = await registerUser(req.body);

    res.status(201).json({
        success: true,
        message: "Account created.",
        data: { user },
    });
});

export const login = asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await loginUser(req.body);

    res
        .status(200)
        .cookie("refreshToken", refreshToken, {
            ...refreshCookieOptions,
            maxAge: REFRESH_COOKIE_MAX_AGE,
        })
        .json({
            success: true,
            message: "Logged in.",
            data: { user, accessToken },
        });
});

export const me = asyncHandler(async (req, res) => {
    // req.user is set by the auth middleware
    const user = await getCurrentUser(req.user._id);

    res.status(200).json({
        success: true,
        data: { user },
    });
});

// Optional: needs the refresh-token flow
export const refresh = asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await refreshSession(
        req.cookies?.refreshToken
    );

    res
        .status(200)
        .cookie("refreshToken", refreshToken, {
            ...refreshCookieOptions,
            maxAge: REFRESH_COOKIE_MAX_AGE,
        })
        .json({
            success: true,
            data: { user, accessToken },
        });
});

// Optional: needs the refresh-token flow
export const logout = asyncHandler(async (req, res) => {
    await logoutUser(req.user._id);

    res
        .status(200)
        .clearCookie("refreshToken", refreshCookieOptions)
        .json({ success: true, message: "Logged out." });
});

export const forgotPassword = asyncHandler(async (req, res) => {
    // not awaited: the reply takes the same time whether or not the account exists
    requestPasswordReset(req.body.email).catch((error) => logger.error({ err: error }, "Password reset request failed"));
    res.json({ success: true, message: "If an account exists for that email, a reset link is on its way." });
});

export const completePasswordReset = asyncHandler(async (req, res) => {
    await resetPassword(req.body);
    res.clearCookie("refreshToken", refreshCookieOptions).json({ success: true, message: "Password changed. Please log in." });
});

export const providers = (req, res) => res.json({ success: true, data: { google: googleEnabled() } });

// "state" ties Google's answer to the browser that started the sign-in
const stateCookie = { ...refreshCookieOptions, sameSite: "lax" };

export const googleStart = (req, res) => {
    if (!googleEnabled()) return res.redirect(`${clientUrl()}/login?oauth=failed`);
    const state = crypto.randomBytes(24).toString("hex");
    res.cookie("oauthState", state, { ...stateCookie, maxAge: 10 * 60 * 1000 }).redirect(googleAuthUrl(state));
};

export const googleCallback = asyncHandler(async (req, res) => {
    const { code, state } = req.query;
    const expected = req.cookies?.oauthState;
    res.clearCookie("oauthState", stateCookie);
    try {
        if (!googleEnabled() || typeof code !== "string" || !expected || state !== expected) throw new Error("Sign-in was cancelled or the state did not match.");
        const user = await findOrCreateGoogleUser(await googleProfile(code));
        const { refreshToken } = await issueTokens(user);
        // no token in the address: the app exchanges the cookie for one
        res.cookie("refreshToken", refreshToken, { ...refreshCookieOptions, maxAge: REFRESH_COOKIE_MAX_AGE }).redirect(`${clientUrl()}/login?oauth=success`);
    } catch (error) {
        logger.warn({ err: error }, "Google sign-in failed");
        res.redirect(`${clientUrl()}/login?oauth=failed`);
    }
});
