import writeXlsxFile from "write-excel-file/node";
import { ExtractionResult } from "../models/ExtractionResult.js";
import { Job } from "../models/Job.js";
import { getFieldRegistry } from "../pipeline/fieldRegistry.js";
import { groupDuplicates, vendorKey } from "./duplicate.service.js";
import { buildJobFilter } from "./job.service.js";
import { ApiError } from "../utils/ApiError.js";

const MAX_ROWS = Number(process.env.EXPORT_MAX_ROWS) || 5000;
const EXPORTABLE = ["completed", "needs_review"]; // only these have extracted data
const STATUS_LABELS = { completed: "Completed", needs_review: "Needs review" };

const DAY_MS = 24 * 60 * 60 * 1000;

/** Pure: { $gte, $lt } for the days dateFrom..dateTo (both included), or null. offsetMinutes as getTimezoneOffset(). */
export const dayRange = (dateFrom, dateTo, offsetMinutes = 0) => {
    if (!dateFrom && !dateTo) return null;
    const startOf = (text) => Date.parse(`${text}T00:00:00Z`) + offsetMinutes * 60 * 1000;
    return {
        ...(dateFrom ? { $gte: new Date(startOf(dateFrom)) } : {}),
        ...(dateTo ? { $lt: new Date(startOf(dateTo) + DAY_MS) } : {}),
    };
};

/** Narrows a job filter by the export's date and amount options. */
const applyRanges = async (filter, { dateField, dateFrom, dateTo, minAmount, maxAmount, tzOffset }) => {
    const conditions = [filter];
    const onResult = {};

    // Upload time lives on the job. An invoice date is a plain day stored at UTC midnight, so no time zone applies to it.
    const uploaded = dateField === "uploadDate" ? dayRange(dateFrom, dateTo, tzOffset) : null;
    if (uploaded) conditions.push({ createdAt: uploaded });
    else {
        const dated = dayRange(dateFrom, dateTo);
        if (dated) onResult.invoiceDate = dated;
    }
    if (minAmount !== undefined || maxAmount !== undefined) {
        onResult.totalAmount = {
            ...(minAmount !== undefined ? { $gte: minAmount } : {}),
            ...(maxAmount !== undefined ? { $lte: maxAmount } : {}),
        };
    }

    if (Object.keys(onResult).length) {
        const ids = await Job.distinct("_id", { $and: conditions });
        conditions.push({ _id: { $in: await ExtractionResult.distinct("job", { job: { $in: ids }, ...onResult }) } });
    }
    return conditions.length === 1 ? filter : { $and: conditions };
};

/** Loads the caller's invoices that match the dashboard filters and export options, ready to be written out. */
export const collectExport = async ({ ownerId, status, jobType, search, searchField, sort = "newest", orderBy, skipDuplicates, tzOffset = 0, ...ranges }) => {
    if (status && !EXPORTABLE.includes(status)) throw ApiError.badRequest("Only completed and needs-review jobs have data to export.");
    const base = await buildJobFilter({ ownerId, status, jobType, search, searchField });
    if (!status) base.status = { $in: EXPORTABLE };
    const filter = await applyRanges(base, { ...ranges, tzOffset });

    const total = await Job.countDocuments(filter);
    if (total === 0) throw ApiError.notFound("There are no finished invoices to export for these choices.");
    // Refuse rather than silently leave invoices out of an accounting file
    if (total > MAX_ROWS) throw ApiError.badRequest(`That is ${total} invoices; one export holds at most ${MAX_ROWS}. Narrow the dates or filters and export in parts.`);

    const direction = sort === "oldest" ? 1 : -1;
    const [jobs, allJobs, registry] = await Promise.all([
        Job.find(filter).select("originalName status createdAt fileHash").sort({ createdAt: direction, _id: direction }).lean(),
        Job.find({ owner: ownerId }).select("originalName createdAt fileHash").lean(), // duplicates may be outside the filter
        getFieldRegistry(),
    ]);
    const results = await ExtractionResult.find({ job: { $in: allJobs.map((job) => job._id) } })
        .select("job invoiceNumber invoiceDate vendorName totalAmount currency confidence extraFields lineItems")
        .lean();

    return buildTables({
        jobs,
        results: new Map(results.map((result) => [String(result.job), result])),
        allJobs,
        registry,
        orderBy,
        skipDuplicates,
        tzOffset,
    });
};

/** Keeps the first upload of each invoice among the jobs being exported. */
export const withoutCopies = (jobs, duplicates) => {
    const kept = new Set();
    for (const id of jobs.map((job) => String(job._id)).sort()) {
        if (!(duplicates.get(id) ?? []).some((match) => kept.has(match.jobId))) kept.add(id);
    }
    return jobs.filter((job) => kept.has(String(job._id)));
};

/** Sorts in place; invoices missing the value go last. "uploaded" keeps the order of the query. */
const orderJobs = (jobs, results, orderBy) => {
    const read = {
        invoiceDate: (r) => r.invoiceDate?.getTime(),
        vendor: (r) => r.vendorName?.toLowerCase(),
        amount: (r) => r.totalAmount,
    }[orderBy];
    if (!read) return jobs;
    const valueOf = (job) => read(results.get(String(job._id)) ?? {}) ?? null;
    return jobs.sort((a, b) => {
        const x = valueOf(a);
        const y = valueOf(b);
        if (x === null || y === null) return (x === null) - (y === null);
        if (orderBy === "vendor") return x.localeCompare(y);
        return orderBy === "amount" ? y - x : x - y; // largest amount first, earliest date first
    });
};

