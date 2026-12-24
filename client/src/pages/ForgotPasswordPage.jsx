import { useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import Button from "../components/Button.jsx";
import TextField from "../components/TextField.jsx";
import { MailIcon } from "../components/icons.jsx";
import { getApiError } from "../api/axiosClient.js";
import { forgotPassword } from "../api/authApi.js";

export default function ForgotPasswordPage() {
    const [email, setEmail] = useState("");
    const [sent, setSent] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
            setSent(await forgotPassword(email));
        } catch (err) {
            const apiError = getApiError(err);
            setError(apiError.fieldErrors.email ?? apiError.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <AuthLayout title="Forgot your password?" subtitle="We will email you a link to choose a new one." footer={<Link to="/login" className="font-medium text-brand hover:underline">Back to log in</Link>}>
            {sent ? (
                <p role="status" className="text-sm text-ink">{sent} Check your spam folder too.</p>
            ) : (
                <form onSubmit={submit} noValidate className="space-y-5">
                    <TextField label="Email" type="email" icon={MailIcon} autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
                    <Button type="submit" size="lg" full loading={busy} loadingText="Sending">Send reset link</Button>
                </form>
            )}
        </AuthLayout>
    );
}
