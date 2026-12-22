import { buttonClass } from "../utils/buttonStyles.js";

/** A button with variants (primary, secondary, ghost, danger) and a built-in loading state. */
export default function Button({
    variant = "primary",
    size = "md",
    full = false,
    loading = false,
    loadingText,
    disabled = false,
    type = "button",
    className = "",
    children,
    ...rest
}) {
    return (
        <button
            type={type}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            className={buttonClass({ variant, size, full, className })}
            {...rest}
        >
            {loading && (
                <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent opacity-80"
                />
            )}
            <span className="inline-flex items-center justify-center gap-2">{loading && loadingText ? loadingText : children}</span>
        </button>
    );
}
