import { Link } from "react-router-dom";
import { buttonClass } from "../utils/buttonStyles.js";
import { LogoMark } from "../components/Logo.jsx";

export default function NotFoundPage() {
    return (
        <section className="animate-fade-up mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center text-center">
            <LogoMark className="h-12 w-12" />
            <p className="mt-8 text-sm font-semibold tracking-wide text-brand">404</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Page not found</h1>
            <p className="mt-3 text-muted">The page you are looking for does not exist or has moved.</p>
            <Link to="/dashboard" className={buttonClass({ size: "lg", className: "mt-8" })}>
                Back to the dashboard
            </Link>
        </section>
    );
}
