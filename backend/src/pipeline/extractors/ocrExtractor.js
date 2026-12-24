import { ocrConfig } from "../../config/ocr.js";
import { logger } from "../../utils/logger.js";
import { withTempDir } from "../../utils/tempFiles.js";
import { preprocessImage } from "../ocr/imagePreprocessor.js";
import { recognizeImage } from "../ocr/ocrEngine.js";
import { postProcessOcrText } from "../ocr/ocrPostProcessor.js";
import sharp from "sharp";
import { readTable } from "../ocr/tableReader.js";
import path from "node:path";
import { renderPdfToImages } from "../ocr/pdfToImages.js";

const round3 = (n) => Math.round(n * 1000) / 1000;
const pageSeparator = (pageNumber, total) => `\n\n-- page ${pageNumber} of ${total} --\n\n`;

// Does the text already contain an invoice / receipt / bill number?
const HAS_NUMBER = /\b(?:invoice|receipt|bill|memo|voucher|inv)\b[^\n]{0,12}?[A-Z0-9-]*\d{2,}/i;

// Big headings between ruled lines ("INVOICE 953988") are sometimes skipped by the page layout analysis.
// When no invoice number was found, the top fifth of the page is read again as a single block of text.
const rescueHeader = async ({ preparedPath, dir, pageNumber, attempt, text }) => {
    try {
        const { width, height } = await sharp(preparedPath).metadata();
        if (!width || !height) return text;
        const band = path.join(dir, `band-${pageNumber}.png`);
        await sharp(preparedPath).extract({ left: 0, top: 0, width, height: Math.round(height * 0.2) }).toFile(band);
        const again = await recognizeImage({ imagePath: band, attempt, pageSegMode: 6 });
        const known = new Set(text.split("\n").map((l) => l.replace(/\s+/g, " ").trim().toLowerCase()));
        const fresh = again.text.split("\n").map((l) => l.trim()).filter((l) => l && !known.has(l.replace(/\s+/g, " ").toLowerCase()));
        const useful = fresh.filter((l) => HAS_NUMBER.test(l));
        return useful.length ? `${useful.join("\n")}\n${text}` : text;
    } catch {
        return text; // the rescue is optional
    }
};

// Small header text beside an address block is often garbled in a full-page read ("March & 2020").
// The top of the page reads far better on its own, so date and number lines are taken from that read.
const ANY_DATE = /\b(?:\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-]+[A-Za-z]{3,9}\.?,?[\s-]+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})\b/;
const DATE_LABEL = /\b(?:invoice|due|issue|bill)\s*date\b/i;

const rereadDates = async ({ preparedPath, dir, pageNumber, attempt, text }) => {
    const readable = text.split("\n").filter((l) => DATE_LABEL.test(l) && ANY_DATE.test(l)).length;
    if (readable >= 2 || !/\bdate\b/i.test(text)) return text;
    try {
        const { width, height } = await sharp(preparedPath).metadata();
        const band = path.join(dir, `dates-${pageNumber}.png`);
        await sharp(preparedPath).extract({ left: 0, top: 0, width, height: Math.round(height * 0.3) }).toFile(band);
        const again = await recognizeImage({ imagePath: band, attempt, pageSegMode: 6, rotate: false });
        const better = again.text.split("\n").map((l) => l.trim()).filter((l) => DATE_LABEL.test(l) && ANY_DATE.test(l));
        const lines = text.split("\n");
        const extra = [];
        for (const line of better) {
            // the same printed row starts with the same text in both reads
            const start = line.slice(0, 12);
            const at = lines.findIndex((l) => l.trim().startsWith(start));
            if (at === -1) extra.push(line);
            else lines[at] = line;
        }
        return [...extra, ...lines].join("\n");
    } catch {
        return text; // the second read is optional
    }
};

// Word positions as fractions of the page, to point at a value on the preview
const relativeWords = async (preparedPath, words) => {
    const { width, height } = await sharp(preparedPath).metadata();
    const r = (n) => Math.round(n * 10000) / 10000;
    return words.map((w) => ({ text: w.text, x: r(w.bbox.x0 / width), y: r(w.bbox.y0 / height), w: r((w.bbox.x1 - w.bbox.x0) / width), h: r((w.bbox.y1 - w.bbox.y0) / height) }));
};

