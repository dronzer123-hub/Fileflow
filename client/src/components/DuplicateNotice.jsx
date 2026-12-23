import { Link } from "react-router-dom";
import { formatDateTime } from "../utils/formatters.js";

const REASONS = {
    same_file: "identical file",
    same_invoice: "same invoice details",
};

/** Lists other uploads that look like this one. Renders nothing when there are none. */
export default function DuplicateNotice({ duplicates = [] }) {
    if (duplicates.length === 0) return null;

    return (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-500/10">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Possible duplicate</p>
            <ul className="mt-2 space-y-1 text-sm text-ink-2">
                {duplicates.map((duplicate) => (
                    <li key={duplicate.jobId} className="break-words">
                        <Link to={`/jobs/${duplicate.jobId}`} className="font-medium underline hover:text-brand">
                            {duplicate.originalName}
                        </Link>{" "}
                        <span className="text-muted">
                            ({REASONS[duplicate.reason] ?? "similar"}, uploaded {formatDateTime(duplicate.createdAt)})
                        </span>
                    </li>
                ))}
            </ul>
            <p className="mt-2 text-[13px] text-muted">If this is a second copy, delete one so it is not paid or counted twice.</p>
        </div>
    );
}
