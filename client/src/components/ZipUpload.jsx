import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import Button from "./Button.jsx";
import { getApiError } from "../api/axiosClient.js";
import { uploadZip } from "../api/jobsApi.js";
import { formatFileSize } from "../utils/formatters.js";

/** For thousands of files: upload one .zip and let the server unpack and queue everything. */
export default function ZipUpload() {
    const inputRef = useRef(null);
    const [state, setState] = useState({ phase: "idle", progress: 0, result: null, error: null, name: "" });

    const choose = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setState({ phase: "uploading", progress: 0, result: null, error: null, name: `${file.name} (${formatFileSize(file.size)})` });
        try {
            const result = await uploadZip(file, { onProgress: (progress) => setState((s) => ({ ...s, progress })) });
            setState((s) => ({ ...s, phase: "done", result }));
        } catch (error) {
            setState((s) => ({ ...s, phase: "error", error: getApiError(error).message }));
        }
    };

    const { phase, progress, result, error, name } = state;
    const busy = phase === "uploading";

    return (
        <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-sm font-semibold text-ink">Have hundreds or thousands of files?</h2>
                    <p className="mt-0.5 text-[13px] text-muted">Put them in one .zip (PDF, PNG, JPG or CSV inside). We unpack it and process every file.</p>
                </div>
                <input ref={inputRef} type="file" accept=".zip,application/zip" className="hidden" onChange={choose} aria-label="Choose a ZIP file" />
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
                    {busy ? `Uploading ${progress}%` : "Upload a ZIP"}
                </Button>
            </div>

            {busy && (
                <div className="mt-3">
                    <p className="truncate text-[13px] text-muted">{name}</p>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Uploading ZIP">
                        <div className="h-full rounded-full bg-brand-solid transition-[width] duration-200" style={{ width: `${progress}%` }} />
                    </div>
                    {progress === 100 && <p className="mt-1.5 text-[13px] text-muted">Unpacking and queuing files…</p>}
                </div>
            )}

            {phase === "done" && result && (
                <div role="status" className="animate-fade-in mt-3 text-sm text-success-ink">
                    {result.acceptedCount} {result.acceptedCount === 1 ? "file was" : "files were"} queued
                    {result.rejectedCount > 0 ? `, ${result.rejectedCount} skipped` : ""}.{" "}
                    <Link to="/dashboard" className="font-medium underline underline-offset-2">Watch progress on the dashboard</Link>
                    {result.rejected?.length > 0 && (
                        <details className="mt-2 text-[13px] text-muted">
                            <summary className="cursor-pointer">Why were some skipped?</summary>
                            <ul className="mt-1 max-h-40 space-y-0.5 overflow-auto">
                                {result.rejected.slice(0, 50).map((r, i) => (
                                    <li key={i}>{r.name}: {r.reason}</li>
                                ))}
                            </ul>
                        </details>
                    )}
                </div>
            )}
            {phase === "error" && (
                <p role="alert" className="animate-fade-in mt-3 text-sm text-danger-ink">{error}</p>
            )}
        </div>
    );
}
