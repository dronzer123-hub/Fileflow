import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

// SHA-256 of a file's bytes, read as a stream so a large file is never held in memory
export const hashFile = async (filePath) => {
    const hash = createHash("sha256");
    await pipeline(createReadStream(filePath), hash);
    return hash.digest("hex");
};
