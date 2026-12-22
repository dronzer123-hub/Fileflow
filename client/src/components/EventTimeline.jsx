import { AlertIcon, CheckCircleIcon, ChevronDownIcon, ClockIcon, FileIcon, PencilCheckIcon, PlayIcon, RefreshIcon, ScanIcon, TextIcon, UploadIcon, XCircleIcon, CheckIcon } from "./icons.jsx";
import { formatDateTime, formatRelativeTime, humanize } from "../utils/formatters.js";

// Tailwind needs full class names. `tone` colours the round marker.
const TYPES = {
    uploaded: { icon: UploadIcon, tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
    queued: { icon: ClockIcon, tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
    started: { icon: PlayIcon, tone: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" },
    text_extracted: { icon: TextIcon, tone: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" },
    ocr_used: { icon: ScanIcon, tone: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300" },
    fields_extracted: { icon: CheckIcon, tone: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" },
    validation_failed: { icon: AlertIcon, tone: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" },
    retried: { icon: RefreshIcon, tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
    completed: { icon: CheckCircleIcon, tone: "bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-300" },
    failed: { icon: XCircleIcon, tone: "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300" },
    reviewed: { icon: PencilCheckIcon, tone: "bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-300" },
};
const FALLBACK = { icon: FileIcon, tone: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" };

const formatMetaValue = (value) => (value !== null && typeof value === "object" ? JSON.stringify(value) : String(value));

/** Metadata as a small key/value list: { pages: 2, durationMs: 4100 } */
function Metadata({ data }) {
    const entries = Object.entries(data ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
    if (entries.length === 0) return null;
    return (
        <details className="group mt-1.5">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-xs font-medium text-muted transition select-none hover:text-ink [&::-webkit-details-marker]:hidden">
                Details
                <ChevronDownIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-surface-2 px-3 py-2.5 text-xs">
                {entries.map(([k, v]) => (
                    <div key={k} className="contents">
                        <dt className="text-muted">{humanize(k)}</dt>
                        <dd className="min-w-0 font-medium break-words text-ink-2">{formatMetaValue(v)}</dd>
                    </div>
                ))}
            </dl>
        </details>
    );
}

/** The job's history, oldest first. Each step has an icon, a message, a time and expandable details. */
export default function EventTimeline({ events = [] }) {
    if (events.length === 0) return <p className="text-sm text-muted">No activity recorded yet.</p>;

    return (
        <ol className="relative">
            {events.map((event, index) => {
                const meta = TYPES[event.type] ?? FALLBACK;
                const Icon = meta.icon;
                const last = index === events.length - 1;
                const when = event.createdAt ?? event.at ?? event.timestamp;
                return (
                    <li key={event.id ?? event._id ?? `${event.type}-${index}`} className="relative flex gap-3.5 pb-5 last:pb-0">
                        {!last && <span className="absolute top-8 bottom-0 left-4 -ml-px w-px bg-line" aria-hidden="true" />}
                        <span className={`relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-surface ${meta.tone}`}>
                            <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 pt-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <p className="text-sm font-medium text-ink">{humanize(event.type)}</p>
                                <time dateTime={when} title={formatDateTime(when)} className="text-xs text-muted">
                                    {formatRelativeTime(when)}
                                </time>
                            </div>
                            {event.message && <p className="mt-0.5 text-[13px] break-words text-muted">{event.message}</p>}
                            <Metadata data={event.metadata} />
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}
