import { z } from "zod";
import { JOB_STATUSES, JOB_TYPES } from "../models/Job.js";
import { SEARCH_FIELDS } from "../services/search.service.js";

// The frontend often sends empty strings for "no filter selected".
// Treat them as "not provided" instead of as invalid values.
const optional = (schema) =>
    z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

export const listJobsQuerySchema = z.object({
    page: z.coerce.number().int().min(1, "Page must be 1 or higher.").max(100000).default(1),
    limit: z.coerce
        .number()
        .int()
        .min(1, "Limit must be at least 1.")
        .max(50, "Limit cannot be more than 50.")
        .default(10),
    status: optional(z.enum(JOB_STATUSES)),
    jobType: optional(z.enum(JOB_TYPES)),
    search: optional(z.string().trim().max(100, "Search text is too long.")),
    searchField: z.enum(SEARCH_FIELDS).default("all"),
    sort: z.enum(["newest", "oldest"]).default("newest"),
});

// A real calendar day, written YYYY-MM-DD ("2026-02-31" is rejected)
const day = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must be written as YYYY-MM-DD.")
    .refine((text) => {
        const date = new Date(`${text}T00:00:00Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
    }, "That date does not exist.");

const amount = z.coerce.number().min(0, "Amounts cannot be negative.").max(1e15);

// Same filters as the list, without paging, plus the export options
export const exportQuerySchema = listJobsQuerySchema
    .omit({ page: true, limit: true })
    .extend({
        format: z.enum(["xlsx", "csv"]).default("xlsx"),
        dateField: z.enum(["invoiceDate", "uploadDate"]).default("invoiceDate"),
        dateFrom: optional(day), // both ends are included
        dateTo: optional(day),
        minAmount: optional(amount),
        maxAmount: optional(amount),
        orderBy: z.enum(["uploaded", "invoiceDate", "vendor", "amount"]).default("uploaded"),
        skipDuplicates: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
        // the browser's Date#getTimezoneOffset(), so that "uploaded on the 5th" means the user's 5th
        tzOffset: z.coerce.number().int().min(-840).max(840).default(0),
    })
    .refine((q) => !q.dateFrom || !q.dateTo || q.dateFrom <= q.dateTo, { message: "The start date is after the end date.", path: ["dateTo"] })
    .refine((q) => q.minAmount === undefined || q.maxAmount === undefined || q.minAmount <= q.maxAmount, {
        message: "The minimum amount is larger than the maximum.",
        path: ["maxAmount"],
    });

export const jobIdParamSchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid job id."),
});
export const vendorBodySchema = z.object({ vendorName: z.string().trim().min(2, "Enter the vendor's name.").max(200, "That name is too long.") });
export const paidBodySchema = z.object({ paid: z.boolean() });
export const nextReviewQuerySchema = z.object({ after: optional(z.string().regex(/^[a-f\d]{24}$/i, "Invalid job id.")) });
// "today" comes from the browser, so that "overdue" follows the user's calendar
export const insightsQuerySchema = z.object({ today: day });
