import { useTheme } from "../hooks/useTheme.js";
import { MoonIcon, SunIcon } from "./icons.jsx";

/** Sun/moon button. `className` lets the dark brand panel restyle it. */
export default function ThemeToggle({ className = "" }) {
    const { theme, toggle } = useTheme();
    const dark = theme === "dark";
    return (
        <button
            type="button"
            onClick={toggle}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            title={dark ? "Light theme" : "Dark theme"}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink ${className}`}
        >
            {dark ? <SunIcon /> : <MoonIcon />}
        </button>
    );
}
