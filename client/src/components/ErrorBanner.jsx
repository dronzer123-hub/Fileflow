import { AlertIcon, RefreshIcon } from "./icons.jsx";
import Button from "./Button.jsx";

/** An error the user can act on. Pass `onRetry` to show a Try again button. */
export default function ErrorBanner({ title = "Something went wrong", message, onRetry, className = "" }) {
    return (
        <div role="alert" className={`flex items-start gap-3 rounded-xl border border-red-200 bg-danger-soft p-4 dark:border-red-400/20 ${className}`}>
            <AlertIcon className="mt-0.5 h-5 w-5 shrink-0 text-danger-ink" />
            <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-danger-ink">{title}</p>
                {message && <p className="mt-0.5 text-sm text-ink-2">{message}</p>}
            </div>
            {onRetry && (
                <Button variant="secondary" size="sm" onClick={onRetry}>
                    <RefreshIcon className="h-4 w-4" />
                    Try again
                </Button>
            )}
        </div>
    );
}
