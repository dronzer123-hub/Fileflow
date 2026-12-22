import { CURRENCY_CODES, CURRENCY_SYMBOLS } from "./labelDictionary.js";

/*
 * Label-less fallbacks. The label parser only finds a value that sits next to a known
 * label. Many simple invoices and receipts print the amount inside a sentence
 * ("... received INR 4000/- (Four Thousand)") or the number after an unusual label.
 * These functions run ONLY for fields the label parser did not find.
 */

const CODES = CURRENCY_CODES.join("|");
const SYMBOL_CLASS = "\\u20B9|\\$|\\u20AC|\\u00A3|\\u00A5|rs\\.?|rupees";
const MARK = `(?:${CODES}|${SYMBOL_CLASS})`;
const NUMBER = "(?:\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d+(?:\\.\\d{1,2})?)";

// marker BEFORE the number: "INR 4000/-", "Rs. 4,000", "$120.50", "US$ 99"
const BEFORE = new RegExp(`(?<![A-Za-z])(?:us)?(${MARK})\\s*(-?${NUMBER})(?![\\d])`, "gi");
// marker AFTER the number: "4,000.00 INR", "120 EUR"
const AFTER = new RegExp(`(?<![\\d.,])(${NUMBER})\\s*(${CODES})(?![A-Za-z])`, "gi");

const GOOD = /\b(total|paid|payable|due|amount|received|contribution|donation|grand|net|fees?|charge[sd]?|payment|sum)\b/i;
const BAD = /\b(sub\s*-?\s*total|tax|gst|cgst|sgst|igst|vat|discount|rate|price|qty|quantity|unit|shipping|advance|round|off|cess|per|ref|reference|transaction|phone|mobile|tel)\b/i;

const toNumber = (raw) => {
    let t = raw.replace(/\s/g, "");
    const lastDot = t.lastIndexOf(".");
    const lastComma = t.lastIndexOf(",");
    if (lastDot > -1 && lastComma > -1) t = lastDot > lastComma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
    else if (lastComma > -1) t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
    else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, "");
    return Number(t);
};

const markToCurrency = (mark) => {
    const m = mark.toLowerCase().replace(/\.$/, "");
    if (CURRENCY_CODES.includes(m.toUpperCase())) return m.toUpperCase();
    return CURRENCY_SYMBOLS[m] ?? null;
};

/** Every amount that is printed together with a currency code or symbol. */
const findMarkedAmounts = (lines) => {
    const found = [];
    lines.forEach((line, li) => {
        if (!line) return;
        for (const m of line.matchAll(BEFORE)) {
            found.push({ line: li, mark: m[1], raw: m[2], index: m.index, context: line });
        }
        for (const m of line.matchAll(AFTER)) {
            found.push({ line: li, mark: m[2], raw: m[1], index: m.index, context: line });
        }
    });
    return found;
};

/**
 * Best guess for the total when no total label was found.
 * Returns { raw, currency, confidence, line, source } or null.
 */
export const guessTotal = (lines) => {
    const amounts = findMarkedAmounts(lines)
        .map((a) => ({ ...a, value: toNumber(a.raw) }))
        .filter((a) => Number.isFinite(a.value) && a.value > 0);
    if (amounts.length === 0) return null;

    const scored = amounts.map((a) => {
        const nearby = `${lines[a.line - 1] ?? ""} ${a.context}`;
        let score = 0;
        if (GOOD.test(a.context)) score += 3;
        else if (GOOD.test(nearby)) score += 1;
        if (BAD.test(a.context)) score -= 3;
        score += a.line / Math.max(lines.length, 1); // later in the document beats earlier on ties
        return { ...a, score };
    });

    scored.sort((a, b) => b.score - a.score || b.value - a.value);
    const best = scored[0];
    const keyword = GOOD.test(best.context) && !BAD.test(best.context);
    const distinctValues = new Set(scored.map((a) => a.value)).size; // one amount in the whole document

    return {
        raw: `${best.mark} ${best.raw}`,
        currency: markToCurrency(best.mark),
        confidence: keyword || distinctValues === 1 ? 0.6 : 0.4,
        line: best.line + 1,
        label: null,
        source: "amount-guess",
    };
};

