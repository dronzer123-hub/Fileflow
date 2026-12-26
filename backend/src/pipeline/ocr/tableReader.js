import path from "node:path";
import sharp from "sharp";
import { recognizeImage } from "./ocrEngine.js";
import { toAmount } from "../parsers/tableParser.js";

// Reads an items table one column at a time. On a whole page, numbers that sit between the lines of a
// wrapped description scramble both. Returns [{ description, quantity, unitPrice, amount }] or [].

const ROLES = { description: /^(?:description|item|particulars|product)$/i, price: /^(?:price|rate)$/i, quantity: /^(?:qty|quantity)$/i, amount: /^(?:total|amount|gross)$/i };
const FOOTER = /^(?:sub-?total|subtotal|total|grand|tax|vat|gst|discount|balance|summary)\b/i;
const centre = (box) => (box.y0 + box.y1) / 2;

// A size before a unit with its digits read as letters: "soml" -> "50ml", "1oomm" -> "100mm"
export const fixUnits = (text) =>
    text.replace(/\b[TIl](?=mil\b)/g, "1").replace(/(?<=\d)mI\b/g, "ml").replace(/(?<=\d ?)1b(?=s?\b)/g, "lb").replace(/\b[0-9sSoO]*[0-9oO](?=(?:ml|mm|mg)\b)/g, (size) => size.replace(/[sS]/g, "5").replace(/[oO]/g, "0"));

// Cell borders get read as "|" and hide the gaps between columns: paint them white. Returns the cleaned
// image and the heights of the horizontal borders, which mark where each row of a ruled table ends.
const removeRules = async (preparedPath, file) => {
    const { data, info } = await sharp(preparedPath).greyscale().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const source = Buffer.from(data);
    const erase = (count, length, index, minRun, found) => {
        for (let a = 0; a < count; a++) {
            let start = 0;
            for (let b = 0; b <= length; b++) {
                if (b < length && source[index(a, b)] < 210) continue;
                if (b - start >= minRun) {
                    for (let i = start; i < b; i++) data[index(a, i)] = 255;
                    found?.push(a);
                }
                start = b + 1;
            }
        }
    };
    const rules = [];
    erase(height, width, (y, x) => (y * width + x) * channels, width * 0.2, rules);
    erase(width, height, (x, y) => (y * width + x) * channels, width * 0.05); // taller than any letter
    await sharp(data, { raw: { width, height, channels } }).png().toFile(file);
    return rules.filter((y, i) => i === 0 || y - rules[i - 1] > 3);
};

// Columns are the runs of ink separated by wide vertical strips of white
const findColumns = async (file, region) => {
    const { data, info } = await sharp(file).extract(region).greyscale().raw().toBuffer({ resolveWithObject: true });
    const ink = new Array(info.width).fill(false);
    for (let y = 0; y < info.height; y++) {
        const row = data.subarray(y * info.width * info.channels, (y + 1) * info.width * info.channels);
        const dark = [];
        for (let x = 0; x < info.width; x++) if (row[x * info.channels] < 160) dark.push(x);
        if (dark.length > info.width / 2) continue; // a ruled line, not text
        for (const x of dark) ink[x] = true;
    }
    const gutter = Math.round(info.width * 0.025);
    const columns = [];
    ink.forEach((dark, x) => {
        if (!dark) return;
        const last = columns[columns.length - 1];
        if (last && x - last.x1 < gutter) last.x1 = x;
        else columns.push({ x0: x, x1: x });
    });
    return columns;
};

