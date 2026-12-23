import { JOB_STATUSES, JOB_TYPES, JOB_TYPE_LABELS, SEARCH_FIELD_OPTIONS, SORT_OPTIONS, STATUS_META } from "../utils/constants.js";
import { SearchIcon, XIcon } from "./icons.jsx";

const selectClass =
    "h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink-2 shadow-sm transition focus:border-brand-solid focus:ring-4 focus:ring-[var(--ring)] focus:outline-none";

/** Search box + status / type / sort dropdowns. Controlled: `filters` in, onChange(partial) out. */
export default function FiltersBar({ filters, onChange, onClear, hasFilters }) {
    const searchField = SEARCH_FIELD_OPTIONS.find((o) => o.value === filters.searchField) ?? SEARCH_FIELD_OPTIONS[0];

    return (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <select aria-label="Search in" value={searchField.value} onChange={(e) => onChange({ searchField: e.target.value })} className={selectClass}>
                {SEARCH_FIELD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>

            <div className="relative flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-[18px] w-[18px] -translate-y-1/2 text-faint" />
                <input
                    type="search"
                    value={filters.search}
                    onChange={(e) => onChange({ search: e.target.value })}
                    placeholder={searchField.placeholder}
                    aria-label="Search invoices"
                    className="h-10 w-full rounded-lg border border-line-strong bg-surface pr-3 pl-10 text-sm text-ink shadow-sm transition placeholder:text-faint focus:border-brand-solid focus:ring-4 focus:ring-[var(--ring)] focus:outline-none"
                />
            </div>

            <div className="grid grid-cols-3 gap-2 lg:flex">
                <select aria-label="Filter by status" value={filters.status} onChange={(e) => onChange({ status: e.target.value })} className={selectClass}>
                    <option value="">All statuses</option>
                    {JOB_STATUSES.map((s) => (
                        <option key={s} value={s}>
                            {STATUS_META[s].label}
                        </option>
                    ))}
                </select>
                <select aria-label="Filter by type" value={filters.jobType} onChange={(e) => onChange({ jobType: e.target.value })} className={selectClass}>
                    <option value="">All types</option>
                    {JOB_TYPES.map((t) => (
                        <option key={t} value={t}>
                            {JOB_TYPE_LABELS[t]}
                        </option>
                    ))}
                </select>
                <select aria-label="Sort order" value={filters.sort} onChange={(e) => onChange({ sort: e.target.value })} className={selectClass}>
                    {SORT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                            {o.label}
                        </option>
                    ))}
                </select>
                {hasFilters && (
                    <button type="button" onClick={onClear} className="col-span-3 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-ink lg:col-span-1">
                        <XIcon className="h-4 w-4" />
                        Clear
                    </button>
                )}
            </div>
        </div>
    );
}
