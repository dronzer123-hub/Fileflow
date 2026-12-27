/*
 * Values the screens share. The lists mirror the API (server/src/models/Job.js and
 * validators/job.schema.js): if the server changes one, change it here too.
 */

// ---------------------------------------------------------------- jobs
export const JOB_STATUSES = ["queued", "processing", "completed", "needs_review", "failed"];
export const JOB_TYPES = ["invoice_extraction", "csv_import"];

// A job in one of these is still being worked on: the screens poll until it leaves them
export const ACTIVE_STATUSES = ["queued", "processing"];

// Tailwind only generates classes it can find written out in full, so never build these names from pieces
// `badge` colours the pill, `dot` the little status dot (pulses while the job is still being worked on).
export const STATUS_META = {
    queued: {
        label: "Queued",
        badge: "bg-slate-100 text-slate-700 ring-slate-300/70 dark:bg-slate-800/60 dark:text-slate-300 dark:ring-slate-600/50",
        dot: "bg-slate-400",
    },
    processing: {
        label: "Processing",
        badge: "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/25",
        dot: "bg-blue-500",
    },
    completed: {
        label: "Completed",
        badge: "bg-green-50 text-green-700 ring-green-200 dark:bg-green-500/10 dark:text-green-300 dark:ring-green-400/25",
        dot: "bg-green-500",
    },
    needs_review: {
        label: "Needs review",
        badge: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25",
        dot: "bg-amber-500",
    },
    failed: {
        label: "Failed",
        badge: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/25",
        dot: "bg-red-500",
    },
};

export const JOB_TYPE_LABELS = {
    invoice_extraction: "Invoice",
    csv_import: "CSV import",
};

// ---------------------------------------------------------------- list screen
export const PAGE_SIZE = 10; // the API default
export const MAX_PAGE_SIZE = 50; // the API refuses more than this
// "Search in" choices (server: services/search.service.js). The placeholder shows what to type.
export const SEARCH_FIELD_OPTIONS = [
    { value: "all", label: "All fields", placeholder: "Search vendor, invoice no., tax ID, amount, date…" },
    { value: "vendor", label: "Vendor", placeholder: "Vendor name, e.g. Sharma Traders" },
    { value: "invoiceNumber", label: "Invoice number", placeholder: "Invoice number, e.g. ST/2026/0142" },
    { value: "taxId", label: "Tax ID", placeholder: "GSTIN, PAN or VAT number" },
    { value: "amount", label: "Total amount", placeholder: "Exact total, e.g. 13700" },
    { value: "date", label: "Invoice date", placeholder: "Full date, e.g. 14/11/2026" },
    { value: "currency", label: "Currency", placeholder: "Currency code, e.g. INR" },
    { value: "lineItem", label: "Line item", placeholder: "Item description, e.g. toner" },
    { value: "fileName", label: "File name", placeholder: "Part of the file name" },
];
// Export dialog
export const PERIOD_OPTIONS = [
    { value: "all", label: "All dates" },
    { value: "after", label: "On or after a date" },
    { value: "before", label: "On or before a date" },
    { value: "between", label: "Between two dates" },
    { value: "thisMonth", label: "This month" },
    { value: "lastMonth", label: "Last month" },
    { value: "thisFy", label: "This financial year (Apr–Mar)" },
    { value: "lastFy", label: "Last financial year (Apr–Mar)" },
];
export const SORT_OPTIONS = [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
];

// ---------------------------------------------------------------- polling
export const POLL_INTERVAL_MS = 3000;

// ---------------------------------------------------------------- extraction result
export const EXTRACTION_METHOD_LABELS = {
    text: "PDF text",
    ocr: "OCR (scanned)",
    hybrid: "Text + OCR",
    ai: "AI",
};

// Core fields of an invoice, in the order the screens show them (keys match ExtractionResult)
export const CORE_FIELDS = [
    { key: "invoiceNumber", label: "Invoice number", type: "text" },
    { key: "invoiceDate", label: "Invoice date", type: "date" },
    { key: "vendorName", label: "Vendor", type: "text" },
    { key: "totalAmount", label: "Total amount", type: "currency" },
    { key: "currency", label: "Currency", type: "text" },
];

// The review form refuses to submit without these (the server checks the same three)
export const REQUIRED_CORE_FIELDS = ["invoiceNumber", "invoiceDate", "vendorName", "totalAmount"];

// Only for colouring a confidence value (0..1). The server decides what needs review, not these numbers.
export const CONFIDENCE_LEVELS = [
    { min: 0.85, label: "High", text: "text-green-700 dark:text-green-400" },
    { min: 0.6, label: "Medium", text: "text-amber-700 dark:text-amber-400" },
    { min: 0, label: "Low", text: "text-red-700 dark:text-red-400" },
];

export const EMPTY_VALUE = "—";

// ---------------------------------------------------------------- upload rules shown to the user
// The server checks the REAL file type and size again: these only give the user fast feedback.
// Keep MAX_FILE_SIZE_MB equal to MAX_FILE_SIZE_MB in the backend .env (set VITE_MAX_FILE_SIZE_MB in client/.env).
export const MAX_FILE_SIZE_MB = Number(import.meta.env?.VITE_MAX_FILE_SIZE_MB) || 10;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

// The shape react-dropzone's `accept` option expects
export const ACCEPTED_FILE_TYPES = {
    "application/pdf": [".pdf"],
    "image/png": [".png"],
    "image/jpeg": [".jpg", ".jpeg"],
    "text/csv": [".csv"],
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
};
export const ACCEPTED_FILE_LABEL = "PDF, PNG, JPG, CSV or XLSX";
