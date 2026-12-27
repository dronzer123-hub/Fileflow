import { withLocalFile } from "../services/storage.service.js";
import { recordEvent } from "../services/event.service.js";
import { PermanentJobError } from "../utils/jobErrors.js";
import { PIPELINE_VERSION } from "./version.js";
import { getFieldRegistry } from "./fieldRegistry.js";
import { extractContent } from "./extractors/index.js";
import { parseInvoice } from "./parsers/index.js";
import { normalizeInvoice } from "./normalizer/index.js";
import { validateInvoice, compareLineItems } from "./validation/validator.js";
import { computeConfidence, fieldPagesFromLines } from "./validation/confidence.js";
import { locateFields } from "./locate.js";
import { learnedVendor } from "../services/vendorMemory.service.js";
import { handleCsv } from "./csvHandler.js";

const CORE_FIELDS = ["invoiceNumber", "invoiceDate", "vendorName", "totalAmount", "currency"];
const MIN_TEXT_CHARS = 20; // less than this means nothing readable was found
const MAX_LABELS_IN_EVENT = 20;

// Runs a step and also returns how long it took
const timed = async (step) => {
    const start = Date.now();
    const value = await step();
    return [value, Date.now() - start];
};

export const handleInvoice = async ({ job, log }) => {
    const registry = await getFieldRegistry();

    // Stage 1: get text out of the file (PDF text, or OCR for scans and photos).
    // withLocalFile hands us a real file on disk: the stored file itself with local storage,
    // or a temporary download from the bucket that is deleted as soon as this step ends
    // (whether it succeeded or threw).
    // jobId names the OCR temp folder; attempt decides how an OCR timeout is treated
    // (temporary on the first attempt, permanent afterwards).
    const [extracted, extractMs] = await timed(() =>
        withLocalFile(job.storagePath, (filePath) =>
            extractContent({
                filePath,
                mimeType: job.mimeType,
                jobId: String(job._id),
                attempt: job.attempts,
                log,
            })
        )
    );

    // An Excel file that is a plain table is mapped by its column names, like a CSV
    if (extracted.table) return handleCsv({ job, log });

    const text = extracted.text ?? "";
    if (text.trim().length < MIN_TEXT_CHARS) {
        throw new PermanentJobError("No readable text was found in this file.");
    }

    await recordEvent(job._id, "text_extracted", "Text extracted from the file.", {
        pipelineVersion: PIPELINE_VERSION,
        method: extracted.method,
        characters: text.length,
        pages: extracted.pageCount,
        durationMs: extractMs,
        warnings: extracted.warnings,
    });

    if (extracted.ocr) {
        await recordEvent(job._id, "ocr_used", "OCR was used to read the file.", {
            pages: extracted.ocr.pagesProcessed,
            averageConfidence: extracted.ocr.averageConfidence,
            confidencePerPage: extracted.ocr.confidencePerPage,
            lowConfidencePages: extracted.ocr.lowConfidencePages,
            language: extracted.ocr.language,
            durationMs: extracted.ocr.durationMs,
            preprocessing: extracted.ocr.preprocessing,
            textFixes: extracted.ocr.fixCount,
        });
    }

    // Stages 2 and 3: find the fields, then convert them into one common structure.
    // parseInvoice is async (the AI-assisted parser will be), so it must be awaited.
    const [parsed, parseMs] = await timed(() => parseInvoice({ text, registry, tableRows: extracted.ocr?.tableRows ?? extracted.tableRows }));
    const normalized = normalizeInvoice({ parsed, registry });

    // A vendor the user corrected before (same tax ID, or the same wrong reading) is filled in
    const vendorAsRead = normalized.fields.vendorName ?? null;
    const learned = await learnedVendor({ ownerId: job.owner, vendorName: vendorAsRead, extraFields: normalized.extraFields, text, log });
    if (learned && learned !== vendorAsRead) {
        normalized.fields.vendorName = learned;
        normalized.fieldConfidence.vendorName = 0.85;
    }

    const foundCore = CORE_FIELDS.filter((key) => normalized.fields[key] != null);
    const unknownLabels = normalized.extraFields
        .filter((extra) => !extra.isKnown)
        .map((extra) => extra.label)
        .slice(0, MAX_LABELS_IN_EVENT);

    await recordEvent(job._id, "fields_extracted", "Fields identified and normalized.", {
        parser: parsed.parserUsed,
        coreFieldsFound: foundCore,
        coreFieldsMissing: CORE_FIELDS.filter((key) => !foundCore.includes(key)),
        extraFields: normalized.extraFields.length,
        learnedVendor: learned && learned !== vendorAsRead ? learned : undefined,
        unknownLabels, // the labels that keep appearing are the ones to add to the registry
        lineItems: normalized.lineItems.length,
        durationMs: parseMs,
    });

    // Stages 4 and 5: check the result and decide how far it can be trusted.
    // (The processor records the final completed / needs-review event.)
    const validationErrors = validateInvoice({
        fields: normalized.fields,
        lineItems: normalized.lineItems,
        extraFields: normalized.extraFields,
        registry,
        text,
    });

    // A total that the line items add up to has been confirmed twice, whatever its label was
    // (not when the total was itself added up from those items: that would confirm nothing)
    if (parsed.core.totalAmount?.source !== "table-sum" && compareLineItems(normalized.fields, normalized.lineItems, normalized.extraFields, registry, text)?.matches) {
        normalized.fieldConfidence.totalAmount = Math.max(normalized.fieldConfidence.totalAmount, 0.9);
    }

    // For scans and photos, which page each core field was read from decides how much to trust it:
    // a value read from a poorly recognised page counts for less than one from a clean page.
    const fieldPages = extracted.ocr
        ? fieldPagesFromLines({ core: parsed.core, pages: extracted.pages })
        : {};

    const { confidence, needsReview, fieldConfidence } = computeConfidence({
        fieldConfidence: normalized.fieldConfidence,
        ocr: extracted.ocr,
        fieldPages,
        validationErrors,
    });

    log.debug({ confidence, needsReview, errors: validationErrors.length }, "Invoice stages finished");

    return {
        ...normalized.fields, // invoiceNumber, invoiceDate, vendorName, totalAmount, currency
        extraFields: normalized.extraFields,
        lineItems: normalized.lineItems,
        extractionMethod: extracted.method,
        parserUsed: parsed.parserUsed,
        confidence,
        fieldConfidence, // already scaled by OCR quality
        rawText: text,
        vendorAsRead,
        locations: locateFields({ words: extracted.ocr?.boxes, core: parsed.core, extras: normalized.extraFields }),
        ocrInfo: extracted.ocr
            ? {
                  pagesProcessed: extracted.ocr.pagesProcessed,
                  averageConfidence: extracted.ocr.averageConfidence,
                  language: extracted.ocr.language,
                  durationMs: extracted.ocr.durationMs,
              }
            : undefined,
        validationErrors,
        needsReview,
    };
};