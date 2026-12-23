import { ExtractionResult } from "../models/ExtractionResult.js";

/*
 * Search over everything read from an invoice. The caller passes only the owner's job ids,
 * so one user can never match another's data.
 */

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SEPARATORS = "[\\s\\-./]*";

// For identifiers: "955704906" also finds "955-70-4906", and "st20260142" finds "ST/2026/0142"
const loosePattern = (text) => {
    const chars = [...text.replace(/[\s\-./]/g, "")];
    return /\d/.test(text) && chars.length >= 4 ? chars.map(escapeRegex).join(SEPARATORS) : escapeRegex(text);
};

// YYYY-MM-DD, or two numbers and a year (read both as day-month and month-day)
export const searchDates = (text) => {
    const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const other = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    const parts = iso ? [[iso[1], iso[2], iso[3]]] : other ? [[other[3], other[2], other[1]], [other[3], other[1], other[2]]] : [];

    const starts = parts
        .map(([y, m, d]) => ({ date: new Date(Date.UTC(y, m - 1, d)), month: Number(m), day: Number(d) }))
        .filter(({ date, month, day }) => date.getUTCMonth() === month - 1 && date.getUTCDate() === day)
        .map(({ date }) => date.getTime());

    return [...new Set(starts)].map((start) => ({ $gte: new Date(start), $lt: new Date(start + 86_400_000) }));
};

// "3,034", "$3034.00" and "Rs. 3034" all mean 3034
export const searchAmount = (text) => {
    const bare = text.replace(/^(?:rs\.?|inr|usd|eur|gbp|[$₹€£])\s*/i, "").replace(/,/g, "");
    return /^\d+(\.\d{1,2})?$/.test(bare) ? Number(bare) : null;
};

// The choices in the "search in" dropdown (client/src/utils/constants.js must list the same)
export const SEARCH_FIELDS = ["all", "vendor", "invoiceNumber", "taxId", "amount", "date", "currency", "lineItem", "fileName"];

// Extra-field keys that hold a tax identifier. CGST / SGST / IGST are tax amounts, so they are not here.
const TAX_ID_KEYS = /^(?:tax_id|pan|gstin\w*|gst_no|gst_number|vat_no|vat_number)$/;

/** The conditions under which an extraction result matches. Empty when the text cannot be that kind of value. */
export const searchConditions = (text, field = "all") => {
    const loose = { $regex: loosePattern(text), $options: "i" };
    const plain = { $regex: escapeRegex(text), $options: "i" };

    const amount = searchAmount(text);
    const dates = searchDates(text);

    const byField = {
        vendor: [{ vendorName: plain }],
        invoiceNumber: [{ invoiceNumber: loose }],
        taxId: [{ extraFields: { $elemMatch: { key: TAX_ID_KEYS, value: loose } } }],
        amount: amount === null ? [] : [{ totalAmount: amount }],
        date: dates.map((range) => ({ invoiceDate: range })),
        currency: [{ currency: plain }],
        lineItem: [{ "lineItems.description": plain }],
        fileName: [], // lives on the job, not on the result
    };
    if (field !== "all") return byField[field] ?? [];

    return [
        ...["vendor", "invoiceNumber", "amount", "date", "currency", "lineItem"].flatMap((name) => byField[name]),
        { "extraFields.value": loose }, // every other value: tax ids, PO number, addresses ...
        ...(amount === null ? [] : [{ "extraFields.parsedValue": amount }]),
        // typed extra dates (due date) are stored as YYYY-MM-DD text
        ...dates.map((range) => ({ "extraFields.parsedValue": range.$gte.toISOString().slice(0, 10) })),
    ];
};

/** Which of these jobs have extracted data that matches */
export const matchingJobIds = async (jobIds, text, field) => {
    const conditions = searchConditions(text, field);
    if (conditions.length === 0) return []; // MongoDB rejects an empty $or
    return ExtractionResult.distinct("job", { job: { $in: jobIds }, $or: conditions });
};
