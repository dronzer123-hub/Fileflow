// Usage (from the backend folder):   node scripts/diagnose.js "C:\path\to\invoice.jpg"
// Runs the SAME OCR + parser + normalizer the worker uses on one file, without the database or queue.
// Prints what was read and what was found, and saves the full text next to the file as <name>.diagnose.txt.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
    console.error('Usage: node scripts/diagnose.js "<path to a PDF, PNG or JPG>"');
    process.exit(1);
}

const { PIPELINE_VERSION } = await import("../src/pipeline/version.js");
const { extractContent } = await import("../src/pipeline/extractors/index.js");
const { parseInvoice } = await import("../src/pipeline/parsers/index.js");
const { normalizeInvoice } = await import("../src/pipeline/normalizer/index.js");
const { shutdownOcrEngine } = await import("../src/pipeline/ocr/ocrEngine.js");

const ext = path.extname(file).toLowerCase();
const mimeType = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" }[ext];
if (!mimeType) { console.error("Only PDF, PNG and JPG files are supported here."); process.exit(1); }

const quiet = { info() {}, debug() {}, warn() {}, error() {} };
const started = Date.now();
const extracted = await extractContent({ filePath: path.resolve(file), mimeType, jobId: "diagnose", attempt: 1, log: quiet });
const parsed = await parseInvoice({ text: extracted.text, registry: [] });
const normalized = normalizeInvoice({ parsed, registry: [] });

const report = [
    `pipeline version: ${PIPELINE_VERSION}`,
    `file: ${path.basename(file)}   method: ${extracted.method}   time: ${((Date.now() - started) / 1000).toFixed(1)}s`,
    `ocr confidence: ${extracted.ocr?.averageConfidence ?? "n/a"}   preprocessing: ${(extracted.ocr?.preprocessing ?? []).join(", ") || "n/a"}`,
    "",
    "FOUND:",
    JSON.stringify(normalized.fields, null, 2),
    "",
    "HOW EACH FIELD WAS FOUND:",
    JSON.stringify(Object.fromEntries(Object.entries(parsed.core).map(([k, v]) => [k, `${v.raw}  (confidence ${v.confidence}, ${v.source}, line ${v.line})`])), null, 2),
    "",
    "LINE ITEMS: " + normalized.lineItems.length,
    "",
    "RAW TEXT:",
    extracted.text,
].join("\n");

const out = `${file}.diagnose.txt`;
fs.writeFileSync(out, report);
console.log(report);
console.log(`\nSaved to ${out}`);
await shutdownOcrEngine();
process.exit(0);
