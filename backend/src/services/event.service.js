import { AsyncLocalStorage } from "node:async_hooks";
import { JobEvent } from "../models/JobEvent.js";
import { logger } from "../utils/logger.js";

const MAX_MESSAGE_LENGTH = 500; // matches the maxlength in the JobEvent model
const MAX_METADATA_CHARS = 4000;

// Keeps metadata small, plain and safe to store
const cleanMetadata = (metadata) => {
    if (metadata === undefined || metadata === null) return {};

    try {
        // The JSON round trip drops functions and undefined values and turns dates into strings
        const json = JSON.stringify(metadata);
        if (json.length > MAX_METADATA_CHARS) {
            return { truncated: true, note: "Metadata was too large to store." };
        }
        const plain = JSON.parse(json);
        return typeof plain === "object" && !Array.isArray(plain) ? plain : { value: plain };
    } catch {
        return { truncated: true, note: "Metadata could not be stored." };
    }
};

// While a job is being processed, its history entries are collected in memory and written with ONE
// insert at the end, instead of one database round trip per entry (9 round trips x 150 ms = over a
// second of waiting per job on a hosted database).
const buffers = new AsyncLocalStorage();

export const withBufferedEvents = async (fn) => {
    const buffer = [];
    try {
        return await buffers.run(buffer, fn);
    } finally {
        if (buffer.length > 0) {
            await JobEvent.insertMany(buffer, { ordered: false }).catch((error) =>
                logger.error({ err: error }, "Failed to record job events")
            );
        }
    }
};

/**
 * Adds one entry to a job's history.
 * Never throws: a failed history write must not break upload or processing.
 * Returns the saved event, or null if saving failed.
 */
export const recordEvent = async (jobId, type, message, metadata = {}) => {
    try {
        const entry = {
            job: jobId,
            type,
            message: String(message ?? "").slice(0, MAX_MESSAGE_LENGTH),
            metadata: cleanMetadata(metadata),
            createdAt: new Date(),
        };
        const buffer = buffers.getStore();
        if (buffer) {
            buffer.push(entry);
            return entry;
        }
        return await JobEvent.create(entry);
    } catch (error) {
        logger.error({ err: error, jobId, type }, "Failed to record job event");
        return null;
    }
};