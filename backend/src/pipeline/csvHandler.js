import { withLocalFile } from "../services/storage.service.js";
import { recordEvent } from "../services/event.service.js";
import { getFieldRegistry } from "./fieldRegistry.js";
import { extractContent } from "./extractors/index.js";
import { LABELS } from "./parsers/labelDictionary.js";
import { normalizeLabel } from "./parsers/ruleBasedParser.js";
import { normalizeInvoice, detectCurrency } from "./normalizer/index.js";
import { validateInvoice } from "./validation/validator.js";
import { computeConfidence } from "./validation/confidence.js";

/*
 * csv_import: a CSV that describes ONE invoice. Two shapes are understood:
 *   1. one row, headers like "Invoice No, Date, Vendor, Total, Currency"
 *   2. several rows (line items): "Description, Qty, Unit Price, Amount" plus, optionally, the invoice-level
 *      columns repeated on every row. The total is the invoice-level "Total" column when every row has the
 *      same value, otherwise the sum of the line amounts.
 * A CSV that contains SEVERAL different invoice numbers is sent to review with a clear message.
 */

const CORE = ["invoiceNumber", "invoiceDate", "vendorName", "totalAmount", "currency"];

// header (normalized) -> { field, strength }
const HEADER_INDEX = new Map();
for (const field of CORE) {
    for (const strength of ["strong", "weak"]) {
        for (const label of LABELS[field][strength]) {
            const key = normalizeLabel(label);
            if (key && !HEADER_INDEX.has(key)) HEADER_INDEX.set(key, { field, strength });
        }
    }
}
// Headers that are common in tables but too generic for the text parser
for (const [header, field] of [
    ["invoice", "invoiceNumber"], ["number", "invoiceNumber"], ["no", "invoiceNumber"],
    ["customer", null], ["name", "vendorName"], ["amount", "totalAmount"],
]) {
    if (field && !HEADER_INDEX.has(header)) HEADER_INDEX.set(header, { field, strength: "weak" });
}

const MAX_MESSAGES = 10;
const cell = (value) => String(value ?? "").trim();

const findColumns = (headers) => {
    const columns = {}; // field -> { header, strength }
    for (const header of headers) {
        const hit = HEADER_INDEX.get(normalizeLabel(header));
        if (!hit) continue;
        const current = columns[hit.field];
        if (!current || (hit.strength === "strong" && current.strength === "weak")) columns[hit.field] = { header, strength: hit.strength };
    }
    return columns;
};

const values = (rows, header) => rows.map((row) => cell(row[header])).filter(Boolean);
const distinct = (list) => [...new Set(list.map((v) => v.toLowerCase()))];

