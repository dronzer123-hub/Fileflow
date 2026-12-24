import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import AuthLayout from "../components/AuthLayout.jsx";
import Button from "../components/Button.jsx";
import TextField from "../components/TextField.jsx";
import { LockIcon } from "../components/icons.jsx";
import { getApiError } from "../api/axiosClient.js";
import { resetPassword } from "../api/authApi.js";
import { useAuth } from "../context/AuthContext.jsx";

export default function ResetPasswordPage() {
    const token = useLocation().hash.slice(1);
    const navigate = useNavigate();
    const { logout, isAuthenticated } = useAuth();
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        if (password !== confirm) return setError("The two passwords do not match.");
        setBusy(true);
        setError(null);
        try {
            const message = await resetPassword(token, password);
            if (isAuthenticated) await logout();
            toast.success(message);
            navigate("/login", { replace: true });
        } catch (err) {
            const apiError = getApiError(err);
            setError(apiError.fieldErrors.password ?? apiError.fieldErrors.token ?? apiError.message);
            setBusy(false);
        }
    };

    return (
        <AuthLayout title="Choose a new password" subtitle="At least 8 characters, with a capital letter, a small letter and a number." footer={<Link to="/forgot-password" className="font-medium text-brand hover:underline">Ask for a new link</Link>}>
            <form onSubmit={submit} noValidate className="space-y-5">
                <TextField label="New password" type="password" icon={LockIcon} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
                <TextField label="Confirm password" type="password" icon={LockIcon} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={error} />
                <Button type="submit" size="lg" full loading={busy} loadingText="Saving">Change password</Button>
            </form>
        </AuthLayout>
    );
}
