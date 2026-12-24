import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import GoogleButton from "../components/GoogleButton.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import Button from "../components/Button.jsx";
import TextField from "../components/TextField.jsx";
import { AlertIcon, LockIcon, MailIcon } from "../components/icons.jsx";
import { getApiError } from "../api/axiosClient.js";
import { useAuth } from "../context/AuthContext.jsx";
import { validateLogin } from "../utils/validators.js";

export default function LoginPage() {
    const { login, sessionError, completeOAuth } = useAuth();
    const [values, setValues] = useState({ email: "", password: "" });
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const refs = { email: useRef(null), password: useRef(null) };

    const oauth = useSearchParams()[0].get("oauth");
    useEffect(() => {
        if (oauth === "success") completeOAuth().catch(() => setFormError("Google sign-in did not complete. Please try again."));
    }, [oauth, completeOAuth]);

    const setField = (name) => (event) => {
        setValues((v) => ({ ...v, [name]: event.target.value }));
        if (errors[name]) setErrors((e) => ({ ...e, [name]: undefined }));
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setFormError(null);

        const found = validateLogin(values);
        if (Object.keys(found).length) {
            setErrors(found);
            refs[found.email ? "email" : "password"].current?.focus();
            return;
        }

        setSubmitting(true);
        try {
            await login({ email: values.email.trim(), password: values.password }); // PublicRoute then redirects
        } catch (err) {
            const apiError = getApiError(err);
            setErrors(apiError.fieldErrors ?? {});
            setFormError(apiError.message);
            setSubmitting(false);
        }
    };

    const banner = formError ?? (oauth === "failed" ? "Google sign-in failed. Please try again." : sessionError);

    return (
        <AuthLayout
            title="Welcome back"
            subtitle="Log in to see your invoices and review what was extracted."
            footer={
                <>
                    New to FileFlow?{" "}
                    <Link to="/register" className="font-medium text-brand hover:underline">
                        Create an account
                    </Link>
                </>
            }
        >
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
                {banner && (
                    <div role="alert" className="animate-fade-in flex items-start gap-2.5 rounded-lg border border-red-200 bg-danger-soft px-3.5 py-3 text-sm text-danger-ink dark:border-red-400/20">
                        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{banner}</span>
                    </div>
                )}

                <TextField
                    ref={refs.email}
                    label="Email"
                    type="email"
                    icon={MailIcon}
                    placeholder="you@company.com"
                    autoComplete="email"
                    autoFocus
                    value={values.email}
                    onChange={setField("email")}
                    error={errors.email}
                />
                <TextField
                    ref={refs.password}
                    label="Password"
                    type="password"
                    icon={LockIcon}
                    placeholder="Your password"
                    autoComplete="current-password"
                    value={values.password}
                    onChange={setField("password")}
                    error={errors.password}
                />

                <p className="-mt-2 text-right text-sm">
                    <Link to="/forgot-password" className="font-medium text-brand hover:underline">Forgot password?</Link>
                </p>

                <Button type="submit" size="lg" full loading={submitting} loadingText="Logging in">
                    Log in
                </Button>
            </form>
            <GoogleButton />
        </AuthLayout>
    );
}
