import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import DuplicateNotice from "../components/DuplicateNotice.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import EventTimeline from "../components/EventTimeline.jsx";
import ExtractedFieldsForm from "../components/ExtractedFieldsForm.jsx";
import FilePreview from "../components/FilePreview.jsx";
import MathCheck from "../components/MathCheck.jsx";
import PaymentCard from "../components/PaymentCard.jsx";
import ReviewQueueBar from "../components/ReviewQueueBar.jsx";
import Spinner from "../components/Spinner.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { ArrowLeftIcon, DownloadIcon, RefreshIcon, TrashIcon, XCircleIcon } from "../components/icons.jsx";
import { getApiError } from "../api/axiosClient.js";
import { deleteJob, downloadFile, getFields, nextForReview, reprocessJob, retryJob, saveBlob, submitReview } from "../api/jobsApi.js";
import { useJob } from "../hooks/useJob.js";
import { JOB_TYPE_LABELS } from "../utils/constants.js";
import { formatDateTime, formatFileSize } from "../utils/formatters.js";
import { jobError, jobName, jobSize } from "../utils/jobFields.js";
import NotFoundPage from "./NotFoundPage.jsx";

const HIGHLIGHT_MS = 2000;

/** The registry of known fields, loaded once for the "Add a field" dropdown. A failure only hides that dropdown's options. */
function useFieldRegistry(enabled) {
    const [registry, setRegistry] = useState([]);
    useEffect(() => {
        if (!enabled) return undefined;
        let cancelled = false;
        getFields()
            .then((data) => {
                if (!cancelled) setRegistry(Array.isArray(data) ? data : (data?.fields ?? []));
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [enabled]);
    return registry;
}

function ConfirmDelete({ name, busy, onCancel, onConfirm }) {
    return (
        <div role="alertdialog" aria-labelledby="del-title" className="animate-fade-in rounded-xl border border-red-200 bg-danger-soft p-4 dark:border-red-400/20">
            <p id="del-title" className="text-sm font-semibold text-danger-ink">
                Delete this job?
            </p>
            <p className="mt-1 text-sm text-ink-2">
                “{name}”, its extracted data and its history will be removed permanently.
            </p>
            <div className="mt-3 flex gap-2">
                <Button variant="danger" size="sm" loading={busy} loadingText="Deleting" onClick={onConfirm}>
                    Yes, delete
                </Button>
                <Button variant="secondary" size="sm" onClick={onCancel} disabled={busy}>
                    Keep it
                </Button>
            </div>
        </div>
    );
}

function JobDetail({ id }) {
    const navigate = useNavigate();
    const { job, result, events, duplicates, math, vendorSuggestion, loading, error, notFound, reload, retryLoad } = useJob(id);
    const [busy, setBusy] = useState(null); // "retry" | "reprocess" | "delete" | "download" | "save"
    const [highlight, setHighlight] = useState(null); // { field } highlighted on the preview
    const shown = highlight?.field ?? null;
    // A new object on every click, so clicking the same field again starts the time over
    const setShown = (field) => setHighlight(field ? { field } : null);
    useEffect(() => {
        if (!highlight) return undefined;
        const timer = setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
        return () => clearTimeout(timer);
    }, [highlight]);
    const [confirming, setConfirming] = useState(false);
    const [saveError, setSaveError] = useState({ message: null, fields: {} });
    const registry = useFieldRegistry(job?.status === "needs_review");

    if (loading) return <Spinner fullPage label="Loading job" />;
    if (notFound) return <NotFoundPage />;
    if (error && !job) return <ErrorBanner title="Could not load this job" message={error} onRetry={retryLoad} />;

    const name = jobName(job);
    const status = job.status;
    const processing = status === "queued" || status === "processing";

    const handleRetry = async () => {
        setBusy("retry");
        try {
            await retryJob(id);
            toast.success("Job queued again.");
            await reload();
        } catch (err) {
            toast.error(getApiError(err).message);
        } finally {
            setBusy(null);
        }
    };

    const handleReprocess = async () => {
        if (result?.reviewedAt && !window.confirm("Reading the file again replaces the corrections you made. Continue?")) return;
        setBusy("reprocess");
        try {
            await reprocessJob(id);
            toast.success("Reading the invoice again.");
            setShown(null);
            await reload();
        } catch (err) {
            toast.error(getApiError(err).message);
        } finally {
            setBusy(null);
        }
    };

    const handleDelete = async () => {
        setBusy("delete");
        try {
            await deleteJob(id);
            toast.success("Job deleted.");
            navigate("/dashboard", { replace: true });
        } catch (err) {
            toast.error(getApiError(err).message);
            setBusy(null);
            setConfirming(false);
        }
    };

    const handleDownload = async () => {
        setBusy("download");
        try {
            const { blob, filename } = await downloadFile(id);
            saveBlob(blob, filename || name);
        } catch (err) {
            toast.error(getApiError(err).message);
        } finally {
            setBusy(null);
        }
    };

    const handleSave = async (body) => {
        setBusy("save");
        setSaveError({ message: null, fields: {} });
        try {
            await submitReview(id, body);
            toast.success("Review saved.");
            // straight on to the next one that needs a look
            const next = status === "needs_review" ? await nextForReview(id).catch(() => null) : null;
            if (next?.id) navigate(`/jobs/${next.id}`);
            else await reload();
        } catch (err) {
            const apiError = getApiError(err);
            const hasFields = Object.keys(apiError.fieldErrors ?? {}).length > 0;
            setSaveError({ message: hasFields ? "Please fix the highlighted fields." : apiError.message, fields: apiError.fieldErrors ?? {} });
        } finally {
            setBusy(null);
        }
    };

    const failure = jobError(job);
    const finished = status === "needs_review" || status === "completed";
    const locations = finished ? (result?.locations ?? {}) : {};
    const locate = { has: (field) => Boolean(locations[field]), show: (field) => setShown(field), active: shown };
    // Remount the form when the saved result changes, so it starts from the fresh values
    const formKey = `${status}-${result?.reviewedAt ?? "none"}`;

    return (
        <section>
            <Link to="/dashboard" className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-muted transition hover:text-ink">
                <ArrowLeftIcon className="h-4 w-4" />
                Back to dashboard
            </Link>

            <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="max-w-full text-2xl font-semibold tracking-tight break-words text-ink">{name}</h1>
                        <StatusBadge status={status} />
                    </div>
                    <p className="mt-1 text-sm text-muted">
                        {[JOB_TYPE_LABELS[job.jobType], jobSize(job) != null ? formatFileSize(jobSize(job)) : null, job.createdAt ? `Uploaded ${formatDateTime(job.createdAt)}` : null].filter(Boolean).join(" · ")}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {status === "failed" && (
                        <Button onClick={handleRetry} loading={busy === "retry"} loadingText="Retrying">
                            <RefreshIcon className="h-4 w-4" />
                            Retry
                        </Button>
                    )}
                    {finished && (
                        <Button variant="secondary" onClick={handleReprocess} loading={busy === "reprocess"} loadingText="Starting" title="Read the file again">
                            <RefreshIcon className="h-4 w-4" />
                            Reprocess
                        </Button>
                    )}
                    <Button variant="secondary" onClick={handleDownload} loading={busy === "download"} loadingText="Downloading">
                        <DownloadIcon className="h-4 w-4" />
                        Download
                    </Button>
                    <Button variant="secondary" onClick={() => setConfirming(true)} disabled={processing || confirming} title={processing ? "A job that is being processed cannot be deleted yet" : undefined}>
                        <TrashIcon className="h-4 w-4" />
                        Delete
                    </Button>
                </div>
            </header>

            {status === "needs_review" && <ReviewQueueBar jobId={id} />}

            {confirming && (
                <div className="mt-4">
                    <ConfirmDelete name={name} busy={busy === "delete"} onCancel={() => setConfirming(false)} onConfirm={handleDelete} />
                </div>
            )}

            <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
                    <FilePreview jobId={id} fileName={name} box={locations[shown] ?? null} />
                    {Object.keys(locations).length > 0 && <p className="mt-2 text-xs text-muted">Click or edit a value to see where it was read from.</p>}
                </div>

                <div className="min-w-0 space-y-6">
                    {processing && (
                        <Card className="flex items-center gap-4">
                            <span className="h-6 w-6 shrink-0 animate-spin rounded-full border-[3px] border-line-strong border-t-brand-solid" aria-hidden="true" />
                            <div>
                                <p role="status" className="text-sm font-semibold text-ink">
                                    {status === "queued" ? "Waiting in the queue" : "Reading the invoice"}
                                </p>
                                <p className="text-[13px] text-muted">This page updates by itself. You can leave and come back.</p>
                            </div>
                        </Card>
                    )}

                    {status === "failed" && (
                        <div role="alert" className="flex gap-3 rounded-xl border border-red-200 bg-danger-soft p-4 dark:border-red-400/20">
                            <XCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-danger-ink" />
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-danger-ink">Processing failed</p>
                                <p className="mt-0.5 text-sm break-words text-ink-2">{failure ?? "The file could not be processed."}</p>
                                <p className="mt-1.5 text-[13px] text-muted">You can try again with the Retry button.</p>
                            </div>
                        </div>
                    )}

                    <DuplicateNotice duplicates={duplicates} />

                    {finished && <MathCheck checks={math} />}
                    {finished && result && <PaymentCard job={job} result={result} onChange={reload} />}

                    {result && (status === "needs_review" || status === "completed") && (
                        <div>
                            <div className="mb-3 flex items-baseline justify-between gap-3">
                                <h2 className="text-base font-semibold text-ink">{status === "needs_review" ? "Review extracted data" : "Extracted data"}</h2>
                            </div>
                            <ExtractedFieldsForm
                                key={formKey}
                                result={result}
                                editable={status === "needs_review"}
                                registry={registry}
                                saving={busy === "save"}
                                onSave={handleSave}
                                serverErrors={saveError.fields}
                                formError={saveError.message}
                                locate={locate}
                                vendorSuggestion={vendorSuggestion}
                            />
                        </div>
                    )}

                    {!result && (status === "needs_review" || status === "completed") && <ErrorBanner title="No extracted data found" message="This job has no saved result. Try opening it again in a moment." onRetry={retryLoad} />}

                    <div>
                        <h2 className="mb-3 text-base font-semibold text-ink">Activity</h2>
                        <Card>
                            <EventTimeline events={events} />
                        </Card>
                    </div>
                </div>
            </div>
        </section>
    );
}

// key={id}: opening a different job starts from a clean state
export default function JobDetailPage() {
    const { id } = useParams();
    return <JobDetail key={id} id={id} />;
}
