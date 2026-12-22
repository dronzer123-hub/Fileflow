/*
 * Line-item tables. Finds the header row (Description / Price / Qty / Total ...) and reads the rows
 * under it by COLUMN POSITION, which is how OCR text keeps its layout (gaps of spaces between columns).
 * Used for two things: line items, and a calculated total when the document prints none.
 */
const GAP = /\s{2,}|\t|\|/;
const MONEY = /^[^\d\s-]{0,3}\s?-?\d[\d,.\s]*\d$|^[^\d\s-]{0,3}\s?\d$/;

const ROLE_WORDS = [
    ["idx", /^(?:#|no|sr|sl|s no|sno|item no|pos|id)$/],
    ["description", /^(?:description|item|items|details|particulars|product|service|name|desc)$/],
    ["price", /^(?:price|rate|unit price|unit cost|net price|cost|unit)$/],
    ["quantity", /^(?:qty|quantity|qnty|units|hours|nos)$/],
    ["amount", /^(?:total|amount|line total|net worth|gross worth|gross|subtotal|sum|total price|extended|value)$/],
];

const roleOf = (text, position = 1) => {
    const word = text.toLowerCase().replace(/[^a-z# ]/g, " ").replace(/\s+/g, " ").trim();
    for (const [role, pattern] of ROLE_WORDS) if (pattern.test(word)) return role;
    // OCR damage such as "aQrTy" for "QTY": a short word with a q and a final y
    if (position > 0 && /^[a-z]{0,2}q.{1,3}y$/.test(word)) return "quantity";
    return null;
};

const cellsOf = (line) => {
    const cells = [];
    const re = /[^\s|]+(?: [^\s|]+)*/g; // words joined by single spaces form one cell
    for (const m of line.matchAll(re)) cells.push({ text: m[0].trim(), start: m.index, end: m.index + m[0].length });
    return cells;
};

export const toAmount = (text) => {
    const t = String(text ?? "").replace(/[^\d.,-]/g, "");
    if (!/\d/.test(t)) return null;
    const lastDot = t.lastIndexOf("."), lastComma = t.lastIndexOf(",");
    let n;
    if (lastDot > -1 && lastComma > -1) n = lastDot > lastComma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
    else if (lastComma > -1) n = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
    else n = t;
    const v = Number(n);
    return Number.isFinite(v) ? v : null;
};

/** Index of the table header line, with its column anchors, or null. */
export const findTableHeader = (lines) => {
    for (let i = 0; i < lines.length; i++) {
        const cells = cellsOf(lines[i] ?? "");
        if (cells.length < 3) continue;
        const columns = cells.map((c, k) => ({ ...c, role: roleOf(c.text, k) })).filter((c) => c.role);
        const roles = new Set(columns.map((c) => c.role));
        if (roles.size >= 3 && (roles.has("amount") || roles.has("price")) && (roles.has("description") || roles.has("quantity"))) {
            return { index: i, columns };
        }
    }
    return null;
};

const FOOTER = /^(?:sub\s*-?\s*total|total|grand|balance|amount\s+due|tax|vat|gst|shipping|discount|thank|notice|terms|notes?|payment|bank|signature|summary)\b/i;

/** Rows under the header: [{ description, quantity, unitPrice, amount, line }] */
export const parseTableRows = (lines, header) => {
    if (!header) return [];

    // Numbers are matched to columns by ORDER (price, qty, total ...): OCR rarely keeps them under their heading
    const numericRoles = header.columns.filter((c) => c.role !== "description" && c.role !== "idx").map((c) => c.role);
    const descriptionStart = header.columns.find((c) => c.role === "description")?.start ?? 0;

    const rows = [];
    let current = null;
    let blanks = 0;

    for (let i = header.index + 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line || !line.trim()) { if (++blanks > 3 && rows.length) break; continue; }
        blanks = 0;
        if (FOOTER.test(line.trim())) break;

        const cells = cellsOf(line);
        let idx = null;
        // a short whole number at the far left, before the description column, numbers the row
        if (cells.length && /^\d{1,6}$/.test(cells[0].text) && cells[0].start < descriptionStart - 3) idx = cells.shift().text;

        // "GR.50" is part of a product description, not an amount ("Rs.50" is)
        const isMoney = (c) => MONEY.test(c.text) && !/^(?!rs\.)[a-z]+\./i.test(c.text);
        const numbers = cells.filter(isMoney);
        const words = cells.filter((c) => !isMoney(c)).map((c) => c.text);

        if (idx !== null || (numbers.length && (!current || current.hasNumbers))) {
            current = { line: i + 1, description: "", raw: {}, hasNumbers: false };
            rows.push(current);
        }
        if (!current) continue;

        if (words.length) current.description = `${current.description} ${words.join(" ")}`.trim();

        if (numbers.length && !current.hasNumbers) {
            // fewer numbers than columns: the missing ones are the first columns (a price or a quantity)
            const roles = numericRoles.slice(Math.max(0, numericRoles.length - numbers.length));
            numbers.slice(-roles.length).forEach((cell, k) => { current.raw[roles[k]] = cell.text; });
            current.hasNumbers = true;
        }
    }

    return rows.map((r) => {
        const quantity = r.raw.quantity != null ? toAmount(r.raw.quantity) : null;
        const unitPrice = r.raw.price != null ? toAmount(r.raw.price) : null;
        let amount = r.raw.amount != null ? toAmount(r.raw.amount) : null;
        let derived = false;
        // an unreadable amount cell: quantity x price is the next best thing
        if (amount === null && quantity !== null && unitPrice !== null) { amount = Math.round(quantity * unitPrice * 100) / 100; derived = true; }
        return { line: r.line, description: r.description.slice(0, 300) || undefined, quantity, unitPrice, amount, derived };
    }).filter((r) => r.amount !== null);
};

/** True when every row has quantity x price = amount, so the amounts have been checked against each other. */
export const rowsAddUp = (rows) =>
    rows.length >= 2 && rows.every((r) => !r.derived && r.quantity !== null && r.unitPrice !== null &&
        Math.abs(r.quantity * r.unitPrice - r.amount) <= 0.01);

/** Sum of the row amounts, or null when the table is too thin to trust. */
export const sumTable = (rows) => {
    const withAmount = rows.filter((r) => r.amount !== null);
    if (withAmount.length < 2) return null;
    return Math.round(withAmount.reduce((a, r) => a + r.amount, 0) * 100) / 100;
};