/** Totals per vendor and currency (currencies are never added together). */
export const vendorSummary = (jobs, results) => {
    const groups = new Map();
    for (const job of jobs) {
        const { vendorName, currency, totalAmount } = results.get(String(job._id)) ?? {};
        const key = `${vendorKey(vendorName)}|${currency ?? ""}`;
        const group = groups.get(key) ?? { vendor: vendorName || "(vendor not read)", currency, count: 0, missing: 0, cents: 0 };
        group.count++;
        if (typeof totalAmount === "number") group.cents += Math.round(totalAmount * 100);
        else group.missing++;
        groups.set(key, group);
    }
    return {
        columns: [
            { header: "Vendor", width: 36 },
            { header: "Currency", width: 10 },
            { header: "Invoices", width: 10, type: "number" },
            { header: "Total amount", width: 16, type: "money" },
            { header: "Without a total", width: 16, type: "number" },
        ],
        rows: [...groups.values()]
            .sort((a, b) => a.vendor.localeCompare(b.vendor))
            .map((g) => [g.vendor, g.currency, g.count, g.cents / 100, g.missing]),
    };
};

/** Pure: turns jobs and results into two tables (arrays of { header, type } columns and value rows). */
export const buildTables = ({ jobs: found, results, allJobs, registry = [], orderBy = "uploaded", skipDuplicates = false, tzOffset = 0 }) => {
    const duplicates = groupDuplicates(allJobs, results);
    const jobs = orderJobs(skipDuplicates ? withoutCopies(found, duplicates) : [...found], results, orderBy);

    // One column per known extra field (GSTIN, due date, CGST ...) that occurs in this export
    const present = new Set(jobs.flatMap((job) => (results.get(String(job._id))?.extraFields ?? []).map((e) => e.key)));
    const extras = registry.filter((definition) => present.has(definition.key));

    const invoiceColumns = [
        { header: "File", width: 32 },
        { header: "Status", width: 14 },
        { header: "Invoice number", width: 20 },
        { header: "Invoice date", width: 14, type: "date" },
        { header: "Vendor", width: 30 },
        { header: "Total amount", width: 14, type: "money" },
        { header: "Currency", width: 10 },
        ...extras.map((d) => ({ header: d.displayLabel, width: 20, type: d.dataType === "currency" ? "money" : d.dataType === "number" ? "number" : "text" })),
        { header: "Confidence %", width: 14, type: "number" },
        { header: "Uploaded", width: 14, type: "date" },
        { header: "Possible duplicate of", width: 36 },
    ];
    const itemColumns = [
        { header: "File", width: 32 },
        { header: "Invoice number", width: 20 },
        { header: "Vendor", width: 30 },
        { header: "Description", width: 48 },
        { header: "Quantity", width: 10, type: "number" },
        { header: "Unit price", width: 14, type: "money" },
        { header: "Amount", width: 14, type: "money" },
    ];

    const invoiceRows = [];
    const itemRows = [];

    for (const job of jobs) {
        const result = results.get(String(job._id)) ?? {};
        const byKey = new Map((result.extraFields ?? []).map((e) => [e.key, e]));

        invoiceRows.push([
            job.originalName,
            STATUS_LABELS[job.status] ?? job.status,
            result.invoiceNumber,
            result.invoiceDate,
            result.vendorName,
            result.totalAmount,
            result.currency,
            ...extras.map((d) => {
                const extra = byKey.get(d.key);
                if (!extra) return null;
                const numeric = d.dataType === "currency" || d.dataType === "number";
                return numeric && typeof extra.parsedValue === "number" ? extra.parsedValue : extra.value;
            }),
            typeof result.confidence === "number" ? Math.round(result.confidence * 100) : null,
            new Date(job.createdAt.getTime() - tzOffset * 60 * 1000), // the user's calendar day
            (duplicates.get(String(job._id)) ?? []).map((d) => d.originalName).join("; "),
        ]);

        for (const item of result.lineItems ?? []) {
            itemRows.push([job.originalName, result.invoiceNumber, result.vendorName, item.description, item.quantity, item.unitPrice, item.amount]);
        }
    }

    return {
        invoices: { columns: invoiceColumns, rows: invoiceRows },
        items: { columns: itemColumns, rows: itemRows },
        vendors: vendorSummary(jobs, results),
    };
};

const isEmpty = (value) => value === null || value === undefined || value === "";

// ---------------------------------------------------------------- Excel
const xlsxCell = (value, type) => {
    if (isEmpty(value)) return null;
    if (value instanceof Date) return { value, type: Date, format: "yyyy-mm-dd" };
    // Text cells are stored as text, so "=SUM(...)" read from an invoice is never run as a formula
    if (typeof value === "number") return { value, type: Number, ...(type === "money" ? { format: "#,##0.00" } : {}) };
    return { value: String(value), type: String };
};

const toSheet = (name, { columns, rows }) => ({
    sheet: name,
    stickyRowsCount: 1,
    columns: columns.map(({ width }) => ({ width })),
    data: [
        columns.map(({ header }) => ({ value: header, type: String, fontWeight: "bold" })),
        ...rows.map((row) => row.map((value, i) => xlsxCell(value, columns[i].type))),
    ],
});

export const toXlsx = ({ invoices, items, vendors }) =>
    writeXlsxFile([toSheet("Invoices", invoices), toSheet("Line items", items), toSheet("Vendor totals", vendors)]).toBuffer();

// ---------------------------------------------------------------- CSV (one row per invoice)
const csvCell = (value) => {
    if (isEmpty(value)) return "";
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === "number") return String(value);
    let text = String(value);
    // The text came from an uploaded document: stop a spreadsheet from running it as a formula
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = ({ invoices }) => {
    const lines = [invoices.columns.map((c) => c.header), ...invoices.rows].map((row) => row.map(csvCell).join(","));
    return `\uFEFF${lines.join("\r\n")}\r\n`; // the byte-order mark makes Excel read UTF-8 (the rupee sign)
};