// Which row each description line belongs to. The nearest amount is not enough: when amounts are level
// with the first line of a long description, its last lines are closer to the next row's amount.
const assignDescriptions = (lines, rows) => {
    // 1. Wider gaps between rows than between wrapped lines: one block of text per row
    const pitches = lines.slice(1).map((line, i) => line.y - lines[i].y);
    const lineHeight = Math.min(...pitches);
    const blocks = [];
    lines.forEach((line, i) => {
        if (i === 0 || pitches[i - 1] > lineHeight * 1.25) blocks.push([]);
        blocks[blocks.length - 1].push(line);
    });
    const tolerance = (Number.isFinite(lineHeight) ? lineHeight : 20) * 0.6;
    const inBlock = (block, row) => row.y >= block[0].y - tolerance && row.y <= block[block.length - 1].y + tolerance;
    if (blocks.length === rows.length && blocks.every((block, i) => inBlock(block, rows[i]))) {
        blocks.forEach((block, i) => rows[i].parts.push(...block.map((line) => line.text)));
        return;
    }

    // 2. Evenly spaced lines: go by whether amounts are level with the first or the last line of a row
    const level = (row, line) => line && Math.abs(row.y - line.y) <= tolerance;
    // That alignment holds only when EVERY row has a line level with its amounts; otherwise take the nearest row
    const aligned = rows.every((row) => lines.some((line) => level(row, line)));
    const top = aligned && level(rows[0], lines[0]);
    const bottom = aligned && !top && level(rows[rows.length - 1], lines[lines.length - 1]);
    for (const line of lines) {
        let row;
        if (top) row = rows.findLast((r) => r.y <= line.y + tolerance);
        else if (bottom) row = rows.find((r) => r.y >= line.y - tolerance);
        else row = rows.reduce((best, r) => (Math.abs(r.y - line.y) < Math.abs(best.y - line.y) ? r : best));
        row?.parts.push(line.text);
    }
};

