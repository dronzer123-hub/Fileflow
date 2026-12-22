import { Navigate, Outlet, useLocation } from "react-router-dom";
import Spinner from "../components/Spinner.jsx";
import { useAuth } from "../context/AuthContext.jsx";

/** Pages inside this route need a logged-in user. */
export default function ProtectedRoute() {
    const { user, loading } = useAuth();
    const location = useLocation();

    // Still checking the saved session: do not flash the login page at someone who is logged in
    if (loading) return <Spinner fullPage label="Checking your session" />;

    // Remember where the user was going, so login can send them back there
    if (!user) return <Navigate to="/login" replace state={{ from: location }} />;

    return <Outlet />;
}
