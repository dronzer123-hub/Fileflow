import "dotenv/config"; // must be first: the Redis, storage and limit settings are read while other files load

import { app } from "./app.js";
import { connectDB, disconnectDB } from "./db/index.js";
import { describeStorage } from "./services/storage.service.js";
import { logger } from "./utils/logger.js";
import env from "./config/env.js";

const PORT = env.PORT;
const SHUTDOWN_TIMEOUT_MS = env.SHUTDOWN_TIMEOUT_MS;

let server;
let shuttingDown = false;

const start = async () => {
  // Connect to MongoDB before accepting requests
  await connectDB();

  server = app.listen(PORT, () => {
    logger.info(
      {
        port: PORT,
        env: env.NODE_ENV,
        storage: describeStorage(),
      },
      "API listening"
    );
  });

  // Handle HTTP server errors
  server.on("error", (error) => {
    logger.error(
      { err: error },
      error.code === "EADDRINUSE"
        ? `Port ${PORT} is already in use`
        : "HTTP server error"
    );

    shutdown("serverError", { fatal: true });
  });
};

/**
 * Gracefully shuts down the API:
 * 1. Stop accepting new requests.
 * 2. Allow active requests to finish.
 * 3. Disconnect MongoDB.
 * 4. Exit with the appropriate status code.
 */
const shutdown = async (reason, { fatal = false } = {}) => {
  if (shuttingDown) return;

  shuttingDown = true;

  logger.info({ reason, fatal }, "Shutting down API...");

  const forceTimer = setTimeout(() => {
    logger.error("Shutdown took too long, forcing exit");

    server?.closeAllConnections?.();

    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  forceTimer.unref();

  let failed = false;

  try {
    if (server?.listening) {
      const closed = new Promise((resolve) => {
        server.close(resolve);
      });

      // Close idle keep-alive connections
      const sweeper = setInterval(() => {
        server.closeIdleConnections?.();
      }, 200);

      server.closeIdleConnections?.();

      await closed;

      clearInterval(sweeper);
    }
  } catch (error) {
    failed = true;

    logger.error(
      { err: error },
      "Could not close the HTTP server"
    );
  }

  try {
    await disconnectDB();
  } catch (error) {
    failed = true;

    logger.error(
      { err: error },
      "Could not close the database connection"
    );
  }

  clearTimeout(forceTimer);

  const code = fatal || failed ? 1 : 0;

  logger.info({ code }, "API stopped");

  process.exit(code);
};

// Handle termination signals
const onSignal = (signal) => {
  if (shuttingDown) {
    logger.warn({ signal }, "Second stop signal, exiting now");
    process.exit(1);
  }

  shutdown(signal);
};

process.on("SIGINT", () => onSignal("SIGINT"));
process.on("SIGTERM", () => onSignal("SIGTERM"));

// Handle unexpected errors
process.on("unhandledRejection", (error) => {
  logger.error({ err: error }, "Unhandled promise rejection");

  shutdown("unhandledRejection", { fatal: true });
});

process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "Uncaught exception");

  shutdown("uncaughtException", { fatal: true });
});

// Start the application
start().catch((error) => {
  logger.error({ err: error }, "API failed to start");
  process.exit(1);
});
