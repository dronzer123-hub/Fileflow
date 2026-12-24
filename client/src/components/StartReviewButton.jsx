import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import Button from "./Button.jsx";
import { getApiError } from "../api/axiosClient.js";
import { nextForReview } from "../api/jobsApi.js";

/** Opens the oldest invoice that needs review; saving it moves on to the next. */
export default function StartReviewButton({ count }) {
    const navigate = useNavigate();
    if (!count) return null;

    const start = async () => {
        try {
            const { id } = await nextForReview();
            if (id) navigate(`/jobs/${id}`);
        } catch (error) {
            toast.error(getApiError(error).message);
        }
    };

    return (
        <Button variant="secondary" onClick={start}>
            Review {count}
        </Button>
    );
}
