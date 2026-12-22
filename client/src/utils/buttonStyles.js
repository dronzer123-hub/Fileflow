/* One place for button looks, so <Button> and <Link> buttons match. Written out in full for Tailwind. */
const base =
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap select-none transition duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60";

const variants = {
    primary:
        "bg-brand-solid text-white shadow-sm hover:bg-brand-hover focus-visible:outline-offset-2",
    secondary: "border border-line-strong bg-surface text-ink-2 shadow-sm hover:bg-surface-2",
    ghost: "text-ink-2 hover:bg-surface-2",
    danger: "bg-red-600 text-white shadow-sm hover:bg-red-700",
};

const sizes = {
    sm: "h-8 px-3 text-sm",
    md: "h-10 px-4 text-sm",
    lg: "h-11 px-5 text-[15px]",
};

export function buttonClass({ variant = "primary", size = "md", full = false, className = "" } = {}) {
    return `${base} ${variants[variant] ?? variants.primary} ${sizes[size] ?? sizes.md} ${full ? "w-full" : ""} ${className}`.trim();
}
