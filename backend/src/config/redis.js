/*
 * Shared Redis connection settings for the queue (API side) and the worker.
 *
 * These are plain settings objects, not open connections: BullMQ opens (and closes) its own
 * connections from them. Local Redis needs only host and port; a hosted Redis (Upstash, Redis Cloud, ...)
 * also needs REDIS_PASSWORD and REDIS_TLS=true.
 */

const readPort = (raw) => {
    if (raw === undefined || raw === "") return 6379;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`REDIS_PORT must be a number between 1 and 65535 (got "${raw}"). Check your .env file.`);
    }
    return port;
};

const readBoolean = (raw) => ["true", "1", "yes"].includes(String(raw ?? "").trim().toLowerCase());

const host = (process.env.REDIS_HOST || "localhost").trim();
const port = readPort(process.env.REDIS_PORT);
const password = process.env.REDIS_PASSWORD || undefined; // an empty value means "no password"
const useTls = readBoolean(process.env.REDIS_TLS);

const base = {
    host,
    port,
    ...(password ? { password } : {}),
    // A hosted Redis needs an encrypted connection; the servername must match the host for the certificate check
    ...(useTls ? { tls: { servername: host } } : {}),
    connectTimeout: 5000, // give up on one connection attempt after 5 s (it is retried automatically)
};

/**
 * For the WORKER. BullMQ requires maxRetriesPerRequest: null here: a worker waits on Redis with long
 * blocking commands, and with any other value ioredis would cancel them with an error. With null the worker
 * simply waits and reconnects by itself when Redis comes back.
 */
export const redisConnection = {
    ...base,
    maxRetriesPerRequest: null,
};

/**
 * For the API (the producer side). The opposite policy: when Redis is down, a command must FAIL FAST
 * instead of waiting for it to come back, so an upload gets a clean error and not a request that hangs.
 */
export const producerConnection = {
    ...base,
    enableOfflineQueue: false, // do not buffer commands while disconnected
    maxRetriesPerRequest: 1,
};

// Safe to log: never includes the password
export const describeRedis = () => `${useTls ? "rediss" : "redis"}://${host}:${port}`;