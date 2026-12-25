/*
 * OCR sometimes reads a sign as a digit: "$748" -> "9748", ": 1471" -> "21471".
 * The invoice's own arithmetic shows when that happened. A leading digit is dropped ONLY when
 * the result then matches the printed figures to the paisa; otherwise nothing changes.
 */
const REPAIRED_CONFIDENCE = 0.7; // low enough that a person still looks at it

const cents = (n) => Math.round(n * 100);
const dropFirstDigit = (n) => {
    const rest = String(n).slice(1);
    return /^[1-9]\d*(?:\.\d+)?$/.test(rest) ? Number(rest) : null;
};

// The printed money on a row: the last number ("9%: 549.00" -> 549)
const money = (extra) => {
    const token = String(extra?.value ?? "").match(/\d[\d,]*(?:\.\d+)?/g)?.pop();
    return token ? Number(token.replace(/,/g, "")) : null;
};

const CHARGE = /\b(?:shipping|handling|handing|freight|delivery)\b|^(?:sales tax|tax|cgst|sgst|igst|gst|vat)\b(?!.*\b(?:id|no|number|in|reg)\b)/i;
const DISCOUNT = /\bdiscount\b/i;

export const repairAmounts = ({ fields, fieldConfidence, extraFields, lineItems }) => {
    const subtotal = money(extraFields.find((e) => e.key === "subtotal" || /^sub\s*-?\s*total/i.test(e.label)));
    if (subtotal === null) return;

    // What subtotal + charges - discounts comes to
    const expected = extraFields.reduce((total, e) => {
        if (DISCOUNT.test(e.label)) return total - (money(e) ?? 0);
        return CHARGE.test(e.label) ? total + (money(e) ?? 0) : total;
    }, subtotal);

    // 1. Line items must add up to the subtotal, or to the full amount when the shipping or tax row
    //    was picked up as an item too. Fix only if exactly one row can explain the gap.
    const sum = lineItems.reduce((total, item) => total + cents(item.amount ?? 0), 0);
    const targets = [cents(subtotal), cents(expected)];
    if (!targets.includes(sum)) {
        const fixes = lineItems.flatMap((item) => {
            const amount = item.amount == null ? null : dropFirstDigit(item.amount);
            return amount !== null && targets.includes(sum - cents(item.amount) + cents(amount)) ? [{ item, amount }] : [];
        });
        if (fixes.length === 1) fixes[0].item.amount = fixes[0].amount;
    }

    // 2. The total must be subtotal + charges - discounts
    if (fields.totalAmount == null) return;
    const repaired = dropFirstDigit(fields.totalAmount);
    if (cents(fields.totalAmount) !== cents(expected) && repaired !== null && cents(repaired) === cents(expected)) {
        fields.totalAmount = repaired;
        fieldConfidence.totalAmount = Math.min(fieldConfidence.totalAmount ?? REPAIRED_CONFIDENCE, REPAIRED_CONFIDENCE);
    }
};
