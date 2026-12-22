/* The job object from the API, read defensively so a renamed field never crashes a screen. */
export const jobId = (job) => job?.id ?? job?._id;
export const jobName = (job) => job?.originalName ?? job?.fileName ?? job?.filename ?? "Untitled file";
export const jobSize = (job) => job?.size ?? job?.fileSize ?? job?.sizeBytes ?? null;
export const jobError = (job) => job?.lastError ?? job?.error ?? null;
