import { useEffect, useState } from "react";
import { getProviders, googleSignInUrl } from "../api/authApi.js";

/** Shown only when the server has Google sign-in configured. */
export default function GoogleButton() {
    const [enabled, setEnabled] = useState(false);
    useEffect(() => {
        getProviders().then((p) => setEnabled(Boolean(p.google))).catch(() => {});
    }, []);
    if (!enabled) return null;
    return (
        <a href={googleSignInUrl} className="mt-4 flex h-11 w-full items-center justify-center rounded-lg border border-line-strong bg-surface text-sm font-medium text-ink hover:bg-surface-2">
            Continue with Google
        </a>
    );
}
