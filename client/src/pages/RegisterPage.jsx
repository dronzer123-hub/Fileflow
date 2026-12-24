import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import GoogleButton from "../components/GoogleButton.jsx";
import AuthLayout from "../components/AuthLayout.jsx";
import Button from "../components/Button.jsx";
import PasswordStrength from "../components/PasswordStrength.jsx";
import TextField from "../components/TextField.jsx";
import { AlertIcon, LockIcon, MailIcon, UserIcon } from "../components/icons.jsx";
import { getApiError } from "../api/axiosClient.js";
import { useAuth } from "../context/AuthContext.jsx";
import { MIN_PASSWORD_LENGTH, validateRegister } from "../utils/validators.js";

const ORDER = ["name", "email", "password", "confirmPassword"];

export default function RegisterPage() {
    const { register } = useAuth();
    const navigate = useNavigate();
    const [values, setValues] = useState({ name: "", email: "", password: "", confirmPassword: "" });
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const refs = { name: useRef(null), email: useRef(null), password: useRef(null), confirmPassword: useRef(null) };

    const setField = (name) => (event) => {
        setValues((v) => ({ ...v, [name]: event.target.value }));
        if (errors[name]) setErrors((e) => ({ ...e, [name]: undefined }));
    };

    const focusFirst = (found) => {
        const first = ORDER.find((key) => found[key]);
        if (first) refs[first].current?.focus();
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setFormError(null);

        const found = validateRegister(values);
        if (Object.keys(found).length) {
            setErrors(found);
            focusFirst(found);
            return;
        }

        setSubmitting(true);
        try {
            await register({ name: values.name.trim(), email: values.email.trim(), password: values.password });
            toast.success("Account created. Welcome to FileFlow!"); // PublicRoute then redirects to the dashboard
        } catch (err) {
            if (err.accountCreated) {
                // The account exists but the automatic login failed: send the user to log in
                toast.success("Account created. Please log in.");
                navigate("/login", { replace: true });
                return;
            }
            const apiError = getApiError(err);
            const fields = apiError.fieldErrors ?? {};
            setErrors(fields);
            setFormError(Object.keys(fields).length ? "Please fix the highlighted fields." : apiError.message);
            focusFirst(fields);
            setSubmitting(false);
        }
    };

    return (
        <AuthLayout
            title="Create your account"
            subtitle="Start turning invoices into clean, reviewable data."
            footer={
                <>
                    Already have an account?{" "}
                    <Link to="/login" className="font-medium text-brand hover:underline">
                        Log in
                    </Link>
                </>
            }
        >
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
                {formError && (
                    <div role="alert" className="animate-fade-in flex items-start gap-2.5 rounded-lg border border-red-200 bg-danger-soft px-3.5 py-3 text-sm text-danger-ink dark:border-red-400/20">
                        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{formError}</span>
                    </div>
                )}

                <TextField ref={refs.name} label="Full name" icon={UserIcon} placeholder="Ada Lovelace" autoComplete="name" autoFocus value={values.name} onChange={setField("name")} error={errors.name} />
                <TextField ref={refs.email} label="Email" type="email" icon={MailIcon} placeholder="you@company.com" autoComplete="email" value={values.email} onChange={setField("email")} error={errors.email} />
                <div>
                    <TextField
                        ref={refs.password}
                        label="Password"
                        type="password"
                        icon={LockIcon}
                        placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                        autoComplete="new-password"
                        value={values.password}
                        onChange={setField("password")}
                        error={errors.password}
                    />
                    <PasswordStrength password={values.password} />
                </div>
                <TextField
                    ref={refs.confirmPassword}
                    label="Confirm password"
                    type="password"
                    icon={LockIcon}
                    placeholder="Re-enter your password"
                    autoComplete="new-password"
                    value={values.confirmPassword}
                    onChange={setField("confirmPassword")}
                    error={errors.confirmPassword}
                />

                <Button type="submit" size="lg" full loading={submitting} loadingText="Creating account">
                    Create account
                </Button>
            </form>
            <GoogleButton />
        </AuthLayout>
    );
}