export const readTable = async ({ preparedPath, dir, pageNumber, attempt, words }) => {
    try {
        const sameRow = (a, b) => Math.abs(centre(a.bbox) - centre(b.bbox)) < b.bbox.y1 - b.bbox.y0;
        const label = (text) => text.replace(/[^\p{L}.#]+$/u, ""); // "TOTAL, $" -> "TOTAL"
        const total = words.findLast((w) => ROLES.amount.test(label(w.text)) && words.some((o) => sameRow(o, w) && ROLES.description.test(label(o.text))));
        if (!total) return [];

        const headers = words.filter((w) => sameRow(w, total));
        const numberHeader = headers.find((w) => /^(?:#|id|no\.?|s\.?no\.?)$/i.test(label(w.text)));
        const numbered = Boolean(numberHeader);
        const { width, height } = await sharp(preparedPath).metadata();
        const top = Math.max(...headers.map((w) => w.bbox.y1)) + 2;
        const footer = words.find((w) => w.bbox.y0 > top + 10 && FOOTER.test(w.text));
        const bottom = footer ? footer.bbox.y0 - 2 : height;
        const cleanPath = path.join(dir, `norules-${pageNumber}.png`);
        const rules = await removeRules(preparedPath, cleanPath);
        const columns = await findColumns(cleanPath, { left: 0, top, width, height: bottom - top });

        const found = new Map(); // role -> its column and heading
        for (const [role, pattern] of Object.entries(ROLES)) {
            // "Net price ... Gross worth": the amount column is the rightmost one that matches
            const header = headers.filter((w) => pattern.test(label(w.text))).sort((a, b) => a.bbox.x0 - b.bbox.x0).at(role === "amount" ? -1 : 0);
            if (!header) continue;
            const middle = (header.bbox.x0 + header.bbox.x1) / 2;
            const distance = (c) => Math.max(c.x0 - middle, middle - c.x1, 0);
            const column = [...columns].sort((a, b) => distance(a) - distance(b))[0];
            if (!column) return [];
            found.set(role, { column, header });
        }
        // A short heading is easily misread ("Qty" -> "ay"), so also read the columns left between the
        // description and the amount, and tell them apart by what is in them
        if (found.has("description") && found.has("amount") && !(found.has("quantity") && found.has("price"))) {
            const taken = [...found.values()].map((f) => f.column);
            columns.filter((c) => !taken.includes(c) && c.x0 > found.get("description").column.x1 && c.x1 < found.get("amount").column.x0)
                .forEach((column, i) => found.set(`spare${i}`, { column }));
        }

        const cells = {};
        for (const [role, { column, header }] of found) {
            const left = Math.max(0, column.x0 - 10);
            const file = path.join(dir, `col-${pageNumber}-${role}.png`);
            await sharp(cleanPath)
                .extract({ left, top, width: Math.min(width, column.x1 + 11) - left, height: bottom - top })
                .extend({ top: 10, bottom: 10, left: 20, right: 20, background: "#ffffff" })
                .toFile(file);

            const read = await recognizeImage({ imagePath: file, attempt, includeBoxes: true, pageSegMode: 6, rotate: false });
            // words -> lines, by height
            const lines = [];
            // Row numbers are often misread ("1" -> "a all"): skip short words that are nearer the number heading
            // than the "Description" heading. Text can start left of its heading (the "5" of "5 each").
            const inNumberColumn = (word) => role === "description" && numbered && word.text.length <= 4 &&
                left + (word.bbox.x0 + word.bbox.x1) / 2 - 20 < (numberHeader.bbox.x1 + header.bbox.x0) / 2;
            // a ruled line or shading edge is sometimes read as one very wide "word"
            const isNoise = ({ text, bbox }) => bbox.x1 - bbox.x0 > text.length * (bbox.y1 - bbox.y0) * 3;
            // dirt and anti-aliasing are read as marks ("7.", ":", "-") a few pixels wide and tall
            const heights = read.words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
            const textHeight = heights[Math.floor(heights.length / 2)] ?? 0;
            const isSpeck = ({ bbox }) => bbox.x1 - bbox.x0 < textHeight * 0.3 && bbox.y1 - bbox.y0 < textHeight * 0.3;
            for (const word of read.words.filter((w) => !inNumberColumn(w) && !isNoise(w) && !isSpeck(w))) {
                const last = lines[lines.length - 1];
                if (last && Math.abs(centre(word.bbox) - last.y) < (word.bbox.y1 - word.bbox.y0) * 0.8) last.text += ` ${word.text}`;
                else lines.push({ y: centre(word.bbox), text: word.text });
            }
            cells[role] = lines;
        }

        for (const [role, lines] of Object.entries(cells)) {
            if (!role.startsWith("spare") || lines.length < 2) continue;
            const all = (pattern) => lines.every((line) => pattern.test(line.text.trim()));
            if (all(/^\d{1,4}$/)) cells.quantity ??= lines;
            else if (all(/^[$\u20ac\u00a3\u20b9]?\s?\d[\d,]*\.\d{2}$/)) cells.price ??= lines;
        }

        // one row per amount; every other cell joins the row nearest to it in height
        // Amounts may group thousands with a space ("19 008,00"); specks read beside a number are trimmed off
        let amounts = (cells.amount ?? [])
            .map((line) => ({ ...line, text: line.text.replace(/\D+$/, "") }))
            .filter((line) => /^\D{0,3}(?:\d{1,3}(?: \d{3})+|\d[\d,.]*)(?:[.,]\d{1,2})?$/.test(line.text));
        // where most amounts have two decimals, a bare digit is a stray mark and not a row
        const decimals = amounts.filter((line) => /[.,]\d{2}$/.test(line.text));
        if (decimals.length > amounts.length / 2) amounts = decimals;
        const rows = amounts
            .map((line) => ({ y: line.y, amount: toAmount(line.text), quantity: null, unitPrice: null, parts: [] }));
        if (rows.length < 2 || !cells.description) return [];
        const nearest = (y) => rows.reduce((best, row) => (Math.abs(row.y - y) < Math.abs(best.y - y) ? row : best));
        const spacing = (rows[rows.length - 1].y - rows[0].y) / (rows.length - 1);
        for (const [role, key] of [["quantity", "quantity"], ["price", "unitPrice"]]) {
            for (const line of cells[role] ?? []) {
                const row = nearest(line.y);
                if (Math.abs(row.y - line.y) < spacing / 2) row[key] = toAmount(line.text);
            }
        }
        // In a ruled table the borders say which row a line is in (y is measured in the padded crop)
        const band = (y) => rules.filter((rule) => rule < y + top - 10).length;
        const bands = rows.map((row) => band(row.y));
        if (new Set(bands).size === rows.length && bands.slice(1).every((b, i) => rules[b - 1] > rows[i].y + top - 10)) {
            for (const line of cells.description) rows[bands.indexOf(band(line.y))]?.parts.push(line.text);
        } else assignDescriptions(cells.description, rows);
        // If "Subtotal" was not read, tax and charge lines look like rows. They have no item and no quantity.
        while (rows.length && !rows.at(-1).parts.length && rows.at(-1).quantity === null) rows.pop();
        // With a "#" column, drop the row number that was read along with the description
        return rows.map(({ parts, y, ...row }, i) => {
            const text = parts.filter((part) => !(numbered && part.replace(/[.,]$/, "") === String(i + 1))).join(" ");
            const description = numbered ? text.replace(new RegExp(`^${i + 1}[.,]?\\s+|\\s+${i + 1}$`, "g"), "") : text;
            return { ...row, description: fixUnits(description).slice(0, 300) || undefined };
        });
    } catch {
        return []; // optional: the parser still reads the table from the page text
    }
};
