import { Link, useNavigate } from "react-router-dom";
import StatusBadge from "./StatusBadge.jsx";
import Card from "./Card.jsx";
import { FileIcon, InboxIcon, UploadIcon } from "./icons.jsx";
import { JOB_TYPE_LABELS } from "../utils/constants.js";
import { formatFileSize, formatRelativeTime, formatDateTime } from "../utils/formatters.js";
import { jobError, jobId, jobName, jobSize } from "../utils/jobFields.js";
import { buttonClass } from "../utils/buttonStyles.js";

/** Loading placeholder: same shape as the real rows so nothing jumps when data arrives. */
function SkeletonRows({ rows = 6 }) {
    return (
        <div aria-busy="true" aria-label="Loading jobs" role="status">
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-0">
                    <div className="skeleton h-9 w-9 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-2">
                        <div className="skeleton h-3.5 w-1/3" />
                        <div className="skeleton h-3 w-1/5" />
                    </div>
                    <div className="skeleton hidden h-6 w-24 rounded-full sm:block" />
                </div>
            ))}
        </div>
    );
}

function EmptyState({ filtered, onClear }) {
    return (
        <div className="flex flex-col items-center px-6 py-16 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                <InboxIcon className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-base font-semibold text-ink">{filtered ? "No jobs match your filters" : "No invoices yet"}</h3>
            <p className="mt-1 max-w-sm text-sm text-muted">
                {filtered ? "Try a different search or clear the filters." : "Upload your first invoice and it will show up here while it is being processed."}
            </p>
            {filtered ? (
                <button type="button" onClick={onClear} className={buttonClass({ variant: "secondary", className: "mt-5" })}>
                    Clear filters
                </button>
            ) : (
                <Link to="/upload" className={buttonClass({ className: "mt-5" })}>
                    <UploadIcon className="h-4 w-4" />
                    Upload an invoice
                </Link>
            )}
        </div>
    );
}

const subline = (job) => {
    const parts = [JOB_TYPE_LABELS[job.jobType], jobSize(job) != null ? formatFileSize(jobSize(job)) : null].filter(Boolean);
    return parts.join(" · ");
};

/**
 * The list of jobs. Rows are links (keyboard + middle-click work). `refreshing` dims the rows while a new page loads.
 */
export default function JobTable({ jobs, loading, refreshing, filtered, onClearFilters }) {
    const navigate = useNavigate();

    return (
        <Card padded={false} className="overflow-hidden">
            {loading ? (
                <SkeletonRows />
            ) : jobs.length === 0 ? (
                <EmptyState filtered={filtered} onClear={onClearFilters} />
            ) : (
                <table className={`w-full text-left transition-opacity ${refreshing ? "opacity-60" : ""}`}>
                    <thead className="hidden border-b border-line bg-surface-2/60 text-xs font-medium tracking-wide text-muted uppercase sm:table-header-group">
                        <tr>
                            <th scope="col" className="px-5 py-3 font-medium">File</th>
                            <th scope="col" className="px-3 py-3 font-medium">Status</th>
                            <th scope="col" className="px-5 py-3 text-right font-medium">Uploaded</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                        {jobs.map((job) => {
                            const id = jobId(job);
                            const failure = job.status === "failed" ? jobError(job) : null;
                            return (
                                <tr key={id} onClick={() => navigate(`/jobs/${id}`)} className="group cursor-pointer transition-colors hover:bg-surface-2/70 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:gap-y-2 max-sm:px-4 max-sm:py-3.5">
                                    <td className="px-5 py-3.5 max-sm:min-w-0 max-sm:flex-1 max-sm:p-0">
                                        <div className="flex items-center gap-3.5">
                                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted transition group-hover:bg-brand-soft group-hover:text-brand">
                                                <FileIcon className="h-[18px] w-[18px]" />
                                            </span>
                                            <div className="min-w-0">
                                                <Link to={`/jobs/${id}`} onClick={(e) => e.stopPropagation()} className="block truncate text-sm font-medium text-ink hover:text-brand focus-visible:rounded" title={jobName(job)}>
                                                    {jobName(job)}
                                                </Link>
                                                <p className="truncate text-[13px] text-muted">{failure ? <span className="text-danger-ink">{failure}</span> : subline(job)}</p>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-3 py-3.5 max-sm:p-0">
                                        <StatusBadge status={job.status} />
                                    </td>
                                    <td className="px-5 py-3.5 text-right text-sm whitespace-nowrap text-muted max-sm:w-full max-sm:p-0 max-sm:pl-[3.125rem] max-sm:text-left max-sm:text-[13px]" title={formatDateTime(job.createdAt)}>
                                        {formatRelativeTime(job.createdAt)}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}
        </Card>
    );
}
