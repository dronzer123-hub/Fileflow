import { STATUS_META } from "../utils/constants.js";

/** The coloured pill for a job status. The dot pulses while the job is still being worked on. */
export default function StatusBadge({ status, className = "" }) {
    const meta = STATUS_META[status] ?? { label: status ?? "Unknown", badge: STATUS_META.queued.badge, dot: "bg-slate-400" };
    const active = status === "queued" || status === "processing";
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.badge} ${className}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot} ${active ? "animate-pulse-dot" : ""}`} aria-hidden="true" />
            {meta.label}
        </span>
    );
}