export const buildParsedFromCsv = ({ headers, rows }) => {
    const columns = findColumns(headers);
    const problems = [];
    const core = {};
    const consumed = new Set(); // headers that are invoice-level, not line-item columns

    const setCore = (field, raw, confidence, header) => {
        core[field] = { raw, confidence, line: 1, label: header, source: "csv-column" };
    };

    // Invoice-level text columns: the value must be the same on every row
    for (const field of ["invoiceNumber", "invoiceDate", "vendorName", "currency"]) {
        const column = columns[field];
        if (!column) continue;
        const list = values(rows, column.header);
        if (list.length === 0) continue;

        if (field === "invoiceNumber" && distinct(list).length > 1) {
            problems.push(`This CSV contains ${distinct(list).length} different invoice numbers (${list.slice(0, 3).join(", ")}...). Upload one invoice per file.`);
        }
        if (field === "vendorName" && rows.length > 1 && distinct(list).length > 1) continue; // varying names: not an invoice-level value
        consumed.add(column.header);
        setCore(field, list[0], column.strength === "strong" ? 0.9 : 0.7, column.header);
    }

    // Total: a column whose value is the same everywhere is the invoice total; otherwise it is a line amount
    const totalColumn = columns.totalAmount;
    if (totalColumn) {
        const list = values(rows, totalColumn.header);
        if (list.length > 0 && (rows.length === 1 || distinct(list).length === 1)) {
            consumed.add(totalColumn.header);
            setCore("totalAmount", list[list.length - 1], totalColumn.strength === "strong" ? 0.9 : 0.7, totalColumn.header);
        }
    }

    // Currency from a symbol or code inside the amount cells ("₹ 5,900", "USD 120")
    if (!core.currency) {
        const hint = rows.flatMap((row) => headers.map((h) => cell(row[h]))).map(detectCurrency).find(Boolean);
        if (hint) setCore("currency", hint, 0.6, null);
    }

    const itemHeaders = headers.filter((h) => !consumed.has(h));
    const lineItems = rows.length === 1 && consumed.size > 0 && itemHeaders.length === 0 ? [] : rows.map((row) => Object.fromEntries(itemHeaders.map((h) => [h, row[h]])));

    // One row of pure invoice data: the leftover columns are extra fields, not a line item
    const extras = [];
    let items = lineItems;
    if (rows.length === 1) {
        const hasItemShape = itemHeaders.some((h) => /^(description|item|qty|quantity|unit price|rate|price)$/i.test(normalizeLabel(h)));
        if (!hasItemShape) {
            items = [];
            for (const h of itemHeaders) if (cell(rows[0][h])) extras.push({ label: h, rawValue: cell(rows[0][h]).slice(0, 500), confidence: 0.6, line: 1 });
        }
    }

    return { parsed: { parserUsed: "csv-columns", core, extras, lineItems: items }, problems, columns };
};

export const handleCsv = async ({ job, log }) => {
    const registry = await getFieldRegistry();

    const extracted = await withLocalFile(job.storagePath, (filePath) =>
        extractContent({ filePath, mimeType: job.mimeType, jobId: String(job._id), attempt: job.attempts, log })
    );
    const { headers, rows } = extracted.table;

    await recordEvent(job._id, "text_extracted", "Spreadsheet read.", {
        method: "csv", rows: rows.length, columns: headers.length, warnings: extracted.warnings,
    });

    const { parsed, problems, columns } = buildParsedFromCsv({ headers, rows });
    const normalized = normalizeInvoice({ parsed, registry });

    // No invoice-level total column: use the sum of the line amounts
    if (normalized.fields.totalAmount == null) {
        const sum = normalized.lineItems.reduce((acc, item) => acc + (typeof item.amount === "number" ? item.amount : 0), 0);
        if (sum > 0) {
            normalized.fields.totalAmount = Math.round(sum * 100) / 100;
            normalized.fieldConfidence.totalAmount = 0.6;
        }
    }

    const foundCore = CORE.filter((key) => normalized.fields[key] != null);
    await recordEvent(job._id, "fields_extracted", "Columns mapped to invoice fields.", {
        parser: parsed.parserUsed,
        coreFieldsFound: foundCore,
        coreFieldsMissing: CORE.filter((key) => !foundCore.includes(key)),
        mappedColumns: Object.fromEntries(Object.entries(columns).map(([field, c]) => [field, c.header])),
        lineItems: normalized.lineItems.length,
    });

    const validationErrors = [
        ...problems.slice(0, MAX_MESSAGES),
        ...validateInvoice({
            fields: normalized.fields,
            lineItems: normalized.lineItems,
            extraFields: normalized.extraFields,
            registry,
        }),
    ];

    const { confidence, needsReview, fieldConfidence } = computeConfidence({
        fieldConfidence: normalized.fieldConfidence,
        validationErrors,
    });

    return {
        ...normalized.fields,
        extraFields: normalized.extraFields,
        lineItems: normalized.lineItems,
        extractionMethod: "text",
        parserUsed: parsed.parserUsed,
        confidence,
        fieldConfidence,
        rawText: extracted.text,
        validationErrors,
        needsReview: needsReview || problems.length > 0,
    };
};
