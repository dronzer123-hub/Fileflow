import { useMemo, useState } from "react";
import Button from "./Button.jsx";
import Card from "./Card.jsx";
import LineItemsEditor from "./LineItemsEditor.jsx";
import TextField from "./TextField.jsx";
import { AlertIcon, PlusIcon, TrashIcon } from "./icons.jsx";
import { CORE_FIELDS, EXTRACTION_METHOD_LABELS, EMPTY_VALUE } from "../utils/constants.js";
import { confidenceLevel, formatConfidence, formatCurrency, formatDate, formatDateTime, formatNumber } from "../utils/formatters.js";
import { buildLineItems, buildReviewBody, initialForm, initialItems, itemsChanged, itemsValid, showValue, slugifyKey, validateForm, validationLines, valueTypeFor } from "../utils/reviewForm.js";

/** "98%" with a colour. In the form, low values also tint the input so the reviewer looks there first. */
function ConfidenceChip({ value }) {
    const level = confidenceLevel(value);
    if (!level) return null;
    return (
        <span className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${level.text}`} title={`${level.label} confidence`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {formatConfidence(value)}
        </span>
    );
}
const isLow = (value) => confidenceLevel(value)?.label === "Low";

const inputType = (valueType) => (valueType === "date" ? "date" : valueType === "number" ? "number" : "text");

/* ------------------------------------------------------------------ read-only view */
function formatExtra(f) {
    if (f.valueType === "date") return formatDate(f.parsedValue ?? f.value);
    if (f.valueType === "number") return formatNumber(f.parsedValue ?? f.value);
    return showValue(f.value);
}

// A row whose value was found on the image can be pointed at
function Row({ name, locate, children }) {
    const found = Boolean(locate?.has(name));
    const show = () => locate.show(name);
    return (
        <div
            className={`-mx-2 flex items-baseline justify-between gap-4 rounded-lg px-2 py-3 ${found ? "cursor-pointer hover:bg-surface-2" : ""} ${locate?.active === name ? "bg-brand-soft" : ""}`}
            {...(found ? { role: "button", tabIndex: 0, title: "Show on the invoice", onClick: show, onKeyDown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), show()) } : {})}
        >
            {children}
        </div>
    );
}

function ReadOnly({ result, locate }) {
    const core = {
        invoiceNumber: showValue(result.invoiceNumber),
        invoiceDate: formatDate(result.invoiceDate),
        vendorName: showValue(result.vendorName),
        totalAmount: formatCurrency(result.totalAmount, result.currency),
        currency: showValue(result.currency),
    };
    const extras = result.extraFields ?? [];
    return (
        <dl className="divide-y divide-line">
            {CORE_FIELDS.map((f) => (
                <Row key={f.key} name={f.key} locate={locate}>
                    <dt className="text-sm text-muted">{f.label}</dt>
                    <dd className="flex items-baseline gap-3 text-right text-sm font-medium text-ink">
                        <span className="break-words">{core[f.key]}</span>
                        <ConfidenceChip value={result.fieldConfidence?.[f.key]} />
                    </dd>
                </Row>
            ))}
            {extras.map((f) => (
                <Row key={f.key} name={`extra:${f.key}`} locate={locate}>
                    <dt className="text-sm text-muted">
                        {f.label ?? f.key}
                        {f.edited && <span className="ml-2 rounded-full bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand-ink">edited</span>}
                    </dt>
                    <dd className="flex items-baseline gap-3 text-right text-sm font-medium text-ink">
                        <span className="break-words">{formatExtra(f)}</span>
                        <ConfidenceChip value={f.confidence} />
                    </dd>
                </Row>
            ))}
        </dl>
    );
}

/* ------------------------------------------------------------------ line items */
// For a completed invoice: a table with its own Edit and Save buttons
function CompletedLineItems({ result, saving, onSave, error }) {
    const [rows, setRows] = useState(null); // null = not editing
    const [problem, setProblem] = useState(null);
    if (rows === null) return <LineItems items={result.lineItems} onEdit={() => setRows(initialItems(result))} />;

    const save = () => {
        if (!itemsValid(rows)) return setProblem("Qty, unit price and amount must be numbers.");
        setProblem(null);
        if (!itemsChanged(rows, result)) return setRows(null);
        onSave?.({ fields: {}, lineItems: buildLineItems(rows) });
    };
    return (
        <Card padded={false} className="mt-5 overflow-hidden">
            <h3 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">Line items</h3>
            <LineItemsEditor items={rows} onChange={setRows} />
            {(problem || error) && <p role="alert" className="px-5 text-[13px] text-danger-ink">{problem || error}</p>}
            <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
                <Button variant="ghost" disabled={saving} onClick={() => setRows(null)}>Cancel</Button>
                <Button loading={saving} loadingText="Saving" onClick={save}>Save line items</Button>
            </div>
        </Card>
    );
}

function LineItems({ items = [], onEdit }) {
    if (!items.length && !onEdit) return null;
    const pick = (row, ...keys) => keys.map((k) => row?.[k]).find((v) => v !== undefined && v !== null && v !== "");
    return (
        <Card padded={false} className="mt-5 overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
                <h3 className="text-sm font-semibold text-ink">Line items</h3>
                {onEdit && <Button variant="secondary" size="sm" onClick={onEdit}>Edit line items</Button>}
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                    <thead className="text-xs tracking-wide text-muted uppercase">
                        <tr>
                            <th className="px-5 py-2 font-medium">Description</th>
                            <th className="px-3 py-2 text-right font-medium">Qty</th>
                            <th className="px-3 py-2 text-right font-medium">Unit price</th>
                            <th className="px-5 py-2 text-right font-medium">Amount</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                        {items.map((row, i) => (
                            <tr key={i}>
                                <td className="px-5 py-2.5 text-ink">{showValue(pick(row, "description", "name", "item"))}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{showValue(pick(row, "quantity", "qty"))}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{showValue(pick(row, "unitPrice", "price"))}</td>
                                <td className="px-5 py-2.5 text-right font-medium tabular-nums text-ink">{showValue(pick(row, "amount", "total"))}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Card>
    );
}

/* ------------------------------------------------------------------ the form */
/**
 * Shows the extraction result. `editable` turns it into a review form.
 * onSave(body) receives exactly what PUT /jobs/:id/review expects. `serverErrors` is { fieldName: message }.
 */
export default function ExtractedFieldsForm({ result, editable = false, registry = [], saving = false, onSave, serverErrors = {}, formError = null, locate = null, vendorSuggestion = null }) {
    const [form, setForm] = useState(() => initialForm(result));
    const [items, setItems] = useState(() => initialItems(result));
    const [errors, setErrors] = useState({});
    const [picker, setPicker] = useState("");
    const [customLabel, setCustomLabel] = useState("");

    const warnings = validationLines(result);
    const shownErrors = { ...serverErrors, ...errors };

    const setCore = (key) => (e) => {
        setForm((f) => ({ ...f, core: { ...f.core, [key]: e.target.value } }));
        setErrors((er) => ({ ...er, [key]: undefined }));
    };
    const patchRow = (rowId, changes) => {
        setForm((f) => ({ ...f, extras: f.extras.map((r) => (r.rowId === rowId ? { ...r, ...changes } : r)) }));
        setErrors((er) => ({ ...er, [`extra:${rowId}`]: undefined }));
    };
    const removeRow = (row) =>
        setForm((f) => ({ ...f, extras: row.isNew ? f.extras.filter((r) => r.rowId !== row.rowId) : f.extras.map((r) => (r.rowId === row.rowId ? { ...r, removed: true } : r)) }));

    // Known fields not already on the form (a removed one may be added back by undoing the removal instead)
    const available = useMemo(() => {
        const used = new Set(form.extras.map((r) => r.key));
        return registry.filter((d) => d?.key && !used.has(d.key));
    }, [registry, form.extras]);

    const addRow = () => {
        if (picker === "__custom__") {
            const label = customLabel.trim();
            const key = slugifyKey(label);
            if (!key) return setErrors((er) => ({ ...er, add: "Enter a name for the field." }));
            if (form.extras.some((r) => r.key === key)) return setErrors((er) => ({ ...er, add: "That field is already on the form." }));
            setForm((f) => ({ ...f, extras: [...f.extras, { rowId: `n${Date.now()}`, key, label, value: "", original: "", valueType: "text", confidence: undefined, edited: false, isNew: true, removed: false }] }));
            setCustomLabel("");
        } else {
            const def = available.find((d) => d.key === picker);
            if (!def) return;
            setForm((f) => ({ ...f, extras: [...f.extras, { rowId: `n${Date.now()}`, key: def.key, label: def.displayLabel ?? def.key, value: "", original: "", valueType: valueTypeFor(def.dataType), confidence: undefined, edited: false, isNew: true, removed: false }] }));
        }
        setPicker("");
        setErrors((er) => ({ ...er, add: undefined }));
    };

    const submit = (event) => {
        event.preventDefault();
        const found = validateForm(form);
        if (!itemsValid(items)) found.lineItems = "Qty, unit price and amount must be numbers.";
        setErrors(found);
        if (Object.keys(found).length) {
            // Move the keyboard to the first problem
            const first = Object.keys(found)[0];
            document.querySelector(`[data-field="${first}"]`)?.focus();
            return;
        }
        onSave?.({ ...buildReviewBody(form), ...(itemsChanged(items, result) && { lineItems: buildLineItems(items) }) });
    };

    const header = (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            {result.extractionMethod && <span>Read by: <span className="font-medium text-ink-2">{EXTRACTION_METHOD_LABELS[result.extractionMethod] ?? result.extractionMethod}</span></span>}
            {result.confidence !== undefined && result.confidence !== null && <span>Overall confidence: <ConfidenceChip value={result.confidence} /></span>}
            {result.reviewedAt && <span>Reviewed {formatDateTime(result.reviewedAt)}</span>}
        </div>
    );

    const warningBox = warnings.length > 0 && (
        <div role="note" className="mb-4 flex gap-3 rounded-xl border border-amber-200 bg-warning-soft p-3.5 text-sm dark:border-amber-400/20">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-warning-ink" />
            <div className="min-w-0">
                <p className="font-medium text-warning-ink">{editable ? "Please check these items" : "The checks found these issues"}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-2">
                    {warnings.map((w) => (
                        <li key={w}>{w}</li>
                    ))}
                </ul>
            </div>
        </div>
    );

    if (!editable) {
        return (
            <div>
                <Card>
                    {header}
                    {warningBox}
                    <ReadOnly result={result} locate={locate} />
                </Card>
                <CompletedLineItems result={result} saving={saving} onSave={onSave} error={formError} />
            </div>
        );
    }

    const conf = result.fieldConfidence ?? {};
    return (
        <form onSubmit={submit} noValidate>
            <Card>
                {header}
                {warningBox}
                {formError && (
                    <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-danger-soft px-3.5 py-3 text-sm text-danger-ink dark:border-red-400/20">
                        {formError}
                    </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                    {CORE_FIELDS.map((f) => (
                        <TextField
                            key={f.key}
                            onFocus={() => locate?.show(f.key)}
                            data-field={f.key}
                            className={f.key === "vendorName" ? "sm:col-span-2" : ""}
                            label={f.label}
                            type={f.type === "date" ? "date" : f.type === "currency" ? "number" : "text"}
                            step={f.type === "currency" ? "any" : undefined}
                            inputMode={f.type === "currency" ? "decimal" : undefined}
                            maxLength={f.key === "currency" ? 3 : undefined}
                            value={form.core[f.key]}
                            onChange={setCore(f.key)}
                            error={shownErrors[f.key]}
                            warn={isLow(conf[f.key])}
                            hint={isLow(conf[f.key]) && !shownErrors[f.key] ? "Low confidence: please check this value." : undefined}
                            labelAction={<ConfidenceChip value={conf[f.key]} />}
                            required={false}
                        />
                    ))}
                </div>
                {vendorSuggestion && !form.core.vendorName && (
                    <p className="mt-2 text-[13px] text-muted">
                        Same tax ID as an earlier invoice:{" "}
                        <button type="button" className="font-medium text-brand hover:underline" onClick={() => setForm((f) => ({ ...f, core: { ...f.core, vendorName: vendorSuggestion } }))}>
                            use “{vendorSuggestion}”
                        </button>
                    </p>
                )}

                <div className="mt-7 border-t border-line pt-5">
                    <h3 className="text-sm font-semibold text-ink">Extra fields</h3>
                    <p className="mt-0.5 text-[13px] text-muted">Other values found on the invoice. Edit, remove, or add something that was missed.</p>

                    <ul className="mt-4 space-y-3">
                        {form.extras.length === 0 && <li className="text-sm text-muted">No extra fields.</li>}
                        {form.extras.map((row) =>
                            row.removed ? (
                                <li key={row.rowId} className="flex items-center justify-between rounded-lg bg-surface-2 px-3.5 py-2.5 text-sm text-muted">
                                    <span className="line-through">{row.label}</span>
                                    <button type="button" onClick={() => patchRow(row.rowId, { removed: false })} className="font-medium text-brand hover:underline">
                                        Undo
                                    </button>
                                </li>
                            ) : (
                                <li key={row.rowId} className="flex items-start gap-2">
                                    <TextField
                                        onFocus={() => locate?.show(`extra:${row.key}`)}
                                        data-field={`extra:${row.rowId}`}
                                        className="min-w-0 flex-1"
                                        label={row.label}
                                        type={inputType(row.valueType)}
                                        step={row.valueType === "number" ? "any" : undefined}
                                        value={row.value}
                                        onChange={(e) => patchRow(row.rowId, { value: e.target.value })}
                                        error={shownErrors[`extra:${row.rowId}`]}
                                        warn={!row.isNew && isLow(row.confidence)}
                                        labelAction={row.isNew ? <span className="text-xs font-medium text-brand">New</span> : <ConfidenceChip value={row.confidence} />}
                                    />
                                    <button type="button" onClick={() => removeRow(row)} aria-label={`Remove ${row.label}`} className="mt-[1.9rem] inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-lg text-faint transition hover:bg-danger-soft hover:text-danger-ink">
                                        <TrashIcon className="h-[18px] w-[18px]" />
                                    </button>
                                </li>
                            ),
                        )}
                    </ul>

                    <div className="mt-4 flex flex-wrap items-start gap-2">
                        <select
                            aria-label="Choose a field to add"
                            value={picker}
                            onChange={(e) => setPicker(e.target.value)}
                            className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink-2 shadow-sm focus:border-brand-solid focus:ring-4 focus:ring-[var(--ring)] focus:outline-none sm:max-w-xs"
                        >
                            <option value="">Add a field…</option>
                            {available.map((d) => (
                                <option key={d.key} value={d.key}>
                                    {d.displayLabel ?? d.key}
                                </option>
                            ))}
                            <option value="__custom__">Custom field…</option>
                        </select>
                        {picker === "__custom__" && (
                            <input
                                aria-label="Name of the new field"
                                value={customLabel}
                                onChange={(e) => setCustomLabel(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        addRow();
                                    }
                                }}
                                placeholder="e.g. PO number"
                                className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-faint focus:border-brand-solid focus:ring-4 focus:ring-[var(--ring)] focus:outline-none sm:max-w-[14rem]"
                            />
                        )}
                        <Button variant="secondary" onClick={addRow} disabled={!picker}>
                            <PlusIcon className="h-4 w-4" />
                            Add
                        </Button>
                    </div>
                    {shownErrors.add && <p className="mt-1.5 text-[13px] text-danger-ink">{shownErrors.add}</p>}
                </div>

                <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                    <p className="text-[13px] text-muted">Saving marks this job as completed.</p>
                    <div className="flex gap-2">
                        <Button
                            variant="ghost"
                            disabled={saving}
                            onClick={() => {
                                setForm(initialForm(result));
                                setItems(initialItems(result));
                                setErrors({});
                            }}
                        >
                            Reset
                        </Button>
                        <Button type="submit" loading={saving} loadingText="Saving">
                            Save review
                        </Button>
                    </div>
                </div>
            </Card>
            <Card padded={false} className="mt-5 overflow-hidden">
                <h3 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">Line items</h3>
                <LineItemsEditor items={items} onChange={setItems} />
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
                    <p className={`text-[13px] ${shownErrors.lineItems ? "text-danger-ink" : "text-muted"}`}>{shownErrors.lineItems ?? "Line item changes are saved with the review."}</p>
                    <Button type="submit" loading={saving} loadingText="Saving">Save review</Button>
                </div>
            </Card>
        </form>
    );
}

export { EMPTY_VALUE };
