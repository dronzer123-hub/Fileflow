import { ExtractionResult } from "../models/ExtractionResult.js";
import { Job } from "../models/Job.js";
import { groupDuplicates } from "./duplicate.service.js";
import { vendorSummary, withoutCopies } from "./export.service.js";
import { suggestVendors } from "./vendor.service.js";

// Payments due and spending totals, from completed invoices only. Duplicate copies are counted once; currencies are never added together.

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LISTED = 200;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export const buildInsights = ({ jobs, results, today }) => {
    const soon = addDays(today, 7);
    const payments = { overdue: [], dueSoon: [], later: [] };
    let noDueDate = 0;
    const months = new Map();

    for (const job of jobs) {
        const result = results.get(String(job._id)) ?? {};
        const { totalAmount, currency, vendorName, invoiceNumber, invoiceDate } = result;

        if (invoiceDate && typeof totalAmount === "number") {
            const month = invoiceDate.toISOString().slice(0, 7);
            const k = `${month}|${currency ?? ""}`;
            const entry = months.get(k) ?? { month, currency: currency ?? null, count: 0, cents: 0 };
            entry.count++;
            entry.cents += Math.round(totalAmount * 100);
            months.set(k, entry);
        }

        if (job.paidAt) continue;
        const due = result.extraFields?.find((e) => e.key === "due_date")?.parsedValue;
        if (typeof due !== "string") {
            noDueDate++;
            continue;
        }
        const item = { id: String(job._id), originalName: job.originalName, vendorName: vendorName ?? null, invoiceNumber: invoiceNumber ?? null, totalAmount: totalAmount ?? null, currency: currency ?? null, dueDate: due };
        payments[due < today ? "overdue" : due <= soon ? "dueSoon" : "later"].push(item);
    }

    const counts = {};
    for (const [name, list] of Object.entries(payments)) {
        counts[name] = list.length;
        list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        payments[name] = list.slice(0, MAX_LISTED);
    }

    const named = jobs.filter((job) => results.get(String(job._id))?.vendorName);
    const missingVendor = jobs
        .filter((job) => !results.get(String(job._id))?.vendorName)
        .map((job) => {
            const r = results.get(String(job._id)) ?? {};
            return { id: String(job._id), originalName: job.originalName, invoiceNumber: r.invoiceNumber ?? null, totalAmount: r.totalAmount ?? null, currency: r.currency ?? null };
        });

    return {
        missingVendor: missingVendor.slice(0, MAX_LISTED),
        missingVendorCount: missingVendor.length,
        payments,
        counts: { ...counts, noDueDate },
        byMonth: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)).map(({ cents, ...m }) => ({ ...m, total: cents / 100 })),
        byVendor: vendorSummary(named, results).rows.map(([vendor, currency, count, total]) => ({ vendor, currency: currency ?? null, count, total })),
    };
};

export const getInsights = async ({ ownerId, today }) => {
    const all = await Job.find({ owner: ownerId }).select("originalName status createdAt fileHash paidAt").lean();
    const results = await ExtractionResult.find({ job: { $in: all.map((j) => j._id) } })
        .select("job invoiceNumber invoiceDate vendorName totalAmount currency extraFields")
        .lean();
    const byJob = new Map(results.map((r) => [String(r.job), r]));
    // figures nobody has checked stay out; the page says how many are waiting
    const completed = all.filter((j) => j.status === "completed");
    const jobs = withoutCopies(completed, groupDuplicates(all, byJob));
    const awaitingReview = all.filter((j) => j.status === "needs_review").length;
    const data = buildInsights({ jobs, results: byJob, today });
    const suggestions = await suggestVendors({ ownerId, jobIds: data.missingVendor.map((item) => item.id) });
    for (const item of data.missingVendor) item.suggestion = suggestions.get(item.id) ?? null;
    return { ...data, awaitingReview };
};
