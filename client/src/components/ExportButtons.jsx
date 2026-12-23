import { useRef, useState } from "react";
import Button from "./Button.jsx";
import { DownloadIcon } from "./icons.jsx";
import { getApiError } from "../api/axiosClient.js";
import { exportJobs, saveBlob } from "../api/jobsApi.js";
import { PERIOD_OPTIONS } from "../utils/constants.js";
import { periodRange } from "../utils/periods.js";

const FORMATS = [
    { format: "xlsx", label: "Download Excel" },
    { format: "csv", label: "Download CSV" },
];

const DEFAULTS = {
    dateField: "invoiceDate",
    period: "all",
    from: "",
    to: "",
    minAmount: "",
    maxAmount: "",
    include: "",
    orderBy: "uploaded",
    skipDuplicates: false,
};

const inputClass =
    "h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm focus:border-brand-solid focus:ring-4 focus:ring-[var(--ring)] focus:outline-none";

function Field({ label, children }) {
    return (
        <label className="block text-sm font-medium text-ink-2">
            <span className="mb-1 block">{label}</span>
            {children}
        </label>
    );
}

/** The "Export" button and its options dialog. The dashboard's search and filters apply as well. */
export default function ExportButtons({ filters }) {
    const dialog = useRef(null);
    const [options, setOptions] = useState(DEFAULTS);
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState(""); // shown in the dialog: a toast would sit behind a modal dialog

    const set = (name) => (event) => {
        const { type, checked, value } = event.target;
        setError("");
        setOptions((o) => ({ ...o, [name]: type === "checkbox" ? checked : value }));
    };

    const needsFrom = options.period === "after" || options.period === "between";
    const needsTo = options.period === "before" || options.period === "between";

    const run = async (format) => {
        const { period, from, to, include, ...rest } = options;
        if ((needsFrom && !from) || (needsTo && !to)) return setError("Pick the date first.");

        setError("");
        setBusy(format);
        try {
            const { blob, filename } = await exportJobs({
                ...filters,
                ...rest,
                ...periodRange(period, { from, to }),
                status: include || filters.status,
                tzOffset: new Date().getTimezoneOffset(),
                format,
            });
            saveBlob(blob, filename);
            dialog.current?.close();
        } catch (failure) {
            setError(getApiError(failure).message);
        } finally {
            setBusy(null);
        }
    };

    return (
        <>
            <Button variant="secondary" onClick={() => {
                setError("");
                dialog.current?.showModal();
            }}>
                <DownloadIcon className="h-4 w-4" />
                Export
            </Button>

            <dialog ref={dialog} aria-labelledby="export-title" className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink shadow-card backdrop:bg-black/50 sm:p-6">
                <h2 id="export-title" className="text-lg font-semibold">Export invoices</h2>
                <p className="mt-1 text-sm text-muted">Your dashboard search and filters apply too.</p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <Field label="Dates">
                        <select value={options.period} onChange={set("period")} className={inputClass}>
                            {PERIOD_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Date means">
                        <select value={options.dateField} onChange={set("dateField")} className={inputClass} disabled={options.period === "all"}>
                            <option value="invoiceDate">Invoice date</option>
                            <option value="uploadDate">Upload date</option>
                        </select>
                    </Field>

                    {needsFrom && (
                        <Field label="From">
                            <input type="date" value={options.from} onChange={set("from")} className={inputClass} />
                        </Field>
                    )}
                    {needsTo && (
                        <Field label="To">
                            <input type="date" value={options.to} onChange={set("to")} className={inputClass} />
                        </Field>
                    )}
                    {options.period !== "all" && options.dateField === "invoiceDate" && (
                        <p className="text-xs text-muted sm:col-span-2">Invoices where no date could be read are left out.</p>
                    )}

                    <Field label="Minimum total">
                        <input type="number" min="0" step="any" value={options.minAmount} onChange={set("minAmount")} placeholder="Any" className={inputClass} />
                    </Field>
                    <Field label="Maximum total">
                        <input type="number" min="0" step="any" value={options.maxAmount} onChange={set("maxAmount")} placeholder="Any" className={inputClass} />
                    </Field>

                    <Field label="Include">
                        <select value={options.include} onChange={set("include")} className={inputClass}>
                            <option value="">{filters.status ? "Dashboard status filter" : "All finished invoices"}</option>
                            <option value="completed">Completed only</option>
                            <option value="needs_review">Needs review only</option>
                        </select>
                    </Field>
                    <Field label="Order rows by">
                        <select value={options.orderBy} onChange={set("orderBy")} className={inputClass}>
                            <option value="uploaded">Upload time (as on dashboard)</option>
                            <option value="invoiceDate">Invoice date</option>
                            <option value="vendor">Vendor name</option>
                            <option value="amount">Total, largest first</option>
                        </select>
                    </Field>

                    <label className="flex items-center gap-2 text-sm text-ink-2 sm:col-span-2">
                        <input type="checkbox" checked={options.skipDuplicates} onChange={set("skipDuplicates")} className="h-4 w-4" />
                        Skip duplicate copies (keep the first upload)
                    </label>
                </div>

                {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600 dark:text-red-400">{error}</p>}

                <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" onClick={() => setOptions(DEFAULTS)}>Reset</Button>
                    <Button variant="ghost" onClick={() => dialog.current?.close()}>Close</Button>
                    {FORMATS.map(({ format, label }) => (
                        <Button key={format} onClick={() => run(format)} loading={busy === format} loadingText="Exporting" disabled={busy !== null}>
                            {label}
                        </Button>
                    ))}
                </div>
            </dialog>
        </>
    );
}
