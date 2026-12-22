import { Navigate, Outlet, useLocation } from "react-router-dom";
import Spinner from "../components/Spinner.jsx";
import { useAuth } from "../context/AuthContext.jsx";

// Only follow paths inside this app, and never bounce back to the login/register pages
const safeDestination = (from) => {
    const path = `${from?.pathname ?? ""}${from?.search ?? ""}`;
    return path.startsWith("/") && !/^\/(login|register)\b/.test(path) ? path : "/dashboard";
};

/** Login and register: a logged-in user has no business here, so send them on. */
export default function PublicRoute() {
    const { user, loading } = useAuth();
    const location = useLocation();

    if (loading) return <Spinner fullPage label="Checking your session" />;
    if (user) return <Navigate to={safeDestination(location.state?.from)} replace />;

    return <Outlet />;
}
