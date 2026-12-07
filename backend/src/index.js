import "dotenv/config"; // must be first: every file imported below can then read the .env values
import { app } from "./app.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { describeStorage } from "./services/storage.service.js";
import { logger } from "./utils/logger.js";

const PORT = Number(process.env.PORT) || 5000;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 15000;

let server;
let shuttingDown = false;

const start = async () => {
    // The database first: there is no point accepting requests that cannot be answered
    await connectDB();

    server = app.listen(PORT, (error) => {
        // Express 5 also hands start-up errors to this callback; the "error" listener below deals with them
        if (error) return;
        logger.info({ port: PORT, env: process.env.NODE_ENV ?? "development", storage: describeStorage() }, "API listening");
    });

    // Errors of the HTTP server itself (the Express app does not emit these)
    server.on("error", (error) => {
        logger.error(
            { err: error },
            error.code === "EADDRINUSE" ? `Port ${PORT} is already in use` : "HTTP server error"
        );
        shutdown("serverError", { fatal: true });
    });
};

/**
 * Stops the API: no new requests, requests already running get to finish,
 * then the database is closed. After a crash the exit code is 1 so Docker / the host restarts it.
 */
const shutdown = async (reason, { fatal = false } = {}) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason, fatal }, "Shutting down API...");

    const forceTimer = setTimeout(() => {
        logger.error("Shutdown took too long, forcing exit");
        server?.closeAllConnections?.(); // drop connections that are still open
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    let failed = false;
    try {
        if (server?.listening) {
            // Stop accepting new connections; wait for the requests that are running now
            const closed = new Promise((resolve) => server.close(resolve));
            // Browsers keep connections open between requests. Close each one as soon as it is idle,
            // otherwise the server would wait for them to time out (several seconds).
            const sweeper = setInterval(() => server.closeIdleConnections?.(), 200);
            server.closeIdleConnections?.();
            await closed;
            clearInterval(sweeper);
        }
    } catch (error) {
        failed = true;
        logger.error({ err: error }, "Could not close the HTTP server");
    }

    try {
        await disconnectDB();
    } catch (error) {
        failed = true;
        logger.error({ err: error }, "Could not close the database connection");
    }

    const code = fatal || failed ? 1 : 0;
    logger.info({ code }, "API stopped");
    process.exit(code);
};

const onSignal = (signal) => {
    if (shuttingDown) {
        logger.warn({ signal }, "Second stop signal, exiting now");
        process.exit(1);
    }
    shutdown(signal);
};
process.on("SIGINT", () => onSignal("SIGINT"));
process.on("SIGTERM", () => onSignal("SIGTERM"));

// After these the process may be in a bad state: log, stop, exit with an error code
process.on("unhandledRejection", (error) => {
    logger.error({ err: error }, "Unhandled promise rejection");
    shutdown("unhandledRejection", { fatal: true });
});
process.on("uncaughtException", (error) => {
    logger.error({ err: error }, "Uncaught exception");
    shutdown("uncaughtException", { fatal: true });
});

start().catch((error) => {
    logger.error({ err: error }, "API failed to start");
    process.exit(1);
});