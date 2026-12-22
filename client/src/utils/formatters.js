import { CONFIDENCE_LEVELS, EMPTY_VALUE } from "./constants.js";

/*
 * Turn API values into text for the screens. None of these ever throws: a missing or broken
 * value gives "—" instead of "Invalid Date" or "NaN".
 */

const isBlank = (value) => value === null || value === undefined || value === "";

const toDate = (value) => {
    if (isBlank(value)) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

const toNumber = (value) => {
    if (isBlank(value) || typeof value === "boolean") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

/** 1536 -> "1.5 KB" */
export const formatFileSize = (bytes) => {
    const size = toNumber(bytes);
    if (size === null || size < 0) return EMPTY_VALUE;
    if (size < 1024) return `${size} B`;
    const units = ["KB", "MB", "GB"];
    let value = size / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
};

/**
 * A calendar date, e.g. "12 Mar 2026".
 * An invoice date is a day, not a moment: the API stores it as midnight UTC, so it is shown in UTC.
 * In a timezone behind UTC the local reading would be the day before.
 */
export const formatDate = (value) => {
    const date = toDate(value);
    if (!date) return EMPTY_VALUE;
    return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
};

/** A moment (upload time, event time) in the viewer's timezone, e.g. "12 Mar 2026, 4:05 pm" */
export const formatDateTime = (value) => {
    const date = toDate(value);
    if (!date) return EMPTY_VALUE;
    return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
};

/** "just now", "5 minutes ago", "2 days ago"; older than 30 days falls back to the date */
export const formatRelativeTime = (value, now = Date.now()) => {
    const date = toDate(value);
    if (!date) return EMPTY_VALUE;
    const seconds = Math.round((now - date.getTime()) / 1000);
    if (seconds < 0) return formatDateTime(date); // a clock difference: do not say "in the future"
    if (seconds < 45) return "just now";
    const steps = [
        [60 * 60, 60, "minute"],
        [60 * 60 * 24, 60 * 60, "hour"],
        [60 * 60 * 24 * 30, 60 * 60 * 24, "day"],
    ];
    for (const [limit, unitSeconds, unit] of steps) {
        if (seconds < limit) {
            const count = Math.max(1, Math.round(seconds / unitSeconds));
            return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
        }
    }
    return formatDate(date);
};

/** (1234.5, "INR") -> "₹1,234.50". An unknown or missing currency code shows the plain number. */
export const formatCurrency = (amount, currency) => {
    const number = toNumber(amount);
    if (number === null) return EMPTY_VALUE;
    if (currency) {
        try {
            return new Intl.NumberFormat(undefined, { style: "currency", currency: String(currency).toUpperCase() }).format(number);
        } catch {
            // not a real currency code: fall through
        }
    }
    return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(number);
};

/** A plain number with separators, e.g. quantities: 1200 -> "1,200" */
export const formatNumber = (value, maxDecimals = 2) => {
    const number = toNumber(value);
    if (number === null) return EMPTY_VALUE;
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: maxDecimals }).format(number);
};

/** Confidence 0..1 -> "87%" (values outside 0..1 are clamped) */
export const formatConfidence = (value) => {
    const number = toNumber(value);
    if (number === null) return EMPTY_VALUE;
    return `${Math.round(Math.min(1, Math.max(0, number)) * 100)}%`;
};

/** The level object (label + text colour class) for a confidence value, or null when there is none */
export const confidenceLevel = (value) => {
    const number = toNumber(value);
    if (number === null) return null;
    return CONFIDENCE_LEVELS.find((level) => number >= level.min) ?? CONFIDENCE_LEVELS.at(-1);
};

/** 850 -> "850 ms", 4200 -> "4.2 s", 125000 -> "2 min 5 s" */
export const formatDuration = (ms) => {
    const value = toNumber(ms);
    if (value === null || value < 0) return EMPTY_VALUE;
    if (value < 1000) return `${Math.round(value)} ms`;
    const seconds = value / 1000;
    if (seconds < 60) return `${seconds.toFixed(1)} s`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes} min ${Math.round(seconds - minutes * 60)} s`;
};

/** A very long file name shortened in the middle so the extension stays visible: "invoice-2026-…-final.pdf" */
export const truncateMiddle = (text, max = 40) => {
    const value = String(text ?? "");
    if (value.length <= max || max < 8) return value;
    const keepEnd = Math.ceil((max - 1) / 2);
    const keepStart = max - 1 - keepEnd;
    return `${value.slice(0, keepStart)}…${value.slice(value.length - keepEnd)}`;
};

/** "needs_review" -> "Needs review" (for a status or key with no label of its own) */
export const humanize = (key) => {
    const text = String(key ?? "").replace(/[_-]+/g, " ").trim();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : EMPTY_VALUE;
};
