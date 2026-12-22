import { getApiError } from "../api/axiosClient.js";
import { uploadFile } from "../api/jobsApi.js";

export const MAX_FILES_PER_DROP = 2000; // the browser keeps every file in memory, so keep this sane
export const UPLOAD_CONCURRENCY = 6; // files sent at the same time
const MAX_RETRIES = 5;

/** Waits `ms`, but wakes up early (rejecting) if the signal is aborted. */
const sleep = (ms, signal) =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });

/** Seconds to wait after a 429: the server's Retry-After header if it sent one, else 2, 4, 8, 16, 30. */
export function retryDelaySeconds(error, attempt) {
    const header = Number(error?.response?.headers?.["retry-after"]);
    if (Number.isFinite(header) && header > 0) return Math.min(header, 120);
    return Math.min(2 ** (attempt + 1), 30);
}

/**
 * Uploads one file. If the server says "too many requests" (429) it waits and tries again, up to 5 times,
 * calling onWait(secondsLeft) every second so the screen can show a countdown. Other errors are thrown as they are.
 */
export async function uploadWithRetry(file, { signal, onProgress, onWait } = {}) {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await uploadFile(file, { signal, onProgress });
        } catch (error) {
            const limited = error?.response?.status === 429;
            if (!limited || attempt >= MAX_RETRIES || signal?.aborted) throw error;
            const seconds = Math.ceil(retryDelaySeconds(error, attempt));
            for (let left = seconds; left > 0; left -= 1) {
                onWait?.(left);
                await sleep(1000, signal);
            }
            onWait?.(0);
        }
    }
}

/** Runs worker(item) for every item with at most `concurrency` running at once. Stops taking new items when aborted. */
export async function runPool(items, worker, { concurrency = UPLOAD_CONCURRENCY, signal } = {}) {
    let next = 0;
    const lane = async () => {
        while (!signal?.aborted) {
            const index = next++;
            if (index >= items.length) return;
            await worker(items[index]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, lane));
}

export const describeUploadError = (error) => getApiError(error).message;
