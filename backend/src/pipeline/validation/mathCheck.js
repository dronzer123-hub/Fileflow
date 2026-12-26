// Checks the arithmetic an invoice prints under its table: items = subtotal, subtotal + tax and charges = total,
// and rate x subtotal = tax. A failure means a misread digit, or an invoice that is itself wrong.

const MONEY_END = /(?:[$\u20B9\u20AC\u00A3]|rs\.?|inr|usd)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)\)?$/i;
const SUBTOTAL = /^sub\s*-?\s*total\b/i;
const CHARGE = /^(sales tax|tax|vat|gst|cgst|sgst|igst|shipping|s\s?&\s?h|freight|delivery|handling|discount)\b/i;
const TAX = /tax|vat|gst/i;
const ITEMS_HEADER = /\b(?:description|particulars|item)\b.*\b(?:amount|total)\b/i;

const money = (n) => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
const close = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.005);

const amountAt = (line) => {
    // "Sub Total : 1421": after a known label, a bare whole number is the amount
    const labelled = SUBTOTAL.test(line) || CHARGE.test(line);
    const m = line.match(MONEY_END);
    // a bare whole number with no currency mark could be an ID or a count
    if (!m || (!labelled && !/[$\u20B9\u20AC\u00A3.,]|rs|inr|usd/i.test(m[0]) && !/\s{2,}-?\d+$/.test(line))) return null;
    const value = Number(m[1].replace(/,/g, ""));
    return Number.isFinite(value) ? value : null;
};

/** Pure. Returns [{ label, ok, message }], only for the checks the invoice gives enough numbers for. */
export const mathCheck = ({ text, totalAmount }) => {
    const lines = String(text ?? "").split("\n").map((l) => l.trim());
    let subtotal = null;
    const charges = [];
    for (const line of lines) {
        if (ITEMS_HEADER.test(line)) continue;
        const value = amountAt(line);
        if (value === null) continue;
        if (SUBTOTAL.test(line)) subtotal = value;
        const kind = line.match(CHARGE)?.[1];
        if (kind) {
            const rate = line.match(/(\d{1,2}(?:\.\d+)?)\s*%/);
            const signed = /discount/i.test(kind) ? -Math.abs(value) : value;
            charges.push({ name: line.slice(0, line.match(MONEY_END).index).trim() || kind, kind, value: signed, rate: rate ? Number(rate[1]) : null });
        }
    }

    const checks = [];
    const add = (label, ok, message) => checks.push({ label, ok, message });
    if (subtotal === null) return checks;

    // Tax is charged on the subtotal, sometimes after a discount or with shipping added
    const discount = charges.filter((c) => c.value < 0).reduce((a, c) => a + c.value, 0);
    const shipping = charges.filter((c) => /shipping|s\s?&\s?h|freight|delivery|handling/i.test(c.kind)).reduce((a, c) => a + c.value, 0);
    for (const c of charges.filter((c) => TAX.test(c.kind) && c.rate !== null)) {
        const bases = [subtotal, subtotal + discount, subtotal + shipping, subtotal + discount + shipping];
        const expected = (subtotal * c.rate) / 100;
        const ok = bases.some((base) => Math.abs((base * c.rate) / 100 - c.value) <= Math.max(0.05, c.value * 0.01));
        add("Tax rate", ok, ok ? `${c.name}: ${money(c.value)} matches the rate.` : `${c.name}: ${c.rate}% of ${money(subtotal)} is ${money(expected)}, but the invoice shows ${money(c.value)}.`);
    }

    if (typeof totalAmount === "number" && charges.length) {
        const sum = subtotal + charges.reduce((a, c) => a + c.value, 0);
        // tax-inclusive prices: the subtotal already is the total
        const ok = close(sum, totalAmount) || close(subtotal, totalAmount);
        add("Total", ok, ok ? `Subtotal, tax and charges add up to ${money(totalAmount)}.` : `Subtotal plus tax and charges is ${money(sum)}, but the total is ${money(totalAmount)}.`);
    }
    return checks;
};

/** Line items against the printed subtotal. */
export const itemsCheck = ({ text, lineItems }) => {
    const line = String(text ?? "").split("\n").map((l) => l.trim()).find((l) => SUBTOTAL.test(l) && amountAt(l) !== null);
    if (!line || !lineItems?.length || lineItems.some((i) => typeof i.amount !== "number")) return null;
    const subtotal = amountAt(line);
    const sum = lineItems.reduce((a, i) => a + i.amount, 0);
    const ok = close(sum, subtotal);
    return { label: "Line items", ok, message: ok ? `Line items add up to the subtotal, ${money(subtotal)}.` : `Line items add up to ${money(sum)}, but the subtotal is ${money(subtotal)}.` };
};
