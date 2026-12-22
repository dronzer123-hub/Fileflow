import { forwardRef, useId, useState } from "react";
import { EyeIcon, EyeOffIcon } from "./icons.jsx";

/**
 * Label + input + hint/error, wired for screen readers (aria-invalid, aria-describedby).
 * `type="password"` gets a show/hide button. `icon` is an icon component shown inside the field.
 */
const TextField = forwardRef(function TextField(
    { label, error, hint, icon: Icon, type = "text", className = "", labelAction, warn = false, ...rest },
    ref,
) {
    const id = useId();
    const [shown, setShown] = useState(false);
    const isPassword = type === "password";
    const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

    return (
        <div className={className}>
            <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor={id} className="text-sm font-medium text-ink-2">
                    {label}
                </label>
                {labelAction}
            </div>
            <div className="relative">
                {Icon && (
                    <Icon className="pointer-events-none absolute top-1/2 left-3 h-[18px] w-[18px] -translate-y-1/2 text-faint" />
                )}
                <input
                    ref={ref}
                    id={id}
                    type={isPassword && shown ? "text" : type}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={describedBy}
                    className={`h-11 w-full rounded-lg border bg-surface text-[15px] text-ink shadow-sm transition placeholder:text-faint focus:outline-none focus:ring-4 ${
                        Icon ? "pl-10" : "pl-3.5"
                    } ${isPassword ? "pr-11" : "pr-3.5"} ${
                        error
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500/20"
                            : warn
                              ? "border-amber-400 bg-warning-soft focus:border-brand-solid focus:ring-[var(--ring)]"
                              : "border-line-strong focus:border-brand-solid focus:ring-[var(--ring)]"
                    }`}
                    {...rest}
                />
                {isPassword && (
                    <button
                        type="button"
                        onClick={() => setShown((v) => !v)}
                        aria-label={shown ? "Hide password" : "Show password"}
                        aria-pressed={shown}
                        className="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-faint transition hover:bg-surface-2 hover:text-ink"
                    >
                        {shown ? <EyeOffIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}
                    </button>
                )}
            </div>
            {error ? (
                <p id={`${id}-error`} className="mt-1.5 text-[13px] text-danger-ink">
                    {error}
                </p>
            ) : hint ? (
                <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-muted">
                    {hint}
                </p>
            ) : null}
        </div>
    );
});

export default TextField;
