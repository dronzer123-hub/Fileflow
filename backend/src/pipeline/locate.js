// Where on the page was each value read? Matches the text the parser took against the OCR word boxes.

const key = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const MAX_WORDS = 10;

// The first (or last) run of neighbouring words on one line that spells the value
const findRun = (words, wanted, fromEnd) => {
    const found = [];
    for (let i = 0; i < words.length; i++) {
        let joined = "";
        for (let j = i; j < Math.min(words.length, i + MAX_WORDS); j++) {
            if (Math.abs(words[j].y - words[i].y) > words[i].h) break;
            const part = key(words[j].text);
            if (j === i && (!part || !wanted.startsWith(part.slice(0, wanted.length)))) break;
            joined += part;
            if (joined === wanted) found.push(words.slice(i, j + 1));
            if (joined.length >= wanted.length) break;
        }
    }
    return fromEnd ? found[found.length - 1] : found[0];
};

const boxOf = (run) => {
    const x = Math.min(...run.map((w) => w.x));
    const y = Math.min(...run.map((w) => w.y));
    const r = (n) => Math.round(n * 10000) / 10000;
    return { x: r(x), y: r(y), w: r(Math.max(...run.map((w) => w.x + w.w)) - x), h: r(Math.max(...run.map((w) => w.y + w.h)) - y) };
};

/** { fieldName | "extra:key": { x, y, w, h } } for the values that can be found, or undefined without word boxes. */
export const locateFields = ({ words, core = {}, extras = [] }) => {
    if (!words?.length) return undefined;
    const out = {};
    const place = (name, value, fromEnd = false) => {
        const wanted = key(value);
        const run = wanted && findRun(words, wanted, fromEnd);
        if (run) out[name] = boxOf(run);
    };
    for (const [field, hit] of Object.entries(core)) place(field, hit?.raw, field === "totalAmount");
    for (const extra of extras) place(`extra:${extra.key}`, extra.value);
    return out;
};
