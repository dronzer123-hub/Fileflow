import api from "./axiosClient.js";

/*
 * Job calls. Each function returns plain data (never the Axios response) and throws the Axios error
 * on failure; screens turn it into text with getApiError(error).
 * The API answers { success, message, data: ... }; `unwrap` returns the `data` part.
 */

const unwrap = (response) => response.data?.data ?? response.data;

// Never put user input into a URL unencoded
const jobUrl = (id) => `/jobs/${encodeURIComponent(id)}`;

// Drops empty filters so the URL stays clean: { status: "", page: 1 } -> { page: 1 }
const cleanParams = (params = {}) =>
    Object.fromEntries(
        Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== "")
    );

/**
 * Uploads one invoice (multipart, field name "file").
 * onProgress(percent 0-100) is called while the bytes are sent; `signal` (AbortController) cancels it.
 * No 30 s limit: a big file on a slow connection may take longer. The server still enforces size and type.
 * Returns the created job { id, originalName, status: "queued", ... }.
 */
export const uploadFile = async (file, { onProgress, signal } = {}) => {
    const form = new FormData();
    form.append("file", file);
    const response = await api.post("/jobs", form, {
        timeout: 0,
        signal,
        // Do not set Content-Type by hand: the browser adds the multipart boundary itself
        onUploadProgress: (event) => {
            if (typeof onProgress === "function" && event.total) {
                onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
            }
        },
    });
    return unwrap(response).job;
};

/**
 * Lists the user's jobs. params: { page, limit, status, search, sort, ... }, sent as the query string.
 * Returns { jobs: [...], pagination: { page, limit, total, totalPages, hasMore } }.
 */
export const listJobs = async (params = {}, { signal } = {}) => {
    const response = await api.get("/jobs", { params: cleanParams(params), signal });
    return unwrap(response);
};

/** One job with its extraction result and timeline: { job, result (or null), events: [...] }. */
export const getJob = async (id, { signal } = {}) => unwrap(await api.get(jobUrl(id), { signal }));

/** Counts for the dashboard cards. */
export const getStats = async ({ signal } = {}) => unwrap(await api.get("/jobs/stats", { signal }));

/**
 * Puts a failed job back in the queue. Returns the job (status "queued").
 * If the queue is unavailable the API answers 503 and this throws: getApiError shows its message.
 */
export const retryJob = async (id) => unwrap(await api.post(`${jobUrl(id)}/retry`)).job;

/** Reads a finished job's file again. Returns the job (status "queued"). */
export const reprocessJob = async (id) => unwrap(await api.post(`${jobUrl(id)}/reprocess`)).job;

export const setPaid = async (id, paid) => unwrap(await api.put(`${jobUrl(id)}/paid`, { paid }));

export const setVendor = async (id, vendorName) => unwrap(await api.put(`${jobUrl(id)}/vendor`, { vendorName }));

/** { id (the next job that needs review, or null), waiting } */
export const nextForReview = async (after) => unwrap(await api.get("/jobs/next-review", { params: cleanParams({ after }) }));

/** Payments due and spending totals. `today` is the user's calendar day, YYYY-MM-DD. */
export const getInsights = async (today) => unwrap(await api.get("/jobs/insights", { params: { today } }));

/** Deletes a job and its stored file. Returns nothing. */
export const deleteJob = async (id) => {
    await api.delete(jobUrl(id));
};

/** Saves the user's corrections. `fields` is exactly what the review form holds. */
export const submitReview = async (id, fields) => unwrap(await api.put(`${jobUrl(id)}/review`, fields));

/**
 * Downloads the original file. Returns { blob, filename }.
 * Use saveBlob(blob, filename) to hand it to the browser.
 */
export const downloadFile = (id) => downloadBlob(`${jobUrl(id)}/file`, undefined, "invoice");

/** Excel or CSV of the finished invoices. params: { format: "xlsx" | "csv", status, jobType, search, sort }. */
export const exportJobs = (params) => downloadBlob("/jobs/export", cleanParams(params), `invoices.${params.format}`);

// GETs a file and reads its name from the headers. Returns { blob, filename }.
const downloadBlob = async (url, params, fallbackName) => {
    let response;
    try {
        response = await api.get(url, { params, responseType: "blob", timeout: 0 });
    } catch (error) {
        // An error body arrives as a Blob too: turn it back into JSON so getApiError can read the message
        const data = error?.response?.data;
        if (data instanceof Blob || typeof data === "string") {
            try {
                error.response.data = JSON.parse(typeof data === "string" ? data : await data.text());
            } catch {
                error.response.data = null;
            }
        }
        throw error;
    }
    const disposition = response.headers?.["content-disposition"] ?? "";
    // Prefer the full UTF-8 name (filename*); the plain filename="..." is only an ASCII fallback
    const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition) ?? /filename="?([^";]+)"?/i.exec(disposition);
    let filename = fallbackName;
    if (match) {
        const raw = match[1];
        try {
            filename = decodeURIComponent(raw);
        } catch {
            filename = raw;
        }
    }
    return { blob: response.data, filename };
};

/** Starts a browser download for a Blob. */
export const saveBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/* ---------------------------------------------------------------- field definitions */

/** The registry of known invoice fields (labels, types) the review form is built from. */
export const fieldsApi = {
    list: async ({ signal } = {}) => unwrap(await api.get("/fields", { signal })),
};
export const getFields = fieldsApi.list;


/**
 * Uploads a .zip of invoices (field name "archive"). The server unpacks it safely and queues every
 * supported file. Returns { batchId, acceptedCount, rejectedCount, rejected: [{ name, reason }] }.
 */
export const uploadZip = async (file, { onProgress, signal } = {}) => {
    const form = new FormData();
    form.append("archive", file);
    const response = await api.post("/jobs/zip", form, {
        timeout: 0,
        signal,
        onUploadProgress: (event) => {
            if (typeof onProgress === "function" && event.total) {
                onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
            }
        },
    });
    return unwrap(response);
};
