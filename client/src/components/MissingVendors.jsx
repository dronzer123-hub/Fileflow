import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import Button from "./Button.jsx";
import Card from "./Card.jsx";
import { getApiError } from "../api/axiosClient.js";
import { setVendor } from "../api/jobsApi.js";
import { formatCurrency } from "../utils/formatters.js";

function Item({ item, onSaved }) {
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);

    const save = async (value) => {
        setBusy(true);
        try {
            await setVendor(item.id, value.trim());
            toast.success("Vendor saved.");
            await onSaved();
        } catch (err) {
            toast.error(getApiError(err).message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <li className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <div className="min-w-0 flex-1">
                <Link to={`/jobs/${item.id}`} className="block truncate font-medium text-ink underline">{item.originalName}</Link>
                <span className="text-xs text-muted">
                    {item.invoiceNumber ? `No. ${item.invoiceNumber} · ` : ""}{formatCurrency(item.totalAmount, item.currency)}
                </span>
            </div>
            {item.suggestion && (
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => save(item.suggestion)} title="Matched by tax ID">
                    Use “{item.suggestion}”
                </Button>
            )}
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) save(name); }}>
                <input
                    aria-label={`Vendor for ${item.originalName}`}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={200}
                    placeholder="Vendor name"
                    className="h-9 w-48 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-faint"
                />
                <Button type="submit" size="sm" loading={busy} loadingText="Saving" disabled={name.trim().length < 2}>Save</Button>
            </form>
        </li>
    );
}

export default function MissingVendors({ items, count, onSaved }) {
    if (!items?.length) return null;
    return (
        <Card padded={false} className="overflow-hidden">
            <h2 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">Missing vendor ({count})</h2>
            <ul className="max-h-96 divide-y divide-line overflow-auto">
                {items.map((item) => <Item key={item.id} item={item} onSaved={onSaved} />)}
            </ul>
        </Card>
    );
}
