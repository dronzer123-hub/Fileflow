import { LABELS, CURRENCY_CODES, CURRENCY_SYMBOLS } from "./labelDictionary.js";
import { findTableHeader, parseTableRows, sumTable, rowsAddUp } from "./tableParser.js";
import { guessTotal, guessCurrency, guessInvoiceNumber, guessDate } from "./fallbacks.js";

const MAX_LABEL_WORDS = 6;
const MAX_EXTRAS = 30; // the ExtractionResult model allows 50; stay well under it
const MAX_VALUE_CHARS = 300;
const COLUMN_GAP = /\s{2,}|\t|\|/;

// ---------------------------------------------------------------- label normalization
// The ONE normalizing function. Everything compared with the dictionary or the registry
// goes through it: lowercase, letters only, "#" and "No." both become "no".
const WORD_REGEX = /\p{L}+|[#№]/gu;
const toWord = (token) => (token === "#" || token === "№" ? "no" : token.toLowerCase());

export const normalizeLabel = (text) =>
    [...String(text ?? "").matchAll(WORD_REGEX)].map((m) => toWord(m[0])).join(" ");

const tokenize = (line) =>
    [...line.matchAll(WORD_REGEX)].map((m) => ({
        word: toWord(m[0]),
        start: m.index,
        end: m.index + m[0].length,
    }));

// ---------------------------------------------------------------- value patterns
const MONTHS =
    "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

const DATE_PATTERN = [
    "\\b\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}\\b", // 2024-03-12
    "\\b\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}\\b", // 12/03/2024, 12-03-24
    `\\b\\d{1,2}(?:st|nd|rd|th)?[\\s-]+(?:${MONTHS})\\.?,?[\\s-]+\\d{2,4}\\b`, // 12 March 2024, 05-Jan-2024
    `\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:[.,]\\s*|\\s+)\\d{4}\\b`, // March 12, 2024
].join("|");
const DATE_REGEX = new RegExp(DATE_PATTERN, "i");
const DATE_WHOLE = new RegExp(`^(?:${DATE_PATTERN})$`, "i");

const CURRENCY_PREFIX = `(?:\\u20B9|rs\\.?|us\\$|\\$|\\u20AC|\\u00A3|${CURRENCY_CODES.join("|")})`;
const AMOUNT_PATTERN = `(?:${CURRENCY_PREFIX}\\s*)?(?:\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d[\\d,]*(?:\\.\\d+)?)(?:\\s*(?:${CURRENCY_CODES.join("|")}))?`;
const AMOUNT_REGEX = new RegExp(AMOUNT_PATTERN, "i");
const AMOUNT_WHOLE = new RegExp(`^${AMOUNT_PATTERN}$`, "i");

const ID_TOKEN_REGEX = /[A-Za-z0-9#][A-Za-z0-9\-/_.]*[A-Za-z0-9]|[A-Za-z0-9]/;

// Rough number for COMPARING candidates only; the normalizer does the real parsing
const amountToNumber = (raw) => {
    const digits = String(raw).replace(/[^\d.,]/g, "");
    if (!digits) return NaN;
    const lastDot = digits.lastIndexOf(".");
    const lastComma = digits.lastIndexOf(",");
    let normalized;
    if (lastDot > -1 && lastComma > -1) {
        normalized = lastDot > lastComma
            ? digits.replace(/,/g, "")
            : digits.replace(/\./g, "").replace(",", ".");
    } else if (lastComma > -1) {
        normalized = /,\d{1,2}$/.test(digits) ? digits.replace(",", ".") : digits.replace(/,/g, "");
    } else {
        normalized = (digits.match(/\./g) ?? []).length > 1 ? digits.replace(/\./g, "") : digits;
    }
    return Number(normalized);
};

// Each validator returns the cleaned raw value, or null when the text does not look right.
// This is what stops a sentence like "date of delivery is soon" becoming an invoice date.
const VALIDATORS = {
    invoiceNumber: (value) => {
        const match = value.match(ID_TOKEN_REGEX);
        if (!match) return null;
        const token = match[0].replace(/^#/, "");
        if (!/\d/.test(token) || token.length > 40 || DATE_WHOLE.test(token)) return null;
        return token;
    },
    invoiceDate: (value) => value.match(DATE_REGEX)?.[0] ?? null,
    totalAmount: (value) => {
        // "4 250.00 SEK": a space as the thousands separator
        const spaced = value.match(/^(?:[^\d\s]{1,4}\s*)?(\d{1,3}(?:[ \u00A0]\d{3})+(?:[.,]\d{1,2})?)(?!\d)/);
        if (spaced) return value.slice(0, spaced[0].length).replace(/[ \u00A0](?=\d{3})/g, "").trim();
        const match = value.match(AMOUNT_REGEX);
        if (!match) return null;
        const raw = match[0].trim();
        const digitCount = (raw.match(/\d/g) ?? []).length;
        if (digitCount === 0 || digitCount > 15) return null;
        if (value[match.index + match[0].length] === "%") return null; // a percentage, not money
        return raw;
    },
    currency: (value) => {
        const code = value.match(new RegExp(`\\b(${CURRENCY_CODES.join("|")})\\b`, "i"));
        if (code) return code[1].toUpperCase();
        const lower = value.toLowerCase();
        return Object.keys(CURRENCY_SYMBOLS).find((symbol) => lower.includes(symbol)) ?? null;
    },
    vendorName: (value) => {
        const text = value.split(COLUMN_GAP)[0].replace(/[\s,;:.\-–]+$/, "").trim();
        if (text.length < 2 || text.length > 100) return null;
        if ((text.match(/\p{L}/gu) ?? []).length < 2) return null;
        if (DATE_WHOLE.test(text) || AMOUNT_WHOLE.test(text)) return null;
        if (/@|\bwww\.|\.(?:com|net|org|io|co|in|biz|info)\b/i.test(text)) return null; // an e-mail or web address
        return text;
    },
};

// ---------------------------------------------------------------- label index
const buildLabelIndex = (registry) => {
    const index = new Map();

    for (const [field, groups] of Object.entries(LABELS)) {
        for (const strength of ["strong", "weak"]) {
            groups[strength].forEach((label, priority) => {
                const key = normalizeLabel(label);
                if (key && !index.has(key)) index.set(key, { type: "core", field, strength, priority });
            });
        }
    }
    // Registry (extra fields). Core labels always win a collision.
    for (const definition of registry ?? []) {
        for (const synonym of [...(definition.synonyms ?? []), definition.displayLabel]) {
            const key = normalizeLabel(synonym);
            if (key && !index.has(key)) index.set(key, { type: "extra", key: definition.key, definition });
        }
    }
    return index;
};

// ---------------------------------------------------------------- finding labels in a line
// A label counts only at the start of a line, after a column gap, or in "Label:" form.
// This keeps "Please pay the total within 30 days" from being read as a total.
const isLabelBoundary = (line, start, end) => {
    const before = line.slice(0, start);
    if (/^[^\p{L}\p{N}]{0,3}$/u.test(before)) return true;
    if (/(?:\s{2,}|\t|\|)$/.test(before)) return true;
    if (/^\s*:/.test(line.slice(end))) {
        // OCR often puts stray marks before a label ("“eee Seller:"): a mark followed by a short junk word is not text
        if (/^[^\p{L}\p{N}\s]{1,3}\s*\p{L}{0,4}\s+$/u.test(before)) return true;
        return !/\p{L}\s+$/u.test(before); // "Sub Total:" must not become "Total:"
    }
    return false;
};

const findHits = (line, index, maxWords) => {
    const tokens = tokenize(line);
    const hits = [];
    let i = 0;
    while (i < tokens.length) {
        let found = null;
        for (let length = Math.min(maxWords, tokens.length - i); length >= 1; length--) {
            const key = tokens.slice(i, i + length).map((t) => t.word).join(" ");
            const entry = index.get(key);
            if (entry) {
                found = { entry, length, start: tokens[i].start, end: tokens[i + length - 1].end };
                break;
            }
        }
        if (found && isLabelBoundary(line, found.start, found.end)) {
            const rest = line.slice(found.end);
            const separators = rest.match(/^(?:\s|:|\||=|\.(?!\d)|[-–—](?=\s))*/)[0].length;
            hits.push({
                ...found,
                printedLabel: line.slice(found.start, found.end).trim(),
                valueStart: found.end + separators,
            });
            i += found.length;
        } else {
            i += 1;
        }
    }
    return hits;
};

// OCR reads the ":" before an amount as "1" ("Sub Total : 1421" -> "1 1421"). A lone 1 before four or
// more digits is not how thousands are grouped, so it is dropped.
const STRAY_COLON = /^[1|!;]\s+(?=[$\u20AC\u00A3\u20B9]?\d{4,}(?:\.\d{1,2})?$)/;
const cleanValue = (text) =>
    (text ?? "").split(COLUMN_GAP)[0].trim().replace(STRAY_COLON, "").replace(/[\s,;:|]+$/, "").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- confidence
const baseConfidence = (strength, source) =>
    strength === "strong" ? (source === "same-line" ? 0.9 : 0.8) : source === "same-line" ? 0.6 : 0.5;

const round = (n) => Math.round(Math.max(0, Math.min(1, n)) * 100) / 100;

// ---------------------------------------------------------------- choosing between candidates
const pickBest = (field, candidates) => {
    if (candidates.length === 0) return null;

    const rank = (c) => (c.strength === "strong" ? 0 : 1);
    const sorted = [...candidates].sort((a, b) => {
        const byLabel = rank(a) - rank(b) || a.priority - b.priority;
        if (byLabel) return byLabel;
        if (field === "totalAmount") {
            // Same label several times (for example "Total" on each page): the largest amount, then the latest
            return amountToNumber(b.raw) - amountToNumber(a.raw) || b.line - a.line;
        }
        return a.line - b.line;
    });

    const best = sorted[0];
    // Same label with a different value elsewhere means the document is ambiguous
    const conflicting = sorted.some(
        (c) => c !== best && c.labelKey === best.labelKey && c.raw.toLowerCase() !== best.raw.toLowerCase()
    );

    return {
        raw: best.raw,
        confidence: round(baseConfidence(best.strength, best.source) - (conflicting ? 0.1 : 0)),
        line: best.line,
        label: best.label,
        source: best.source,
    };
};

// ---------------------------------------------------------------- vendor fallback
const TITLE_LINES = new Set([
    "invoice", "tax invoice", "gst invoice", "proforma invoice", "bill", "receipt", "cash memo",
    "credit note", "original", "duplicate", "original for recipient", "duplicate for transporter",
]);

const ADDRESS_LINE = /^(?:unit|suite|ste|apt|apartment|floor|flat|plot|room|po box|p\.o\.|block)\b|\b\d{1,6}\s+[\p{L}.'-]+(?:\s+[\p{L}.'-]+)?\s+(?:street|st|road|rd|avenue|ave|lane|ln|blvd|boulevard|drive|dr|way|court|ct|nagar|marg)\b\.?|\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b|\(\d{3}\)\s*\d{3}|\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b|\b\d{5,6}\b|^[\p{L} .'-]{2,30},?\s+[A-Z]{2}\s+\d{5}/iu;
const COMPANY_WORD = /\b(?:inc|incorporated|ltd|limited|llc|llp|corp|corporation|co|company|gmbh|pvt|pty|plc|ag|sa|bv|traders|enterprises?|industries|solutions|services|interiors|group|associates|technologies|systems|stores?|mart|foundation|trust|hostel|library|consulting)\b\.?/i;
const SECTION_HEAD = /^[^\p{L}]{0,4}(?:invoice\s+to|bill(?:ed)?\s*to|ship(?:ped)?\s*to|sold\s+to|customer|client|buyer|deliver(?:y)?\s+to)\b/iu;

// A letterhead printed on one line: "Northwind Tools Ltd. 12 Harbour Road ..." -> the name before the street number
const NAME_THEN_STREET = /^(.{2,60}?\b(?:inc|ltd|limited|llc|llp|corp|gmbh|plc)\b\.?)\s*,?\s+\d{1,6}\s+\p{L}/iu;

// The same without "Ltd" or "Inc": a name in capitals, then a numbered street ("BLUE STREAK ELECTRONICS 30 Moyal Court")
const CAPS_NAME_THEN_STREET = /^(\p{Lu}[\p{Lu}&.' -]{4,50}?)\s*,?\s+\d{1,6}\s+(?:[\p{L}.'-]+\s+){0,3}(?:[Cc]ourt|[Rr]oad|[Ss]treet|[Aa]venue|[Dd]rive|[Bb]oulevard|[Bb]lvd|[Ll]ane|[Cc]rescent|[Pp]arkway)\b/u;
const letterheadName = (line) =>
    line.split(COLUMN_GAP).map((cell) => (cell.trim().match(NAME_THEN_STREET) ?? cell.trim().match(CAPS_NAME_THEN_STREET))?.[1]).find(Boolean);

const guessVendorFromTopLines = (allLines, hitsByLine, tableStart) => {
    // The vendor is never inside the items table, nor in the few lines of a "Bill To" block
    // Also stop at anything that reads like a column header, even if the table parser could not use it
    const headerAt = allLines.findIndex((l) => /\b(?:descri\w*|particulars)\b/i.test(l) && /\b(?:qty|quantity|price|rate|amount|total)\b/i.test(l));
    const end = Math.min(tableStart ?? allLines.length, headerAt === -1 ? allLines.length : headerAt);
    const lines = allLines.slice(0, end);
    const firstSection = lines.findIndex((line) => SECTION_HEAD.test(line));
    lines.forEach((line, i) => {
        if (!SECTION_HEAD.test(line)) return;
        let start = i + 1;
        while (start <= i + 2 && lines[start] === "") start++; // a gap under the heading does not end the block
        lines[i] = "";
        for (let j = start; j < start + 4 && lines[j]; j++) lines[j] = "";
    });
    // The part of a line before its first label: "Rocket Freight Inc      Invoice # 90417" -> "Rocket Freight Inc"
    const headOf = (text, i) => {
        const first = hitsByLine[i][0];
        if (!first) return text;
        return first.start > 2 ? text.slice(0, first.start).split(COLUMN_GAP)[0].trim() : "";
    };
    // Junk after the company word, from a heading printed beside it ("... LLC ICE") is dropped
    const tidy = (value) => {
        // A document title printed beside the company name ("Acme LLC   TAX INVOICE") is not part of it
        const text = value.split(COLUMN_GAP)[0].replace(/\s+(?:tax\s+invoice|invoice|receipt)$/i, "").replace(/^(?:tax|proforma)$/i, ""); // a bare title is not a name
        const m = [...text.matchAll(new RegExp(COMPANY_WORD.source, "gi"))].pop();
        if (!m) return text;
        const cut = m.index + m[0].length;
        return text.slice(cut).trim().length <= 4 ? text.slice(0, cut) : text;
    };
    const eligible = (text, i) =>
        text && text.length >= 3 && text.length <= 80 &&
        text.split(/\s+/).length <= 8 && !/[.!?]$/.test(text) && !/@|https?:|www\./i.test(text) &&
        !TITLE_LINES.has(normalizeLabel(text)) && (text.match(/\p{L}/gu) ?? []).length >= 3 &&
        !DATE_REGEX.test(text) && !AMOUNT_WHOLE.test(text) && !ADDRESS_LINE.test(text) && !SECTION_HEAD.test(text) &&
        !/\d{5,}/.test(text);

    // A company name followed by its street address, at the top of the page or in the footer.
    // The "Bill To" block is skipped, so the customer's own address is not taken.
    let billTo = 0;
    for (let i = 0; i < allLines.length; i++) {
        if (SECTION_HEAD.test(allLines[i])) billTo = 5;
        const name = billTo > 0 ? null : letterheadName(allLines[i]);
        if (billTo > 0 && allLines[i]) billTo--;
        if (name) {
            // A second company with its address just below the seller's, with no heading, is who is billed
            const below = allLines.slice(i + 1, i + 8);
            const customer = below.some((l) => SECTION_HEAD.test(l)) ? undefined : below.map(letterheadName).find((n) => n && n !== name);
            return { raw: name, confidence: 0.6, line: i + 1, label: null, source: "letterhead-guess", customer };
        }
    }

    // 1. the first top line that looks like a company name (Inc, Ltd, GmbH ...), skipping "Invoice to" blocks
    let seenTop = 0;
    for (let i = 0; i < lines.length && seenTop < 25; i++) {
        if (!lines[i]) continue;
        seenTop++;
        const head = tidy(headOf(lines[i], i));
        if (eligible(head, i) && COMPANY_WORD.test(head)) {
            return { raw: head.replace(/[\s,;:.\-]+$/, ""), confidence: 0.5, line: i + 1, label: null, source: "company-line-guess" };
        }
    }

    // A plain first line is only a safe guess above the "Bill To" block: below it come addresses and items
    let seen = 0;
    // A page that opens with "Bill To" has no unlabelled seller name below it: what follows is the item table
    const last = firstSection === -1 ? lines.length : firstSection;
    for (let i = 0; i < last && seen < 12; i++) {
        const text = lines[i];
        if (!text) continue;
        seen++;
        const head = tidy(headOf(text, i));
        if (!eligible(head, i)) continue;
        const contact = lines.slice(i + 1, i + 5).some((l) => /@|\(\d{3}\)\s*\d{3}/.test(l));
        return { raw: head, confidence: contact ? 0.65 : 0.35, line: i + 1, label: null, source: "first-line-guess" };
    }
    return null;
};

// Under a "No." or "#" column the first short cell is the row number, which OCR often reads as
// junk ("1." -> "ik"). It is blanked, keeping every other character in its column.
const withoutRowNumbers = (lines, header) => {
    if (!/^\W*(?:no\b|#|s\.?\s?no\b)/i.test(lines[header])) return lines;
    return lines.map((line, i) => (i > header ? line.replace(/^\s*\S{1,4}(?=\s{2,})/, (m) => " ".repeat(m.length)) : line));
};

// ---------------------------------------------------------------- the parser
/**
 * Returns { parserUsed, core, extras, lineItems }
 *   core   - only the fields that were found: { raw, confidence, line, label, source }
 *   extras - [{ label, rawValue, confidence, key?, line }]   (key is set when the registry knows it)
 *   lineItems - always [] for now (table parsing is a later stretch goal)
 */
export const parseWithRules = ({ text, registry = [], tableRows: columnRows }) => {
    const lines = String(text ?? "").split(/\r?\n/).map((line) => line.trim());
    const index = buildLabelIndex(registry);
    const maxWords = Math.min(
        MAX_LABEL_WORDS,
        Math.max(...[...index.keys()].map((key) => key.split(" ").length))
    );
    const hitsByLine = lines.map((line) => (line ? findHits(line, index, maxWords) : []));

    // The header row of an items table ("Description  Price  Qty  Total") is not a "Total:" label
    const rawLines = String(text ?? "").split(/\r?\n/); // untrimmed: the table parser reads columns by position
    const tableHeader = findTableHeader(rawLines);
    if (tableHeader) hitsByLine[tableHeader.index] = [];

    const nextNonEmpty = (from) => {
        for (let i = from + 1; i <= Math.min(from + 2, lines.length - 1); i++) if (lines[i]) return i;
        return -1;
    };

    const candidates = Object.fromEntries(Object.keys(LABELS).map((field) => [field, []]));
    const knownExtras = new Map(); // registry key -> extra (first one wins)

    const record = (hit, value, source, lineIndex) => {
        const entry = hit.entry;
        if (!value) return;

        if (entry.type === "core" && entry.field === "totalAmount" && hit.full && source === "same-line") {
            const cells = hit.full.split(COLUMN_GAP).map((c) => VALIDATORS.totalAmount(c.trim())).filter(Boolean);
            if (cells.length >= 2) {
                const numbers = cells.map(amountToNumber);
                const last = numbers[numbers.length - 1];
                if (Number.isFinite(last) && numbers.every((n) => !(n > last))) value = cells[cells.length - 1];
            }
        }

        if (entry.type === "core") {
            const raw = VALIDATORS[entry.field](value);
            if (raw) {
                candidates[entry.field].push({
                    raw, strength: entry.strength, priority: entry.priority, source,
                    line: lineIndex + 1, label: hit.printedLabel, labelKey: normalizeLabel(hit.printedLabel),
                });
            }
        } else if (!knownExtras.has(entry.key)) {
            // "CGST 9%      549.00": the rate is in the first column and the money in the next one
            if (entry.definition?.dataType === "currency" && /^\(?\s*[\d.]+\s*%\s*\)?$/.test(value)) {
                value = (hit.full ?? value).replace(/\s+/g, " ").trim();
            }
            knownExtras.set(entry.key, {
                label: hit.printedLabel,
                rawValue: value.slice(0, MAX_VALUE_CHARS),
                confidence: source === "same-line" ? 0.85 : 0.7,
                key: entry.key,
                line: lineIndex + 1,
            });
        }
    };

    lines.forEach((line, li) => {
        const hits = hitsByLine[li];
        if (hits.length === 0) return;

        // Values on the same line: from the end of a label up to the start of the next label
        hits.forEach((hit, hi) => {
            const stop = hits[hi + 1]?.start ?? line.length;
            const rawValue = line.slice(hit.valueStart, Math.max(stop, hit.valueStart));
            hit.value = cleanValue(rawValue);
            hit.full = rawValue;
            // "Seller:   Client:" - the next cell is another heading, so the real value is on the next line
            if (/^[\p{L}][\p{L} ]{0,25}:\s*$/u.test(hit.value + (/:\s*$/.test(rawValue.trim()) ? ":" : ""))) hit.value = "";
        });

        // "Bill from      Bill To": two blocks side by side, so the names are the two cells of the next line
        const headings = line.split(COLUMN_GAP).map((c) => c.trim()).filter(Boolean);
        if (headings.length === 2 && /^bill(?:ed)?\s+from:?$/i.test(headings[0]) && SECTION_HEAD.test(headings[1])) {
            const next = nextNonEmpty(li);
            const cells = next === -1 ? [] : lines[next].split(COLUMN_GAP).map((c) => c.trim()).filter(Boolean);
            if (cells.length === 2) {
                hits.forEach((hit) => record(hit, cells[hit.start <= 3 ? 0 : 1], "column", li));
                return;
            }
        }

        const allEmpty = hits.every((hit) => !hit.value);

        // A header row of labels with the values on the next line, in the same order
        if (hits.length >= 2 && allEmpty) {
            const next = nextNonEmpty(li);
            if (next !== -1 && hitsByLine[next].length === 0) {
                const cells = lines[next].split(COLUMN_GAP).map((c) => c.trim()).filter(Boolean);
                if (cells.length === hits.length) hits.forEach((hit, hi) => (hit.value = cells[hi]));
                hits.forEach((hit) => record(hit, hit.value, "column", li));
            }
            return;
        }

        hits.forEach((hit, hi) => {
            if (hit.value) return record(hit, hit.value, "same-line", li);

            // Only the last label on a line can continue on the next line
            if (hi !== hits.length - 1) return;
            const next = nextNonEmpty(li);
            if (next === -1) return;
            const nextHits = hitsByLine[next];
            if (nextHits.length > 0 && nextHits[0].start <= 3) return; // the next line is another label

            // Addresses run over several lines
            // "Bill To" asks for who is billed (the name); "Billing address" asks for the whole block
            const wantsName = /^\W*(?:bill(?:ed)?\s*to|sold\s+to|invoice\s+to)\b/i.test(line.slice(hit.start));
            if (hit.entry.type === "extra" && /address/.test(hit.entry.key) && !wantsName) {
                const block = [];
                for (let i = next; i < lines.length && block.length < 4 && lines[i] && hitsByLine[i].length === 0; i++) {
                    block.push(lines[i]);
                }
                return record(hit, block.join(", "), "next-line", li);
            }
            const stop = nextHits[0]?.start ?? lines[next].length;
            record(hit, cleanValue(lines[next].slice(0, stop)), "next-line", li);
        });
    });

    // Core fields: nothing is returned for a field that was not found
    const core = {};
    for (const field of Object.keys(LABELS)) {
        const best = pickBest(field, candidates[field]);
        if (best) core[field] = best;
    }

    // Label-less fallbacks: only for fields the label parser did not find
    // Rows read column by column from the image are more reliable than rows rebuilt from the page text
    const tableRows = columnRows?.length ? columnRows : tableHeader ? parseTableRows(withoutRowNumbers(rawLines, tableHeader.index), tableHeader) : [];

    if (!core.totalAmount) {
        const guess = guessTotal(lines);
        const tableSum = sumTable(tableRows);
        // A weak guess (no "total"-like word near it) loses to the sum of a real items table
        if (guess && !(guess.confidence <= 0.4 && tableSum !== null)) {
            core.totalAmount = guess;
            if (!core.currency && guess.currency) {
                core.currency = { raw: guess.currency, confidence: Math.min(guess.confidence + 0.15, 0.8), line: guess.line, label: null, source: "amount-guess" };
            }
        }
    }
    if (!core.totalAmount) {
        // No printed total: add up the table. Low confidence, so a person checks it.
        const sum = sumTable(tableRows);
        if (sum !== null && sum > 0) {
            core.totalAmount = { raw: String(sum), confidence: rowsAddUp(tableRows) ? 0.8 : 0.4, line: (tableHeader?.index ?? 0) + 1, label: "sum of line items", source: "table-sum" };
        }
    }
    if (!core.currency) {
        const guess = guessCurrency(String(text ?? ""));
        if (guess) core.currency = guess;
    }
    if (!core.invoiceNumber) {
        const guess = guessInvoiceNumber(lines);
        if (guess) core.invoiceNumber = guess;
    }
    if (!core.invoiceDate) {
        const guess = guessDate(lines);
        if (guess) core.invoiceDate = guess;
    }

    if (!core.vendorName) {
        const guess = guessVendorFromTopLines(lines, hitsByLine, tableHeader?.index);
        if (guess) core.vendorName = guess;
    }

    // Extras: known ones first, then unknown "Label: value" pairs
    let extras = [...knownExtras.values()];
    const seenUnknown = new Set();

    // "Seller:      Client:" side by side: a label printed once under each, such as "Tax Id", belongs to that party
    const parties = lines.map((l) => l.match(/^(seller|vendor|supplier|client|buyer|customer)\s*:\s+(seller|vendor|supplier|client|buyer|customer)\s*:$/i)).find(Boolean);
    const partyExtras = [];
    const paired = new Set();
    if (parties) {
        const name = (word) => word[0].toUpperCase() + word.slice(1).toLowerCase();
        lines.forEach((line, li) => {
            const cells = line.split(COLUMN_GAP).map((c) => c.match(/^([\p{L}][\p{L} ]{1,30}):\s*(\S.{0,60})$/u));
            if (cells.length !== 2 || !cells[0] || !cells[1] || normalizeLabel(cells[0][1]) !== normalizeLabel(cells[1][1])) return;
            paired.add(normalizeLabel(cells[0][1]));
            cells.forEach((cell, side) => {
                const entry = index.get(normalizeLabel(cell[1]));
                // only the first party can take the registry key: a key may appear once
                const key = side === 0 && entry?.type === "extra" ? entry.key : undefined;
                partyExtras.push({ label: `${name(parties[side + 1])} ${cell[1]}`, rawValue: cell[2], confidence: 0.85, key, line: li + 1 });
            });
        });
        extras = [...partyExtras, ...extras.filter((e) => !paired.has(normalizeLabel(e.label)))];
    }

    lines.forEach((line, li) => {
        if (!line || extras.length >= MAX_EXTRAS) return;
        for (const segment of line.split(COLUMN_GAP)) {
            const colon = segment.indexOf(":");
            if (colon < 1) continue;

            const label = segment.slice(0, colon).trim();
            const value = segment.slice(colon + 1).trim();
            const wordCount = label.split(/\s+/).length;

            if (!/^\p{L}/u.test(label) || /\d/.test(label) || label.length > 40 || wordCount > 5) continue;
            if (/^(?:https?|ftp|mailto)$/i.test(label) || value.startsWith("//")) continue;
            if (!value || value.length > 60) continue;
            if (index.has(normalizeLabel(label)) || paired.has(normalizeLabel(label))) continue; // already handled

            const key = `${normalizeLabel(label)}=${value.toLowerCase()}`;
            if (seenUnknown.has(key)) continue;
            seenUnknown.add(key);
            extras.push({ label, rawValue: value.replace(STRAY_COLON, ""), confidence: 0.4, line: li + 1 });
            if (extras.length >= MAX_EXTRAS) break;
        }
    });

    const customer = core.vendorName?.customer;
    if (customer && !extras.some((e) => /bill(?:ed)?\s*to|sold\s+to/i.test(e.label))) {
        extras.push({ label: "Bill To", rawValue: customer, confidence: 0.5, line: core.vendorName.line + 1, key: index.get("bill to")?.key });
    }

    // Tax lines under the table ("Sales Tax 8%    $12.48", "CGST @ 9% : 450.00") have the rate in the label, so
    // the label lookup above misses them. Each becomes its own field, named as printed.
    const TAX_LINE = /^((?:(?:sales|service|total)\s+tax|tax(?:\s+amount)?|vat|gst|cgst|sgst|igst|utgst|hst|pst|qst|cess|tds)(?:\s*[@(]?\s*\d{1,2}(?:\.\d+)?\s*%\s*\)?)?)\s*:?\s*((?:[$\u20AC\u00A3\u20B9]|rs\.?|inr|usd)?\s*\d[\d,]*(?:\.\d{1,2})?)$/i;
    for (const [li, line] of lines.entries()) {
        const m = line.trim().replace(/\s+/g, " ").match(TAX_LINE);
        // a bare whole number with no currency mark or colon could be a count or a code
        if (!m || (!/[$\u20AC\u00A3\u20B9.,]|rs|inr|usd/i.test(m[2]) && !line.includes(":"))) continue;
        const label = m[1].trim();
        const name = normalizeLabel(label.replace(/[@(]?\s*\d{1,2}(?:\.\d+)?\s*%\s*\)?/, ""));
        const key = index.get(name)?.key;
        const same = extras.findIndex((e) => normalizeLabel(e.label) === normalizeLabel(label) || (key && e.key === key));
        const field = { label, rawValue: m[2].trim(), confidence: 0.85, key, line: li + 1 };
        if (same === -1) extras.push(field);
        else extras[same] = field;
    }

    // "ND 14571": a US address. Slash dates in such a document are month-first.
    const US_STATES = "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
    const hints = new RegExp(`,\\s*(?:${US_STATES})\\s+\\d{5}(?:-\\d{4})?\\b`).test(String(text ?? ""))
        ? { dateOrder: "MDY" }
        : {};

    return {
        parserUsed: "rule-based", core, extras: extras.slice(0, MAX_EXTRAS), hints,
        lineItems: tableRows.map((r) => ({ description: r.description?.replace(/\s+(?:each|pcs)\s+\d{1,2}\s?%(?=\s|$)/i, ""), quantity: r.quantity ?? undefined, unitPrice: r.unitPrice ?? undefined, amount: r.amount ?? undefined })),
    };
};