import Button from "./Button.jsx";
import { PlusIcon, TrashIcon } from "./icons.jsx";

const COLUMNS = [
    { key: "description", label: "Description", width: "" },
    { key: "quantity", label: "Qty", width: "w-20" },
    { key: "unitPrice", label: "Unit price", width: "w-28" },
    { key: "amount", label: "Amount", width: "w-28" },
];
const input = "w-full rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink focus:border-brand-solid focus:ring-4 focus:ring-[var(--ring)] focus:outline-none";
const invalid = (key, value) => key !== "description" && Number.isNaN(Number(String(value).replace(/,/g, "")));

/** The line item table with every cell editable. The parent holds the rows. */
export default function LineItemsEditor({ items, onChange }) {
    const patch = (rowId, changes) => onChange(items.map((item) => (item.rowId === rowId ? { ...item, ...changes } : item)));
    const add = () => onChange([...items, { rowId: `n${Date.now()}`, description: "", quantity: "", unitPrice: "", amount: "" }]);

    return (
        <>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] text-left text-sm">
                    <thead className="text-xs text-muted">
                        <tr>
                            {COLUMNS.map((c) => (
                                <th key={c.key} className={`px-2 py-2 font-medium first:pl-5 ${c.width}`}>{c.label}</th>
                            ))}
                            <th className="w-12"><span className="sr-only">Remove</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item, i) => (
                            <tr key={item.rowId} className="align-top">
                                {COLUMNS.map((c) => (
                                    <td key={c.key} className="px-2 py-1.5 first:pl-5">
                                        {c.key === "description" ? (
                                            <textarea rows={2} maxLength={300} aria-label={`${c.label}, row ${i + 1}`} className={`${input} field-sizing-content min-h-14 resize-y`} value={item[c.key]} onChange={(e) => patch(item.rowId, { [c.key]: e.target.value })} />
                                        ) : (
                                            <input inputMode="decimal" aria-label={`${c.label}, row ${i + 1}`} aria-invalid={invalid(c.key, item[c.key])} className={`${input} text-right tabular-nums aria-[invalid=true]:border-red-500`} value={item[c.key]} onChange={(e) => patch(item.rowId, { [c.key]: e.target.value })} />
                                        )}
                                    </td>
                                ))}
                                <td className="py-1.5 pr-3">
                                    <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => onChange(items.filter((r) => r.rowId !== item.rowId))} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-faint hover:bg-danger-soft hover:text-danger-ink">
                                        <TrashIcon className="h-4 w-4" />
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="px-5 py-3">
                <Button variant="secondary" size="sm" onClick={add}>
                    <PlusIcon className="h-4 w-4" />
                    Add row
                </Button>
            </div>
        </>
    );
}
