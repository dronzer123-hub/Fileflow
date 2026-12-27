import readXlsx from "read-excel-file/node";
import yauzl from "yauzl";
import { PermanentJobError } from "../../utils/jobErrors.js";
import { LABELS } from "../parsers/labelDictionary.js";
import { normalizeLabel } from "../parsers/ruleBasedParser.js";

const MAX_ROWS = Number(process.env.CSV_MAX_ROWS) || 5000;
const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;
const GAP = "    "; // the text parser treats a wide gap as a new column

// An .xlsx is a ZIP: a tiny file can unpack to gigabytes, so add up the sizes before reading it
const unpackedSize = (filePath) =>
    new Promise((resolve, reject) => {
        yauzl.open(filePath, { lazyEntries: true }, (openError, zip) => {
            if (openError) return reject(openError);
            let total = 0;
            zip.on("entry", (entry) => {
                total += entry.uncompressedSize;
                zip.readEntry();
            });
            zip.on("end", () => resolve(total));
            zip.on("error", reject);
            zip.readEntry();
        });
    });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Excel stores dates and numbers, not text. Write them so that they cannot be misread.
const show = (value) => {
    if (value === null || value === undefined) return "";
    if (value instanceof Date) return `${value.getUTCDate()} ${MONTHS[value.getUTCMonth()]} ${value.getUTCFullYear()}`;
    if (typeof value === "number") {
        const rounded = Math.round(value * 100) / 100; // drop floating point noise (12.479999999999999)
        return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
    }
    return String(value).replace(/\s+/g, " ").trim();
};

const COLUMNS = {
    description: /^(?:description|item description|item|product|product name|particulars|details|service)$/,
    quantity: /^(?:qty|quantity|units|hours)$/,
    unitPrice: /^(?:unit price|price|rate|unit cost)$/,
    amount: /^(?:amount|total|line total|total price|amount inr|total amount)$/,
};
const FOOTER = /^(?:sub ?total|total|grand total|sales tax|tax|vat|gst|cgst|sgst|igst|shipping|freight|delivery|discount|balance|amount due|notes?|terms)\b/;

const columnOf = (label) => Object.keys(COLUMNS).find((key) => COLUMNS[key].test(label));
const headerColumns = (row) => {
    const found = {};
    row.forEach((cell, i) => {
        const key = columnOf(normalizeLabel(cell));
        if (key && found[key] === undefined) found[key] = i;
    });
    return found.description !== undefined && found.amount !== undefined ? found : null;
};

const toNumber = (text) => {
    const plain = String(text ?? "").replace(/^(?:rs\.?|inr|usd)|[$\u20AC\u00A3\u20B9,\s]/gi, "");
    return /^-?\d+(?:\.\d+)?$/.test(plain) ? Number(plain) : null;
};

/** The item table of a laid-out invoice, read cell by cell */
const itemRows = (rows) => {
    const start = rows.findIndex((row) => headerColumns(row));
    if (start === -1) return [];
    const columns = headerColumns(rows[start]);
    const items = [];
    for (const row of rows.slice(start + 1)) {
        const first = row.find(Boolean);
        if (!first) {
            if (items.length) break;
            continue;
        }
        if (row.some((cell) => FOOTER.test(normalizeLabel(cell)) && !toNumber(row[columns.quantity]))) break;
        const amount = toNumber(row[columns.amount]);
        const description = row[columns.description] ?? "";
        if (amount === null) continue;
        items.push({ description, quantity: toNumber(row[columns.quantity]), unitPrice: toNumber(row[columns.unitPrice]), amount });
    }
    return items;
};

const KNOWN_HEADERS = new Set(
    ["invoiceNumber", "invoiceDate", "vendorName", "totalAmount", "currency"]
        .flatMap((field) => [...LABELS[field].strong, ...LABELS[field].weak])
        .map(normalizeLabel)
);

/** A plain table (header in the first row, data below) is handled exactly like a CSV file */
const asTable = (rows) => {
    const [head, ...body] = rows.filter((row) => row.some(Boolean));
    if (!head || !body.length) return null;
    const width = head.reduce((last, cell, i) => (cell ? i + 1 : last), 0);
    const headers = head.slice(0, width);
    const known = headers.filter((h) => KNOWN_HEADERS.has(normalizeLabel(h)) || columnOf(normalizeLabel(h)));
    const fits = headers.every(Boolean) && width >= 3 && known.length >= 2;
    const hasTotals = body.some((row) => row.some((cell) => FOOTER.test(normalizeLabel(cell))) && row.filter(Boolean).length < width);
    if (!fits || hasTotals || body.some((row) => row.slice(width).some(Boolean))) return null;

    const seen = new Map();
    const names = headers.map((name) => {
        const count = (seen.get(name) ?? 0) + 1;
        seen.set(name, count);
        return count === 1 ? name : `${name}_${count}`;
    });
    return { headers: names, rows: body.map((row) => Object.fromEntries(names.map((name, i) => [name, row[i] ?? ""]))) };
};

/** Returns { text, pages, method, pageCount, warnings, table?, tableRows? } like the other extractors */
export const extractXlsx = async (filePath) => {
    let sheets;
    try {
        if ((await unpackedSize(filePath)) > MAX_UNPACKED_BYTES) {
            throw new PermanentJobError("This Excel file is too large to read.");
        }
        sheets = await readXlsx(filePath);
    } catch (error) {
        if (error instanceof PermanentJobError) throw error;
        throw new PermanentJobError("This Excel file could not be read. It may be damaged or password protected.");
    }

    const filled = sheets
        .map(({ sheet, data }) => ({ name: sheet, rows: data.map((row) => row.map(show)) }))
        .filter(({ rows }) => rows.some((row) => row.some(Boolean)));
    if (!filled.length) throw new PermanentJobError("This Excel file is empty.");

    // The invoice is the first sheet with an item table; otherwise the first sheet with anything on it
    const chosen = filled.find(({ rows }) => rows.some(headerColumns)) ?? filled[0];
    const warnings = [];
    if (filled.length > 1) warnings.push(`Only the sheet "${chosen.name}" was read (the file has ${filled.length} sheets with data).`);
    if (chosen.rows.length > MAX_ROWS) warnings.push(`The file is large: only the first ${MAX_ROWS} rows were read.`);
    const rows = chosen.rows.slice(0, MAX_ROWS);

    const text = rows.map((row) => row.filter(Boolean).join(GAP)).join("\n");
    const table = asTable(rows);
    return { text, pages: [text], method: "text", pageCount: 1, warnings, ...(table ? { table } : { tableRows: itemRows(rows) }) };
};
