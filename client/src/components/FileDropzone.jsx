import { useDropzone } from "react-dropzone";
import { ACCEPTED_FILE_LABEL, ACCEPTED_FILE_TYPES, MAX_FILE_SIZE_BYTES, MAX_FILE_SIZE_MB } from "../utils/constants.js";
import { MAX_FILES_PER_DROP } from "../utils/uploadQueue.js";
import { describeRejection } from "../utils/uploadMessages.js";
import { UploadIcon } from "./icons.jsx";

/** The big drag-and-drop area. Calls onFiles(accepted) and onRejected(messages[]). Click or press Enter to browse. */
export default function FileDropzone({ onFiles, onRejected, disabled = false, maxFiles = MAX_FILES_PER_DROP }) {
    const { getRootProps, getInputProps, isDragActive, isDragReject, open } = useDropzone({
        accept: ACCEPTED_FILE_TYPES,
        maxSize: MAX_FILE_SIZE_BYTES,
        maxFiles,
        multiple: true,
        disabled,
        noClick: true, // the button opens the picker, so keyboard users get a real control
        noKeyboard: true,
        onDropAccepted: (files) => onFiles(files),
        onDropRejected: (rejections) => onRejected?.(rejections.map(describeRejection)),
    });

    const tone = isDragReject
        ? "border-red-400 bg-danger-soft"
        : isDragActive
          ? "border-brand-solid bg-brand-soft scale-[1.01]"
          : "border-line-strong bg-surface hover:border-brand-solid/60 hover:bg-surface-2";

    return (
        <div
            {...getRootProps()}
            onClick={disabled ? undefined : open}
            className={`group flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition duration-200 ${tone} ${disabled ? "opacity-60" : "cursor-pointer"}`}
        >
            <input {...getInputProps()} aria-label="Choose files to upload" />
            <span
                className={`inline-flex h-14 w-14 items-center justify-center rounded-2xl transition duration-200 ${
                    isDragActive ? "bg-brand-solid text-white" : "bg-brand-soft text-brand group-hover:scale-105"
                }`}
            >
                <UploadIcon className="h-7 w-7" />
            </span>
            <p className="mt-5 text-lg font-semibold tracking-tight text-ink">
                {isDragReject ? "This file type is not supported" : isDragActive ? "Drop to add the files" : "Drag invoices here"}
            </p>
            <p className="mt-1.5 text-sm text-muted">
                or{" "}
                <button
                    type="button"
                    disabled={disabled}
                    onClick={(e) => {
                        e.stopPropagation();
                        open();
                    }}
                    className="rounded font-medium text-brand underline-offset-2 hover:underline"
                >
                    browse your computer
                </button>
            </p>
            <p className="mt-4 text-xs text-faint">
                {ACCEPTED_FILE_LABEL} · up to {MAX_FILE_SIZE_MB} MB each
            </p>
        </div>
    );
}
