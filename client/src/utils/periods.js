// Date ranges for the export dialog, as "YYYY-MM-DD" strings in the user's own calendar.

const pad = (n) => String(n).padStart(2, "0");
const iso = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
// Day 0 of a month is the last day of the month before it
const months = (year, first, count) => ({ dateFrom: iso(new Date(year, first, 1)), dateTo: iso(new Date(year, first + count, 0)) });

/** { dateFrom, dateTo } for a period; `from` and `to` are what the user typed. */
export const periodRange = (period, { from = "", to = "" } = {}, today = new Date()) => {
    const year = today.getFullYear();
    const month = today.getMonth();
    const fyStart = month >= 3 ? year : year - 1; // the financial year starts on 1 April

    switch (period) {
        case "after":
            return { dateFrom: from, dateTo: "" };
        case "before":
            return { dateFrom: "", dateTo: to };
        case "between":
            return { dateFrom: from, dateTo: to };
        case "thisMonth":
            return months(year, month, 1);
        case "lastMonth":
            return months(year, month - 1, 1);
        case "thisFy":
            return months(fyStart, 3, 12);
        case "lastFy":
            return months(fyStart - 1, 3, 12);
        default:
            return { dateFrom: "", dateTo: "" };
    }
};
