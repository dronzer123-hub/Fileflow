import { useEffect, useState } from "react";
import { downloadFile, saveBlob } from "../api/jobsApi.js";
import { getApiError } from "../api/axiosClient.js";
import Button from "./Button.jsx";
import ErrorBanner from "./ErrorBanner.jsx";
import { DownloadIcon, FileIcon } from "./icons.jsx";

const kindOf = (blob, name = "") => {
    const type = (blob?.type || "").toLowerCase();
    const ext = name.split(".").pop().toLowerCase();
    if (type === "application/pdf" || ext === "pdf") return { kind: "pdf", mime: "application/pdf" };
    if (type.startsWith("image/") || ["png", "jpg", "jpeg"].includes(ext)) return { kind: "image", mime: type.startsWith("image/") ? type : ext === "png" ? "image/png" : "image/jpeg" };
    return { kind: "other", mime: type };
};

/**
 * Shows the original file. It is fetched through the API (the auth header is needed), turned into a temporary
 * object URL, and that URL is released when the component goes away or the job changes.
 */
export default function FilePreview({ jobId, fileName }) {
    const [state, setState] = useState({ status: "loading", url: null, kind: null, blob: null, filename: null, error: null });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        let objectUrl = null;
        downloadFile(jobId)
            .then(({ blob, filename }) => {
                if (cancelled) return;
                const { kind, mime } = kindOf(blob, filename || fileName);
                // Give the blob its real type so the browser's PDF viewer / image decoder accepts it
                const typed = mime && blob.type !== mime ? new Blob([blob], { type: mime }) : blob;
                objectUrl = kind === "other" ? null : URL.createObjectURL(typed);
                setState({ status: "ready", url: objectUrl, kind, blob: typed, filename, error: null });
            })
            .catch((err) => {
                if (!cancelled) setState({ status: "error", url: null, kind: null, blob: null, filename: null, error: getApiError(err).message });
            });

        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [jobId, fileName, attempt]);

    const frame = "h-[28rem] w-full rounded-xl border border-line bg-surface-2 lg:h-[calc(100vh-14rem)] lg:min-h-[32rem]";

    if (state.status === "loading") {
        return (
            <div role="status" aria-label="Loading preview" className={`${frame} flex items-center justify-center`}>
                <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-line-strong border-t-brand-solid" />
            </div>
        );
    }
    if (state.status === "error") {
        return <ErrorBanner title="Could not load the file" message={state.error} onRetry={() => {
                    setState({ status: "loading", url: null, kind: null, blob: null, filename: null, error: null });
                    setAttempt((n) => n + 1);
                }} />;
    }
    if (state.kind === "pdf") {
        return <iframe title={`Preview of ${fileName ?? "file"}`} src={state.url} className={frame} />;
    }
    if (state.kind === "image") {
        return (
            <div className={`${frame} flex items-center justify-center overflow-auto p-2`}>
                <img src={state.url} alt={`Preview of ${fileName ?? "file"}`} className="max-h-full max-w-full rounded-lg object-contain" />
            </div>
        );
    }
    return (
        <div className={`${frame} flex flex-col items-center justify-center gap-3 px-6 text-center`}>
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-surface text-muted shadow-card">
                <FileIcon className="h-6 w-6" />
            </span>
            <p className="text-sm text-muted">This file type cannot be previewed here.</p>
            <Button variant="secondary" onClick={() => saveBlob(state.blob, state.filename ?? fileName ?? "file")}>
                <DownloadIcon className="h-4 w-4" />
                Download file
            </Button>
        </div>
    );
}
