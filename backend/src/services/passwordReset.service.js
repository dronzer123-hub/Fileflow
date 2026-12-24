import crypto from "node:crypto";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";
import { clientUrl } from "../utils/clientUrl.js";
import { logger } from "../utils/logger.js";
import { sendMail } from "../utils/mailer.js";

const LIFETIME_MS = 30 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");

/** Emails a reset link if the account exists. The caller answers the same way either way. */
export const requestPasswordReset = async (email) => {
    const token = crypto.randomBytes(32).toString("hex");
    const now = Date.now();
    // one email a minute per account, so nobody's inbox can be flooded
    const user = await User.findOneAndUpdate(
        { email, $or: [{ passwordResetExpires: null }, { passwordResetExpires: { $lt: new Date(now + LIFETIME_MS - RESEND_AFTER_MS) } }] },
        { $set: { passwordResetHash: hash(token), passwordResetExpires: new Date(now + LIFETIME_MS) } }
    ).lean();
    if (!user) return;

    await sendMail({
        to: user.email,
        subject: "Reset your FileFlow password",
        // the token is after "#", which browsers never send to a server, so it stays out of logs
        text: `Open this link to choose a new password. It works once and expires in 30 minutes.\n\n${clientUrl()}/reset-password#${token}\n\nIf you did not ask for this, ignore this email.`,
    }).catch((error) => logger.error({ err: error }, "Could not send the password reset email"));
};

export const resetPassword = async ({ token, password }) => {
    // finding and clearing the token in one step means it cannot be used twice
    const user = await User.findOneAndUpdate(
        { passwordResetHash: hash(token), passwordResetExpires: { $gt: new Date() } },
        { $unset: { passwordResetHash: 1, passwordResetExpires: 1, refreshToken: 1 } },
        { new: true }
    );
    if (!user) throw ApiError.badRequest("This reset link is invalid or has expired. Ask for a new one.");

    user.password = password; // the model hook hashes it
    user.sessionsValidFrom = new Date();
    await user.save();
};
