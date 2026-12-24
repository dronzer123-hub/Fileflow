import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import ExportButtons from "../components/ExportButtons.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import StartReviewButton from "../components/StartReviewButton.jsx";
import FiltersBar from "../components/FiltersBar.jsx";
import JobTable from "../components/JobTable.jsx";
import Pagination from "../components/Pagination.jsx";
import { ClockIcon, EyeCheckIcon, LayersIcon, CheckCircleIcon, UploadIcon, XCircleIcon } from "../components/icons.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useDebounce } from "../hooks/useDebounce.js";
import { usePolling } from "../hooks/usePolling.js";
import { useJobStats, useJobs } from "../hooks/useJobs.js";
import { ACTIVE_STATUSES, PAGE_SIZE, POLL_INTERVAL_MS } from "../utils/constants.js";
import { buttonClass } from "../utils/buttonStyles.js";

const DEFAULT_FILTERS = { search: "", searchField: "all", status: "", jobType: "", sort: "newest" };

// Tailwind needs the full class names written out
const CARDS = [
    { key: "total", label: "Total jobs", icon: LayersIcon, tint: "bg-brand-soft text-brand", status: "" },
    { key: "processing", label: "In progress", icon: ClockIcon, tint: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300", status: "processing", sum: ["queued", "processing"] },
    { key: "completed", label: "Completed", icon: CheckCircleIcon, tint: "bg-green-50 text-green-600 dark:bg-green-500/10 dark:text-green-300", status: "completed" },
    { key: "needs_review", label: "Needs review", icon: EyeCheckIcon, tint: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300", status: "needs_review" },
    { key: "failed", label: "Failed", icon: XCircleIcon, tint: "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300", status: "failed" },
];

function StatCard({ card, value, loading, active, onClick }) {
    const Icon = card.icon;
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={`animate-fade-up rounded-xl border bg-surface p-4 text-left shadow-card transition duration-150 hover:-translate-y-0.5 hover:border-line-strong ${
                active ? "border-brand-solid ring-2 ring-brand-solid/20" : "border-line"
            }`}
        >
            <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${card.tint}`}>
                <Icon className="h-[18px] w-[18px]" />
            </span>
            <p className="mt-3 text-2xl font-semibold tracking-tight text-ink tabular-nums">{loading ? <span className="skeleton inline-block h-7 w-10 align-middle" /> : value}</p>
            <p className="text-[13px] text-muted">{card.label}</p>
        </button>
    );
}

export default function DashboardPage() {
    const { user } = useAuth();
    const [filters, setFilters] = useState(DEFAULT_FILTERS);
    const [page, setPage] = useState(1);
    const debouncedSearch = useDebounce(filters.search);

    const params = useMemo(
        () => ({ page, limit: PAGE_SIZE, search: debouncedSearch.trim(), searchField: filters.searchField, status: filters.status, jobType: filters.jobType, sort: filters.sort }),
        [page, debouncedSearch, filters.searchField, filters.status, filters.jobType, filters.sort],
    );

    const { jobs, pagination, loading, refreshing, error, reload } = useJobs(params);
    const { stats, loading: statsLoading, error: statsError, reload: reloadStats } = useJobStats();

    // A page past the end (e.g. after deleting the last job on it) goes back to the last real page.
    // Adjusting state during render is React's recommended way to do this (no extra effect pass).
    if (pagination && pagination.totalPages > 0 && page > pagination.totalPages) setPage(pagination.totalPages);

    // Refresh by itself only while a visible job is still queued or processing (and the tab is open)
    const anyActive = jobs.some((job) => ACTIVE_STATUSES.includes(job.status));
    usePolling(
        () => {
            reload({ quiet: true });
            reloadStats();
        },
        POLL_INTERVAL_MS,
        anyActive && !loading && !error,
    );

    const hasFilters = Boolean(filters.search || filters.searchField !== "all" || filters.status || filters.jobType || filters.sort !== "newest");
    const change = (partial) => {
        setFilters((f) => ({ ...f, ...partial }));
        setPage(1);
    };
    const clear = () => {
        setFilters(DEFAULT_FILTERS);
        setPage(1);
    };
    const valueFor = (card) => {
        if (!stats) return 0;
        if (card.key === "total") return stats.total ?? 0;
        if (card.sum) return card.sum.reduce((n, k) => n + (stats.byStatus?.[k] ?? 0), 0);
        return stats.byStatus?.[card.key] ?? 0;
    };
    const retryAll = () => {
        reload();
        reloadStats();
    };

    const firstName = user?.name?.trim().split(/\s+/)[0];

    return (
        <section>
            <header className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-ink">Dashboard</h1>
                    <p className="mt-1 text-muted">Welcome back{firstName ? `, ${user.name}` : ""}. Here is what is happening with your invoices.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <StartReviewButton count={stats?.byStatus?.needs_review ?? 0} />
                    <ExportButtons filters={{ search: filters.search.trim(), searchField: filters.searchField, status: filters.status, jobType: filters.jobType, sort: filters.sort }} />
                    <Link to="/upload" className={buttonClass({ size: "md" })}>
                        <UploadIcon className="h-4 w-4" />
                        Upload invoice
                    </Link>
                </div>
            </header>

            {statsError ? (
                <ErrorBanner className="mt-6" title="Could not load your totals" message={statsError} onRetry={retryAll} />
            ) : (
                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {CARDS.map((card) => (
                        <StatCard
                            key={card.key}
                            card={card}
                            value={valueFor(card)}
                            loading={statsLoading}
                            active={card.status !== "" ? filters.status === card.status : !filters.status}
                            onClick={() => change({ status: card.status })}
                        />
                    ))}
                </div>
            )}

            <div className="mt-8 space-y-4">
                <FiltersBar filters={filters} onChange={change} onClear={clear} hasFilters={hasFilters} />

                {error ? (
                    <ErrorBanner title="Could not load your jobs" message={error} onRetry={retryAll} />
                ) : (
                    <>
                        <JobTable jobs={jobs} loading={loading} refreshing={refreshing} filtered={hasFilters} onClearFilters={clear} />
                        <Pagination pagination={pagination} onPageChange={setPage} />
                    </>
                )}
            </div>
        </section>
    );
}
