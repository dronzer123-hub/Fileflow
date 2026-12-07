import { z } from "zod";

export const DATA_TYPES = ["text", "number", "date", "currency", "boolean"];

// The five core fields are real columns on the result, not registry entries
const RESERVED_KEYS = ["invoice_number", "invoice_date", "vendor_name", "total_amount", "currency"];

// Labels are matched after lower-casing and trimming, so store them that way
const cleanSynonym = (value) =>
    value
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/\s*:+\s*$/, "") // "po number:" -> "po number"
        .trim();

const key = z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{0,63}$/, "Use lowercase letters, digits and underscores, starting with a letter (max 64).")
    .refine((value) => !RESERVED_KEYS.includes(value), "This key is reserved for a core invoice field.");

const displayLabel = z.string().trim().min(1, "Label is required.").max(80, "Label is too long (max 80).");

const dataType = z.enum(DATA_TYPES);

const category = z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_ -]{0,29}$/, "Category must be a short lowercase word, for example tax, payment or shipping.");

const synonyms = z
    .array(z.string().max(80, "A synonym is too long (max 80).").transform(cleanSynonym).refine((value) => value.length > 0, "A synonym cannot be empty."))
    .max(30, "At most 30 synonyms.")
    .transform((list) => [...new Set(list)]); // drop duplicates, keep order

const yesNo = z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true");

// ---- request schemas
export const fieldKeyParamSchema = z.object({ key });

export const createFieldSchema = z
    .object({
        key,
        displayLabel,
        dataType: dataType.default("text"),
        category: category.default("other"),
        synonyms: synonyms.default([]),
    })
    .strict();

export const updateFieldSchema = z
    .object({
        displayLabel: displayLabel.optional(),
        dataType: dataType.optional(),
        category: category.optional(),
        synonyms: synonyms.optional(),
        isActive: z.boolean().optional(),
    })
    .strict() // "key" can never be changed, and unknown fields are rejected
    .refine((body) => Object.keys(body).length > 0, "Send at least one field to change.");

export const listFieldsQuerySchema = z.object({ includeInactive: yesNo });

export const unknownLabelsQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    minCount: z.coerce.number().int().min(1).max(1000).default(2),
});