import { User } from "../models/User.js";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI);

export const googleAuthUrl = (state) =>
    `${AUTH_URL}?${new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI,
        response_type: "code",
        scope: "openid email profile",
        prompt: "select_account",
        state,
    })}`;

/** Swaps the one-time code for the person's verified Google profile. */
export const googleProfile = async (code) => {
    const response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            code,
            client_id: process.env.GOOGLE_CLIENT_ID,
            client_secret: process.env.GOOGLE_CLIENT_SECRET,
            redirect_uri: process.env.GOOGLE_REDIRECT_URI,
            grant_type: "authorization_code",
        }),
        signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Google refused the sign-in code (${response.status}).`);

    // The ID token came straight from Google over HTTPS, so its claims are read and checked here
    const { id_token: idToken } = await response.json();
    const claims = JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"));
    const issuerOk = ["accounts.google.com", "https://accounts.google.com"].includes(claims.iss);
    if (!issuerOk || claims.aud !== process.env.GOOGLE_CLIENT_ID || claims.exp * 1000 < Date.now()) throw new Error("Invalid Google ID token.");
    if (!claims.sub || !claims.email || claims.email_verified !== true) throw new Error("Google has not verified this email address.");
    return { googleId: claims.sub, email: claims.email.toLowerCase(), name: claims.name || claims.email.split("@")[0] };
};

export const findOrCreateGoogleUser = async ({ googleId, email, name }) => {
    const known = await User.findOne({ googleId });
    if (known) return known;

    const sameEmail = await User.findOne({ email }).select("+password");
    if (!sameEmail) return User.create({ googleId, email, name });

    // Sign-up never verified this email, so someone else may have set the old password:
    // drop it and end old sessions. The owner can set a new one with "Forgot password".
    sameEmail.googleId = googleId;
    sameEmail.password = undefined;
    sameEmail.refreshToken = undefined;
    sameEmail.sessionsValidFrom = new Date();
    await sameEmail.save({ validateBeforeSave: false });
    return sameEmail;
};
