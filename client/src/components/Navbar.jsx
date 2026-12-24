import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../context/AuthContext.jsx";
import Logo from "./Logo.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { GridIcon, LayersIcon, LogoutIcon, UploadIcon } from "./icons.jsx";

const linkClass = ({ isActive }) =>
    `inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
        isActive ? "bg-brand-soft text-brand-ink" : "text-muted hover:bg-surface-2 hover:text-ink"
    }`;

const initials = (name = "") =>
    name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("") || "?";

export default function Navbar() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [leaving, setLeaving] = useState(false);

    const handleLogout = async () => {
        setLeaving(true);
        await logout();
        toast.success("Logged out.");
        navigate("/login", { replace: true });
    };

    return (
        <header className="sticky top-0 z-30 border-b border-line bg-surface/80 backdrop-blur-md">
            <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6" aria-label="Main">
                <Link to="/dashboard" className="mr-1 rounded-lg" aria-label="FileFlow home">
                    <Logo />
                </Link>

                <div className="order-3 flex w-full items-center gap-1 sm:order-none sm:ml-4 sm:w-auto">
                    <NavLink to="/dashboard" className={linkClass}>
                        <GridIcon className="h-4 w-4" />
                        Dashboard
                    </NavLink>
                    <NavLink to="/upload" className={linkClass}>
                        <UploadIcon className="h-4 w-4" />
                        Upload
                    </NavLink>
                    <NavLink to="/insights" className={linkClass}>
                        <LayersIcon className="h-4 w-4" />
                        Insights
                    </NavLink>
                </div>

                <div className="ml-auto flex items-center gap-1.5">
                    <ThemeToggle />
                    <div className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
                    <div className="flex items-center gap-2.5" title={user?.email}>
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand-ink ring-1 ring-brand-solid/20" aria-hidden="true">
                            {initials(user?.name)}
                        </span>
                        <span className="hidden max-w-[10rem] truncate text-sm font-medium text-ink-2 md:inline">{user?.name}</span>
                    </div>
                    <button
                        type="button"
                        onClick={handleLogout}
                        disabled={leaving}
                        className="inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        <LogoutIcon className="h-4 w-4" />
                        <span className="hidden sm:inline">{leaving ? "Logging out…" : "Log out"}</span>
                        <span className="sr-only sm:hidden">Log out</span>
                    </button>
                </div>
            </nav>
        </header>
    );
}
