import { ChevronLeftIcon, ChevronRightIcon } from "./icons.jsx";

/** Page numbers with ellipses: 1 … 4 5 [6] 7 8 … 20 */
function pageList(page, totalPages) {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = new Set([1, totalPages, page - 1, page, page + 1]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    const out = [];
    sorted.forEach((p, i) => {
        if (i > 0 && p - sorted[i - 1] > 1) out.push("gap-" + p);
        out.push(p);
    });
    return out;
}

const btn =
    "inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-medium transition disabled:pointer-events-none disabled:opacity-40";

/** "Showing 11–20 of 134" plus previous/next and numbered pages. `pagination` is the API's object. */
export default function Pagination({ pagination, onPageChange, className = "" }) {
    if (!pagination || pagination.total === 0) return null;
    const { page, limit, total, totalPages } = pagination;
    const from = (page - 1) * limit + 1;
    const to = Math.min(page * limit, total);

    return (
        <nav aria-label="Pagination" className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
            <p className="text-sm text-muted">
                Showing <span className="font-medium text-ink-2">{from}–{to}</span> of <span className="font-medium text-ink-2">{total}</span>
            </p>

            <div className="flex items-center gap-1">
                <button type="button" className={`${btn} text-ink-2 hover:bg-surface-2`} disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
                    <ChevronLeftIcon className="h-4 w-4" />
                </button>

                <span className="px-2 text-sm text-muted sm:hidden">
                    Page {page} of {totalPages}
                </span>

                <div className="hidden items-center gap-1 sm:flex">
                    {pageList(page, totalPages).map((p) =>
                        typeof p === "string" ? (
                            <span key={p} className="px-1 text-faint" aria-hidden="true">
                                …
                            </span>
                        ) : (
                            <button
                                key={p}
                                type="button"
                                onClick={() => onPageChange(p)}
                                aria-current={p === page ? "page" : undefined}
                                className={`${btn} ${p === page ? "bg-brand-soft text-brand-ink" : "text-ink-2 hover:bg-surface-2"}`}
                            >
                                {p}
                            </button>
                        ),
                    )}
                </div>

                <button type="button" className={`${btn} text-ink-2 hover:bg-surface-2`} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
                    <ChevronRightIcon className="h-4 w-4" />
                </button>
            </div>
        </nav>
    );
}
