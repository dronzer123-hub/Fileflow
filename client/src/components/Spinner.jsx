/** A loading indicator. `fullPage` centres it on the screen; `label` is read aloud by screen readers. */
export default function Spinner({ label = "Loading", fullPage = false, size = "md", className = "" }) {
    const sizes = { sm: "h-4 w-4 border-2", md: "h-7 w-7 border-[3px]", lg: "h-10 w-10 border-4" };

    const spinner = (
        <div role="status" aria-live="polite" className={`inline-flex flex-col items-center gap-3 ${className}`}>
            <span
                className={`${sizes[size] ?? sizes.md} animate-spin rounded-full border-line-strong border-t-brand-solid`}
                aria-hidden="true"
            />
            <span className="text-sm text-muted">{label}…</span>
        </div>
    );

    return fullPage ? <div className="flex min-h-[60vh] items-center justify-center">{spinner}</div> : spinner;
}
