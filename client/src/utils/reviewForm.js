import { EMPTY_VALUE, REQUIRED_CORE_FIELDS } from "./constants.js";

/* Pure helpers for the review form, kept out of the component so they are easy to test. */

export const slugifyKey = (label) =>
    String(label ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 60);

const dateInputValue = (value) => {
    if (!value) return "";
    const text = String(value);
    return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
};

/**
 * What an extra field's input starts with. `value` is the text as printed ("Aug 02, 2023"), which a
 * date or number input cannot show (it renders empty), so those types start from the parsed value.
 */
const extraInputValue = (f) => {
    const parsed = f.parsedValue ?? f.value;
    if (f.valueType === "date") return dateInputValue(parsed);
    if (f.valueType === "number") return String(parsed ?? "");
    return f.value ?? "";
};

/** The form's starting values, taken from the saved ExtractionResult. */
export function initialForm(result) {
    const r = result ?? {};
    return {
        core: {
            invoiceNumber: r.invoiceNumber ?? "",
            invoiceDate: dateInputValue(r.invoiceDate),
            vendorName: r.vendorName ?? "",
            totalAmount: r.totalAmount === null || r.totalAmount === undefined ? "" : String(r.totalAmount),
            currency: r.currency ?? "",
        },
        extras: (r.extraFields ?? []).map((f, i) => ({
            rowId: `e${i}`,
            key: f.key,
            label: f.label ?? f.key,
            value: extraInputValue(f),
            original: extraInputValue(f),
            valueType: f.valueType ?? "text",
            confidence: f.confidence,
            edited: Boolean(f.edited),
            isNew: false,
            removed: false,
        })),
    };
}

/** Returns { fieldKey: "message" } (empty object when everything is fine). Extra rows are keyed `extra:<rowId>`. */
export function validateForm({ core, extras }) {
    const errors = {};
    for (const key of REQUIRED_CORE_FIELDS) {
        if (!String(core[key] ?? "").trim()) errors[key] = "This field is required.";
    }
    if (!errors.invoiceDate && !/^\d{4}-\d{2}-\d{2}$/.test(core.invoiceDate)) errors.invoiceDate = "Enter a valid date.";
    if (!errors.totalAmount) {
        const n = Number(core.totalAmount);
        if (!Number.isFinite(n)) errors.totalAmount = "Enter a number, like 1234.50.";
        else if (n < 0) errors.totalAmount = "The total cannot be negative.";
    }
    if (core.currency && !/^[A-Za-z]{3}$/.test(core.currency.trim())) errors.currency = "Use a 3-letter code, like USD.";
    for (const row of extras) {
        if (row.removed) continue;
        if (!String(row.value).trim()) errors[`extra:${row.rowId}`] = "Enter a value, or remove this field.";
        else if (row.valueType === "number" && !Number.isFinite(Number(row.value))) errors[`extra:${row.rowId}`] = "Enter a number.";
    }
    return errors;
}

/** Builds the body for PUT /jobs/:id/review: only changed extra fields are sent, so untouched ones are not marked "edited". */
export function buildReviewBody({ core, extras }) {
    const fields = {
        invoiceNumber: core.invoiceNumber.trim(),
        invoiceDate: core.invoiceDate,
        totalAmount: Number(core.totalAmount),
    };
    if (core.vendorName.trim()) fields.vendorName = core.vendorName.trim();
    if (core.currency.trim()) fields.currency = core.currency.trim().toUpperCase();

    const set = extras.filter((r) => !r.removed && (r.isNew || String(r.value) !== String(r.original))).map((r) => ({ key: r.key, label: r.label, value: String(r.value).trim() }));
    const remove = extras.filter((r) => r.removed && !r.isNew).map((r) => r.key);

    const body = { fields };
    if (set.length || remove.length) body.extraFields = { set, remove };
    return body;
}

/** Any validation message from the result (strings or { field, message }) as plain text lines. */
export function validationLines(result) {
    return (result?.validationErrors ?? [])
        .map((e) => (typeof e === "string" ? e : e?.message ? (e.field ? `${e.field}: ${e.message}` : e.message) : null))
        .filter(Boolean);
}

export const showValue = (value) => (value === null || value === undefined || value === "" ? EMPTY_VALUE : String(value));

const TYPE_MAP = { text: "text", number: "number", date: "date", currency: "currency", boolean: "boolean", string: "text", integer: "number", decimal: "number" };
export const valueTypeFor = (dataType) => TYPE_MAP[String(dataType ?? "").toLowerCase()] ?? "text";

/* ---------------- line items ---------------- */
const NUMBER_CELLS = ["quantity", "unitPrice", "amount"];

export const initialItems = (result) =>
    (result?.lineItems ?? []).map((item, i) => ({
        rowId: `l${i}`,
        row: i,
        description: item.description ?? "",
        ...Object.fromEntries(NUMBER_CELLS.map((key) => [key, String(item[key] ?? "")])),
    }));

/** Accepts "1,250.50"; blank means no value. NaN marks something that is not a number. */
const toNumber = (text) => {
    const plain = String(text).replace(/,/g, "").trim();
    return plain === "" ? null : Number(plain);
};

export const itemsValid = (items) => items.every((item) => NUMBER_CELLS.every((key) => !Number.isNaN(toNumber(item[key]))));

/** The rows to send, without completely empty ones */
export const buildLineItems = (items) =>
    items
        .map(({ row, description, ...cells }) => ({
            ...(row === undefined ? {} : { row }),
            description: description.trim(),
            ...Object.fromEntries(NUMBER_CELLS.map((key) => [key, toNumber(cells[key])])),
        }))
        .filter((item) => item.description || NUMBER_CELLS.some((key) => item[key] !== null));

export const itemsChanged = (items, result) => JSON.stringify(buildLineItems(items)) !== JSON.stringify(buildLineItems(initialItems(result)));
