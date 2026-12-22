import { Toaster } from "react-hot-toast";
import Navbar from "./components/Navbar.jsx";
import AppRoutes from "./routes/AppRoutes.jsx";
import { useAuth } from "./context/AuthContext.jsx";

const toastStyle = {
    background: "var(--surface)",
    color: "var(--ink)",
    border: "1px solid var(--line)",
    boxShadow: "var(--sh-pop)",
    borderRadius: "12px",
    fontSize: "14px",
    padding: "10px 14px",
};

/**
 * The shell every page sits in. Logged in: sticky navbar + centred content.
 * Logged out: the Login/Register pages draw their own full-screen layout.
 */
export default function App() {
    const { user } = useAuth();

    return (
        <div className="min-h-screen">
            {user ? (
                <>
                    <Navbar />
                    <main className="animate-fade-in mx-auto max-w-6xl px-4 py-8 sm:px-6">
                        <AppRoutes />
                    </main>
                </>
            ) : (
                <AppRoutes />
            )}
            <Toaster position="top-right" toastOptions={{ duration: 4000, style: toastStyle }} />
        </div>
    );
}
