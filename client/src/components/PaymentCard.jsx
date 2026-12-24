import { useState } from "react";
import toast from "react-hot-toast";
import Button from "./Button.jsx";
import Card from "./Card.jsx";
import { getApiError } from "../api/axiosClient.js";
import { setPaid } from "../api/jobsApi.js";
import { formatDate, formatDateTime } from "../utils/formatters.js";

/** Due date and paid / unpaid. */
export default function PaymentCard({ job, result, onChange }) {
    const [busy, setBusy] = useState(false);
    const due = result.extraFields?.find((e) => e.key === "due_date")?.parsedValue;

    const toggle = async () => {
        setBusy(true);
        try {
            await setPaid(job.id, !job.paidAt);
            await onChange();
        } catch (error) {
            toast.error(getApiError(error).message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <p className="text-sm font-semibold text-ink">{job.paidAt ? "Paid" : "Not paid"}</p>
                <p className="text-[13px] text-muted">
                    {job.paidAt ? `Marked ${formatDateTime(job.paidAt)}` : typeof due === "string" ? `Due ${formatDate(due)}` : "No due date was read."}
                </p>
            </div>
            <Button variant="secondary" size="sm" onClick={toggle} loading={busy} loadingText="Saving">
                {job.paidAt ? "Mark as not paid" : "Mark as paid"}
            </Button>
        </Card>
    );
}
