/** The FileFlow mark: a document with a flowing line through it. `showName` adds the wordmark. */
export function LogoMark({ className = "h-8 w-8" }) {
    return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
            <rect width="32" height="32" rx="8" fill="#4f46e5" />
            <path d="M10 8.5h8l4 4V23a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 9 23V10a1.5 1.5 0 0 1 1-1.5z" fill="#fff" fillOpacity=".95" />
            <path d="M12.5 18c2 0 2-2.5 4-2.5s2 2.5 3.5 2.5" stroke="#4f46e5" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </svg>
    );
}

export default function Logo({ showName = true, className = "", nameClass = "text-ink" }) {
    return (
        <span className={`inline-flex items-center gap-2.5 ${className}`}>
            <LogoMark />
            {showName && <span className={`text-[17px] font-semibold tracking-tight ${nameClass}`}>FileFlow</span>}
        </span>
    );
}
