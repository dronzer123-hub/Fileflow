import { VendorHint } from "../models/VendorHint.js";

/*
 * Remembers vendor corrections. An invoice is recognised by the seller's tax ID, or by the same wrong reading
 * of the vendor name. A tax ID that turns out to belong to several vendors (the buyer's own) is ignored.
 */

const TAX_KEY = /^(?:tax_id|seller_tax_id|pan|gstin\w*|gst_no|gst_number|vat_no|vat_number)$/;
const BUYER = /\b(?:client|buyer|customer|bill\s*to|ship\s*to|recipient)\b/i;
const GENERIC = /^(?:bill(?:ed)? to|invoice(?: to)?|tax invoice|ship to|sold to|client|buyer|customer|seller|vendor|from|date)$/i;
const tidy = (value) => String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/** The keys that identify this invoice's vendor, most reliable first. */
export const vendorKeys = ({ vendorName, extraFields = [], text = "" }) => {
    // text after "Bill To" on the page belongs to the buyer
    const beforeBuyer = tidy(String(text).split(/\b(?:bill(?:ed)?\s+to|ship\s+to|sold\s+to)\b/i)[0]);
    const hasBuyerBlock = beforeBuyer.length < tidy(text).length;
    const keys = [];
    for (const extra of extraFields) {
        const seller = /\bseller\b/i.test(extra.label) || TAX_KEY.test(extra.key);
        const value = tidy(extra.value).replace(/[^a-z0-9]/g, "");
        if (!seller || BUYER.test(extra.label) || value.length < 6 || !/\d/.test(value)) continue;
        if (!/\b(?:tax|gst|gstin|pan|vat)/i.test(`${extra.key} ${extra.label}`)) continue;
        if (hasBuyerBlock && !beforeBuyer.replace(/[^a-z0-9]/g, "").includes(value) && !/\bseller\b/i.test(extra.label)) continue;
        keys.push(`tax:${value}`);
    }
    const name = tidy(vendorName);
    if (name.length >= 4 && !GENERIC.test(name)) keys.push(`name:${name}`);
    return [...new Set(keys)].slice(0, 4);
};

export const rememberVendor = async ({ ownerId, result, vendorName, log }) => {
    if (!vendorName) return;
    try {
        const keys = vendorKeys({ vendorName: result.vendorAsRead ?? result.vendorName, extraFields: result.extraFields, text: result.rawText });
        for (const key of keys) {
            const known = await VendorHint.findOne({ owner: ownerId, key });
            if (!known) await VendorHint.create({ owner: ownerId, key, vendorName });
            else if (tidy(known.vendorName) !== tidy(vendorName)) {
                // a later correction of the same wrong reading wins; a tax ID shared by two vendors is unusable
                await VendorHint.updateOne({ _id: known._id }, { $set: { vendorName, conflicted: key.startsWith("tax:") } });
            }
        }
    } catch (error) {
        log.warn({ err: error }, "Could not remember a vendor correction");
    }
};

export const learnedVendor = async ({ ownerId, vendorName, extraFields, text, log }) => {
    try {
        const keys = vendorKeys({ vendorName, extraFields, text });
        if (!keys.length) return null;
        const hints = await VendorHint.find({ owner: ownerId, key: { $in: keys }, conflicted: false }).lean();
        return keys.map((key) => hints.find((hint) => hint.key === key)).find(Boolean)?.vendorName ?? null;
    } catch (error) {
        log.warn({ err: error }, "Could not look up earlier vendor corrections");
        return null;
    }
};

/**
 * Names for invoices with no vendor, taken from checked invoices that carry the same seller tax ID.
 * A tax ID seen with two different vendors (usually the buyer's own) suggests nothing. Returns Map(job id -> name).
 */
export const suggestFromKnown = (missing, known) => {
    const taxKeys = (r) => vendorKeys({ extraFields: r.extraFields, text: r.rawText }).filter((k) => k.startsWith("tax:"));
    const names = new Map(); // tax key -> Map(lower-case name -> name)
    for (const result of known) {
        if (!result.vendorName) continue;
        for (const key of taxKeys(result)) {
            if (!names.has(key)) names.set(key, new Map());
            names.get(key).set(tidy(result.vendorName), result.vendorName);
        }
    }
    const out = new Map();
    for (const result of missing) {
        const found = new Map(taxKeys(result).flatMap((key) => [...(names.get(key) ?? [])]));
        if (found.size === 1) out.set(String(result.job), [...found.values()][0]);
    }
    return out;
};
