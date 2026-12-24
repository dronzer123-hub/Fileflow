import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Button from "./Button.jsx";
import { nextForReview } from "../api/jobsApi.js";

/** How many invoices are waiting for review, with a button to skip to the next one. */
export default function ReviewQueueBar({ jobId }) {
    const navigate = useNavigate();
    const [queue, setQueue] = useState(null);

    useEffect(() => {
        let cancelled = false;
        nextForReview(jobId)
            .then((data) => !cancelled && setQueue(data))
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [jobId]);

    if (!queue?.id) return null;
    return (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-2.5">
            <p className="text-sm text-ink-2">{queue.waiting} invoices are waiting for review.</p>
            <Button variant="secondary" size="sm" onClick={() => navigate(`/jobs/${queue.id}`)}>
                Skip to next
            </Button>
        </div>
    );
}