/**
 * Currency for the whole document: an explicit code wins over a symbol, and the most
 * frequent one wins. "$" alone is ambiguous so it gets lower confidence.
 */
export const guessCurrency = (text) => {
    const counts = new Map();
    const bump = (code, weight) => counts.set(code, (counts.get(code) ?? 0) + weight);

    for (const m of text.matchAll(new RegExp(`(?<![A-Za-z])(${CODES})(?![A-Za-z])`, "gi"))) bump(m[1].toUpperCase(), 3);
    for (const m of text.matchAll(/[\u20B9\u20AC\u00A3]|(?<![A-Za-z])rs\.?(?=\s*\d)/gi)) {
        const code = markToCurrency(m[0]);
        if (code) bump(code, 2);
    }
    const dollars = (text.match(/\$/g) ?? []).length;
    if (dollars) bump("USD", 1);

    // Indian GST invoices: the rupee sign is often unreadable after OCR, but the tax names are not
    if (counts.size === 0 && /\b(?:gstin|cgst|sgst|igst)\b/i.test(text)) bump("INR", 1);

    if (counts.size === 0) return null;
    const [code, weight] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return { raw: code, confidence: weight >= 3 ? 0.7 : 0.5, line: null, label: null, source: "document-scan" };
};

const ID_PATTERNS = [
    // INV-2024-001, RCPT/12/345, BILL#889, RC 5521
    /\b((?:INV|INVOICE|BILL|RCPT|RECEIPT|REC|RC|CM|PO|SO|TXN)[-/#_ ]?\d[\w\-/]{1,30})\b/i,
];

// "INVOICE 767243", "Invoice #12", "TAX INVOICE No. A-55": the word invoice followed by an identifier
const INVOICE_HEADING = /(?:^|[\s|])(?:tax\s+|proforma\s+)?invoice\s*(?:no\.?|number|num|#|:)?\s*[:#.]?\s*([A-Z0-9][A-Z0-9\-/_.]{1,30})\s*$/i;

/** An invoice number printed without a label, as a heading or as a bare INV-123 style token. */
export const guessInvoiceNumber = (lines) => {
    for (let i = 0; i < Math.min(lines.length, 40); i++) {
        const m = lines[i]?.match(INVOICE_HEADING);
        const token = m?.[1]?.replace(/[.:]+$/, "");
        if (token && /\d/.test(token) && !/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(token) && !/^(?:to|date|from)$/i.test(token)) {
            return { raw: token, confidence: 0.55, line: i + 1, label: null, source: "heading-guess" };
        }
    }
    const limit = Math.min(lines.length, 40);
    for (let i = 0; i < limit; i++) {
        const m = lines[i]?.match(ID_PATTERNS[0]);
        if (m && /\d/.test(m[1])) {
            return { raw: m[1].replace(/\s+/g, "-"), confidence: 0.45, line: i + 1, label: null, source: "pattern-guess" };
        }
    }
    return null;
};


const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const ANY_DATE = new RegExp(
    [
        "\\b\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}\\b",
        "\\b\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}\\b",
        `\\b\\d{1,2}(?:st|nd|rd|th)?[\\s-]+(?:${MONTHS})\\.?,?[\\s-]+\\d{2,4}\\b`,
        `\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`,
    ].join("|"),
    "i"
);

/** A date printed without a usable label. Lines about due dates are skipped; the first other date wins. */
export const guessDate = (lines) => {
    let dueOnly = null;
    for (let i = 0; i < Math.min(lines.length, 60); i++) {
        const m = lines[i]?.match(ANY_DATE);
        if (!m) continue;
        if (/\b(?:due|payable by|pay by|expir|valid until|terms)\b/i.test(lines[i])) { dueOnly ??= { m, i }; continue; }
        return { raw: m[0], confidence: 0.45, line: i + 1, label: null, source: "date-guess" };
    }
    return null; // never promote a due date to the invoice date
};
