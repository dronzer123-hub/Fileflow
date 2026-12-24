import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Card from "../components/Card.jsx";
import MissingVendors from "../components/MissingVendors.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import Spinner from "../components/Spinner.jsx";
import { getApiError } from "../api/axiosClient.js";
import { getInsights } from "../api/jobsApi.js";
import { formatCurrency, formatDate } from "../utils/formatters.js";

const GROUPS = [
    { key: "overdue", title: "Overdue", tone: "text-red-600 dark:text-red-400" },
    { key: "dueSoon", title: "Due in the next 7 days", tone: "text-amber-600 dark:text-amber-400" },
    { key: "later", title: "Due later", tone: "text-ink" },
];

const localToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

function Table({ title, head, rows }) {
    return (
        <Card padded={false} className="overflow-hidden">
            <h2 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">{title}</h2>
            <div className="max-h-96 overflow-auto">
                <table className="w-full text-left text-sm">
                    <thead className="text-xs text-muted uppercase">
                        <tr>
                            {head.map((h, i) => (
                                <th key={h} className={`px-5 py-2 font-medium ${i ? "text-right" : ""}`}>{h}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                        {rows.map(({ key, cells }) => (
                            <tr key={key}>
                                {cells.map((c, i) => (
                                    <td key={i} className={`px-5 py-2.5 text-ink ${i ? "text-right tabular-nums" : ""}`}>{c}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
                {rows.length === 0 && <p className="px-5 py-4 text-sm text-muted">Nothing to show yet.</p>}
            </div>
        </Card>
    );
}

/** Payments due, and spending by month and vendor. */
export default function InsightsPage() {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);

    const load = useCallback(
        () =>
            getInsights(localToday())
                .then((d) => {
                    setData(d);
                    setError(null);
                })
                .catch((e) => setError(getApiError(e).message)),
        [],
    );
    useEffect(() => {
        load();
    }, [load]);

    if (error) return <ErrorBanner title="Could not load the insights" message={error} onRetry={load} />;
    if (!data) return <Spinner fullPage label="Adding up" />;

    return (
        <section className="space-y-8">
            <header>
                <h1 className="text-2xl font-semibold tracking-tight text-ink">Insights</h1>
                <p className="mt-1 text-muted">
                    Completed invoices only, with duplicate copies counted once.
                    {data.awaitingReview > 0 && ` Not included: ${data.awaitingReview} waiting for review.`}
                </p>
            </header>

            <MissingVendors items={data.missingVendor} count={data.missingVendorCount} onSaved={load} />

            <div className="space-y-3">
                <h2 className="text-base font-semibold text-ink">Unpaid invoices by due date</h2>
                <div className="grid gap-4 lg:grid-cols-3">
                    {GROUPS.map((g) => (
                        <Card key={g.key}>
                            <h3 className={`text-sm font-semibold ${g.tone}`}>
                                {g.title} ({data.counts[g.key]})
                            </h3>
                            <ul className="mt-2 max-h-80 divide-y divide-line overflow-auto">
                                {data.payments[g.key].map((item) => (
                                    <li key={item.id}>
                                        <Link to={`/jobs/${item.id}`} className="flex justify-between gap-3 py-2 text-sm hover:underline">
                                            <span className="min-w-0">
                                                <span className="block truncate font-medium text-ink">{item.vendorName ?? item.originalName}</span>
                                                <span className="block text-xs text-muted">
                                                    Due {formatDate(item.dueDate)}
                                                </span>
                                            </span>
                                            <span className="shrink-0 tabular-nums text-ink">{formatCurrency(item.totalAmount, item.currency)}</span>
                                        </Link>
                                    </li>
                                ))}
                                {data.payments[g.key].length === 0 && <li className="py-2 text-sm text-muted">None.</li>}
                            </ul>
                        </Card>
                    ))}
                </div>
                {data.counts.noDueDate > 0 && <p className="text-[13px] text-muted">{data.counts.noDueDate} unpaid invoices have no readable due date and are not listed.</p>}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                <Table
                    title="Spending by month (invoice date)"
                    head={["Month", "Invoices", "Total"]}
                    rows={data.byMonth.map((m) => ({ key: `${m.month}${m.currency}`, cells: [monthName(m.month), m.count, formatCurrency(m.total, m.currency)] }))}
                />
                <Table
                    title="Spending by vendor"
                    head={["Vendor", "Invoices", "Total"]}
                    rows={data.byVendor.map((v, i) => ({ key: i, cells: [v.vendor, v.count, formatCurrency(v.total, v.currency)] }))}
                />
            </div>
        </section>
    );
}
