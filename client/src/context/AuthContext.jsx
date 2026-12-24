import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import * as authApi from "../api/authApi.js";
import { getApiError, setUnauthorizedHandler } from "../api/axiosClient.js";
import { clearToken, getToken, setToken } from "../utils/tokenStorage.js";

/*
 * Who is logged in, for the whole app.
 *
 *   user          the logged-in user, or null
 *   loading       true until the saved session has been checked (show a spinner, not the login page)
 *   isAuthenticated
 *   sessionError  set when the saved session could not be checked because the server was unreachable
 *   login / register / logout
 *
 * The access token is NOT kept in React state: it lives in tokenStorage, and axiosClient renews it silently
 * when it expires. A copy in state would go stale.
 */
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [sessionError, setSessionError] = useState(null);

    // Refs so the handlers below can read the latest values without being re-created
    const userRef = useRef(null);
    const loggingOutRef = useRef(false);
    useEffect(() => {
        userRef.current = user;
    }, [user]);

    // ---------------------------------------------------------------- restore the session on first load
    useEffect(() => {
        let cancelled = false;

        const restore = async () => {
            // No saved token = not logged in. (An expired token is fine: the first request renews it.)
            if (!getToken()) {
                setLoading(false);
                return;
            }
            try {
                const me = await authApi.getMe();
                if (!cancelled) setUser(me);
            } catch (error) {
                if (cancelled) return;
                // 401: the session is really over (axiosClient already cleared the token).
                // Anything else (server down, timeout): keep the token so a reload can try again.
                if (error?.response?.status !== 401) setSessionError(getApiError(error).message);
                setUser(null);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        restore();
        return () => {
            cancelled = true;
        };
    }, []);

    // ---------------------------------------------------------------- the session ended while using the app
    useEffect(
        () =>
            setUnauthorizedHandler(() => {
                if (userRef.current && !loggingOutRef.current) {
                    toast.error("Your session has expired. Please log in again.", { id: "session-expired" });
                }
                setUser(null); // ProtectedRoute sends the user to the login page
            }),
        []
    );

    // ---------------------------------------------------------------- another tab logged out
    useEffect(() => {
        const onStorage = () => {
            if (!getToken()) setUser(null);
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

    // ---------------------------------------------------------------- actions
    const login = useCallback(async ({ email, password }) => {
        const { user: loggedIn, token } = await authApi.login({ email, password });
        setToken(token);
        setSessionError(null);
        setUser(loggedIn);
        return loggedIn;
    }, []);

    // After Google sends the browser back, the refresh cookie is turned into a session
    const completeOAuth = useCallback(async () => {
        const { user: signedIn } = await authApi.refresh();
        setSessionError(null);
        setUser(signedIn);
    }, []);

    // The API creates the account but does not log you in, so we log in right after
    const register = useCallback(
        async ({ name, email, password }) => {
            await authApi.register({ name, email, password });
            try {
                return await login({ email, password });
            } catch (error) {
                error.accountCreated = true; // the page can say "account created, please log in"
                throw error;
            }
        },
        [login]
    );

    const logout = useCallback(async () => {
        loggingOutRef.current = true;
        try {
            await authApi.logout(); // removes the refresh token on the server
        } catch {
            // The server may be unreachable or the session already gone: the user leaves either way
        } finally {
            clearToken();
            setUser(null);
            loggingOutRef.current = false;
        }
    }, []);

    const value = useMemo(
        () => ({ user, loading, isAuthenticated: Boolean(user), sessionError, login, register, logout, completeOAuth }),
        [user, loading, sessionError, login, register, logout, completeOAuth]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// The hook lives next to the provider on purpose (one import for everything auth); fast refresh only needs a full reload for this file
// oxlint-disable-next-line react/only-export-components
export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used inside <AuthProvider>.");
    return context;
}
