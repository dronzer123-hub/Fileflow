import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import FileDropzone from "../components/FileDropzone.jsx";
import ZipUpload from "../components/ZipUpload.jsx";
import Button from "../components/Button.jsx";
import Card from "../components/Card.jsx";
import { ArrowRightIcon, CheckCircleIcon, AlertIcon, FileIcon, XIcon } from "../components/icons.jsx";
import { describeUploadError, runPool, uploadWithRetry, UPLOAD_CONCURRENCY } from "../utils/uploadQueue.js";
import { formatFileSize } from "../utils/formatters.js";
import { jobId } from "../utils/jobFields.js";
import { buttonClass } from "../utils/buttonStyles.js";

let counter = 0;
const newItem = (file) => ({ uid: `f${++counter}`, file, status: "ready", progress: 0, job: null, error: null, wait: 0 });
const sameFile = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** One row: file name/size, a progress bar while uploading, and the outcome. */
function UploadRow({ item, onRemove }) {
    const { file, status, progress, job, error, wait } = item;
    const busy = status === "uploading";
    return (
        <li className="animate-fade-up flex items-center gap-4 px-4 py-3.5 sm:px-5">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                <FileIcon className="h-5 w-5" />
            </span>

            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink" title={file.name}>
                    {file.name}
                </p>
                {busy && wait > 0 ? (
                    <p className="mt-0.5 text-[13px] text-warning-ink">Too many requests. Trying again in {wait}s…</p>
                ) : busy ? (
                    <div className="mt-2 flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${file.name}`}>
                            <div className="h-full rounded-full bg-brand-solid transition-[width] duration-200" style={{ width: `${progress}%` }} />
                        </div>
                        <span className="w-9 text-right text-xs tabular-nums text-muted">{progress}%</span>
                    </div>
                ) : status === "error" ? (
                    <p className="mt-0.5 text-[13px] text-danger-ink">{error}</p>
                ) : status === "done" ? (
                    <p className="mt-0.5 text-[13px] text-success-ink">Uploaded. Processing has started.</p>
                ) : (
                    <p className="mt-0.5 text-[13px] text-muted">{formatFileSize(file.size)}</p>
                )}
            </div>

            {status === "done" && job && (
                <Link to={`/jobs/${jobId(job)}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
                    View
                    <ArrowRightIcon className="h-4 w-4" />
                </Link>
            )}
            {status === "done" && !job && <CheckCircleIcon className="h-5 w-5 text-success-ink" />}
            {status === "error" && <AlertIcon className="h-5 w-5 shrink-0 text-danger-ink" />}
            {(status === "ready" || status === "error") && (
                <button type="button" onClick={() => onRemove(item.uid)} aria-label={`Remove ${file.name}`} className="rounded-lg p-1.5 text-faint transition hover:bg-surface-2 hover:text-ink">
                    <XIcon className="h-4 w-4" />
                </button>
            )}
        </li>
    );
}

export default function UploadPage() {
    const [items, setItems] = useState([]);
    const [rejections, setRejections] = useState([]);
    const [running, setRunning] = useState(false);
    const controllerRef = useRef(null);

    // Leaving the page cancels an upload that is still in flight
    useEffect(() => () => controllerRef.current?.abort(), []);

    const patch = useCallback((uid, changes) => setItems((list) => list.map((it) => (it.uid === uid ? { ...it, ...changes } : it))), []);

    const addFiles = (files) => {
        const fresh = files.filter((file) => !items.some((it) => sameFile(it.file, file)));
        const skipped = files.length - fresh.length;
        setRejections(skipped > 0 ? [`${skipped} ${skipped === 1 ? "file was" : "files were"} already in the list and skipped.`] : []);
        setItems((list) => [...list, ...fresh.map(newItem)]);
    };
    const remove = (uid) => setItems((list) => list.filter((it) => it.uid !== uid));
    const clearFinished = () => setItems((list) => list.filter((it) => it.status !== "done"));

    const startUpload = async () => {
        const queue = items.filter((it) => it.status === "ready" || it.status === "error");
        if (!queue.length) return;
        setRunning(true);
        const controller = new AbortController();
        controllerRef.current = controller;

        await runPool(
            queue,
            async (item) => {
                patch(item.uid, { status: "uploading", progress: 0, error: null, wait: 0 });
                let last = 0;
                try {
                    const job = await uploadWithRetry(item.file, {
                        signal: controller.signal,
                        // Update the screen only every 5%, so hundreds of files do not cause hundreds of renders per second
                        onProgress: (percent) => {
                            if (percent - last >= 5 || percent === 100) {
                                last = percent;
                                patch(item.uid, { progress: percent });
                            }
                        },
                        onWait: (seconds) => patch(item.uid, { wait: seconds }),
                    });
                    patch(item.uid, { status: "done", progress: 100, job, wait: 0 });
                } catch (err) {
                    if (controller.signal.aborted) patch(item.uid, { status: "ready", progress: 0, wait: 0 });
                    else patch(item.uid, { status: "error", error: describeUploadError(err), wait: 0 });
                }
            },
            { concurrency: UPLOAD_CONCURRENCY, signal: controller.signal },
        );
        controllerRef.current = null;
        setRunning(false);
    };

    const cancelUpload = () => controllerRef.current?.abort();

    const waiting = items.filter((it) => it.status === "ready" || it.status === "error").length;
    const doneCount = items.filter((it) => it.status === "done").length;
    const failedCount = items.filter((it) => it.status === "error").length;
    const finished = doneCount + failedCount;
    const overall = items.length ? Math.round((finished / items.length) * 100) : 0;

    return (
        <section className="mx-auto max-w-3xl">
            <header>
                <h1 className="text-2xl font-semibold tracking-tight text-ink">Upload invoices</h1>
                <p className="mt-1 text-muted">Add one or more files. Each one is read automatically, and you can review the result when it is ready.</p>
            </header>

            <div className="mt-6">
                <FileDropzone onFiles={addFiles} onRejected={setRejections} disabled={running} />
            </div>

            <ZipUpload />

            {rejections.length > 0 && (
                <div role="alert" className="animate-fade-in mt-4 rounded-xl border border-red-200 bg-danger-soft p-4 text-sm text-danger-ink dark:border-red-400/20">
                    <ul className="space-y-1">
                        {rejections.map((message) => (
                            <li key={message}>{message}</li>
                        ))}
                    </ul>
                </div>
            )}

            {items.length > 0 && (
                <Card padded={false} className="animate-fade-up mt-6 overflow-hidden">
                    <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
                        <h2 className="text-sm font-semibold text-ink">
                            {items.length} {items.length === 1 ? "file" : "files"}
                        </h2>
                        {doneCount > 0 && !running && (
                            <button type="button" onClick={clearFinished} className="text-sm font-medium text-muted hover:text-ink">
                                Clear finished
                            </button>
                        )}
                    </div>
                    {running && (
                        <div className="h-1 bg-line" role="progressbar" aria-label="Overall upload progress" aria-valuenow={overall} aria-valuemin={0} aria-valuemax={100}>
                            <div className="h-full bg-brand-solid transition-[width] duration-300" style={{ width: `${overall}%` }} />
                        </div>
                    )}
                    <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto">
                        {items.map((item) => (
                            <UploadRow key={item.uid} item={item} onRemove={remove} />
                        ))}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-2/50 px-4 py-3 sm:px-5">
                        <p className="text-sm text-muted" aria-live="polite">
                            {doneCount > 0 ? `${doneCount} uploaded` : "Nothing uploaded yet"}
                            {failedCount > 0 && <span className="text-danger-ink"> · {failedCount} failed</span>}
                            {running && ` · ${items.length - finished} left`}
                        </p>
                        <div className="flex gap-2">
                            {doneCount > 0 && !running && (
                                <Link to="/dashboard" className={buttonClass({ variant: "secondary" })}>
                                    Go to dashboard
                                </Link>
                            )}
                            {running && (
                                <Button variant="secondary" onClick={cancelUpload}>
                                    Cancel
                                </Button>
                            )}
                            <Button onClick={startUpload} loading={running} loadingText="Uploading" disabled={waiting === 0}>
                                {failedCount > 0 && waiting === failedCount ? `Retry ${failedCount} failed` : `Upload ${waiting > 0 ? waiting : ""} ${waiting === 1 ? "file" : "files"}`}
                            </Button>
                        </div>
                    </div>
                </Card>
            )}
        </section>
    );
}
