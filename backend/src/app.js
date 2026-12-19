import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";


import authRoutes from "./routes/auth.routes.js";
import jobRoutes from "./routes/job.routes.js";
import reviewRoutes from "./routes/review.routes.js";
import fieldRoutes from "./routes/field.routes.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";

/*
 * Builds the Express app WITHOUT starting it (server.js / index.js listens), so tests can import it.
 * Order matters: security headers -> CORS -> body parsing -> cookies -> logging -> rate limit -> routes
 * -> "route not found" -> error handler (these last two must always be last).
 */
export const app = express();

app.disable("x-powered-by");
// Behind a proxy (Render, Railway, Nginx...) set TRUST_PROXY=1 so rate limits see the visitor's IP, not the proxy's
if (process.env.TRUST_PROXY) {
    app.set("trust proxy", /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
}

app.use(helmet());

// Only the front end may call the API from a browser. credentials: true lets the refresh cookie travel.
// CLIENT_ORIGIN can list several origins separated by commas.
const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            // No Origin header = Postman, curl, server-to-server: not a browser, so CORS does not apply
            if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
            return callback(null, false); // no CORS headers: the browser blocks it
        },
        credentials: true,
        exposedHeaders: ["Content-Disposition"], // lets the client read the file name of a download
    })
);

app.use(express.json({ limit: "1mb" })); // file uploads are multipart and handled by multer, not here
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(cookieParser()); // without this, POST /api/auth/refresh can never read the cookie

if (process.env.NODE_ENV !== "test") {
    app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
}

// A general ceiling per IP; login/register/upload/review have stricter limits of their own
app.use(
    "/api",
    rateLimit({
        windowMs: 15 * 60 * 1000,
        max: Number(process.env.API_RATE_LIMIT) || 1000,
        standardHeaders: true,
        legacyHeaders: false,
        message: { success: false, message: "Too many requests. Please slow down." },
    })
);

// ---------------------------------------------------------------- routes

app.use("/api/auth", authRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/jobs", reviewRoutes); // adds PUT /api/jobs/:id/review (job.routes.js has no PUT)
app.use("/api/fields", fieldRoutes);

// ---------------------------------------------------------------- always last
app.use(notFound);
app.use(errorHandler);

export default app;