// OCR one page image: preprocess -> recognize -> clean up the text
const readPage = async ({ imagePath, pageNumber, dir, attempt }) => {
    const prepared = await preprocessImage({ inputPath: imagePath, outputDir: dir, name: `page-${String(pageNumber).padStart(3, "0")}` });
    const recognized = await recognizeImage({ imagePath: prepared.path, attempt, includeBoxes: true });
    const tableRows = await readTable({ preparedPath: prepared.path, dir, pageNumber, attempt, words: recognized.words });
    let pageText = recognized.text;
    if (pageNumber === 1 && !HAS_NUMBER.test(pageText)) {
        pageText = await rescueHeader({ preparedPath: prepared.path, dir, pageNumber, attempt, text: pageText });
    }
    if (pageNumber === 1) {
        pageText = await rereadDates({ preparedPath: prepared.path, dir, pageNumber, attempt, text: pageText });
    }
    const cleaned = postProcessOcrText(pageText);
    const boxes = await relativeWords(prepared.path, recognized.words);

    return {
        pageNumber,
        tableRows,
        boxes,
        text: cleaned.text,
        rawText: cleaned.rawText,
        confidence: recognized.confidence, // 0..1
        wordCount: recognized.words.length,
        fixCount: cleaned.fixCount,
        steps: prepared.steps,
        durationMs: recognized.durationMs,
    };
};

/**
 * extractWithOcr({ filePath, kind, pageNumbers, jobId, attempt, log })
 *   kind         "pdf" or "image"
 *   pageNumbers  (pdf only) the 1-based pages to read; default: all of them
 *   jobId        names the temp folder
 *   attempt      the job's attempt number; a page that times out on a retry is a permanent failure
 *
 * Returns
 *   { text,                    all pages joined, with "-- page N of M --" between them
 *     pages,                   [{ pageNumber, text, rawText, confidence, wordCount, ... }]
 *     pagesProcessed, averageConfidence,   (0..1, weighted by words per page)
 *     confidencePerPage,       [{ pageNumber, confidence, words }]
 *     lowConfidencePages,      [pageNumber] below OCR_CONFIDENCE_FLOOR
 *     language, durationMs, preprocessing,  (list of steps applied)
 *     fixCount, warnings }
 * The temp folder is always removed, whatever happens.
 */
export const extractWithOcr = async ({ filePath, kind, pageNumbers, jobId, attempt = 1, log = logger }) => {
    const startedAt = Date.now();

    const pages = await withTempDir(jobId ?? "job", async (dir) => {
        if (kind === "image") {
            return [await readPage({ imagePath: filePath, pageNumber: 1, dir, attempt })];
        }

        if (kind !== "pdf") throw new Error(`extractWithOcr: unknown kind "${kind}"`);

        const { images, pageCount } = await renderPdfToImages({
            pdfPath: filePath,
            outputDir: dir,
            maxPages: ocrConfig.maxPages,
            scale: ocrConfig.renderScale,
            pageNumbers,
        });
        log.info({ rendered: images.length, pageCount }, "PDF pages rendered for OCR");

        // One page at a time: bounded memory, and a failure names the page
        const results = [];
        for (const image of images) {
            results.push(await readPage({ imagePath: image.path, pageNumber: image.pageNumber, dir, attempt }));
        }
        return results;
    });

    // ---- combine
    const totalWords = pages.reduce((sum, page) => sum + page.wordCount, 0);
    const averageConfidence = totalWords
        ? round3(pages.reduce((sum, page) => sum + page.confidence * page.wordCount, 0) / totalWords)
        : 0;

    const lowConfidencePages = pages
        .filter((page) => page.wordCount === 0 || page.confidence < ocrConfig.confidenceFloor)
        .map((page) => page.pageNumber);

    const warnings = [];
    const blank = pages.filter((page) => page.wordCount === 0).map((page) => page.pageNumber);
    if (blank.length) warnings.push(`OCR found no text on page${blank.length > 1 ? "s" : ""} ${blank.join(", ")}.`);
    const weak = lowConfidencePages.filter((number) => !blank.includes(number));
    if (weak.length) {
        warnings.push(`OCR confidence is below ${Math.round(ocrConfig.confidenceFloor * 100)}% on page${weak.length > 1 ? "s" : ""} ${weak.join(", ")}.`);
    }

    const text = pages.map((page, index) => (index === 0 ? "" : pageSeparator(page.pageNumber, pages.length)) + page.text).join("");

    return {
        text,
        pages,
        tableRows: pages.flatMap((page) => page.tableRows),
        boxes: kind === "image" ? pages[0].boxes : undefined, // the preview can only draw on images
        pagesProcessed: pages.length,
        averageConfidence,
        confidencePerPage: pages.map((page) => ({ pageNumber: page.pageNumber, confidence: page.confidence, words: page.wordCount })),
        lowConfidencePages,
        language: ocrConfig.languageString,
        durationMs: Date.now() - startedAt,
        preprocessing: [...new Set(pages.flatMap((page) => page.steps))],
        fixCount: pages.reduce((sum, page) => sum + page.fixCount, 0),
        warnings,
    };
};