import axios from "axios";
import { clearToken, getToken, setToken } from "../utils/tokenStorage.js";

/*
 * The single configured HTTP client. Every API call in the app goes through `api`.
 *
 *  - base URL comes from VITE_API_URL ("/api" in development, the full API address in production)
 *  - the saved access token is attached to every request as "Authorization: Bearer <token>"
 *  - when the access token has expired (401), the refresh cookie is used to get a new one, and the
 *    failed request is repeated once. The user notices nothing.
 *  - only when that renewal fails too is the session over: the token is cleared and the user is
 *    sent to the login page
 */

// "https://api.example.com/api/" and "/api" both work
const baseURL = (import.meta.env?.VITE_API_URL || "/api").replace(/\/+$/, "");

export const api = axios.create({
    baseURL,
    timeout: 30000, // a request that takes longer than 30 s is reported as failed (uploads override this)
    headers: { Accept: "application/json" },
});

// ---------------------------------------------------------------- the session is over
// AuthContext registers a function here, so the user can be reset and the router can navigate
// without reloading the page. Without a handler we fall back to a plain redirect.
let unauthorizedHandler = null;
export const setUnauthorizedHandler = (handler) => {
    unauthorizedHandler = handler;
    return () => {
        if (unauthorizedHandler === handler) unauthorizedHandler = null; // cleanup for React effects
    };
};

const endSession = () => {
    // Several requests can fail together: only the first one still finds a token, so the handler runs once
    if (!getToken()) return;
    clearToken();
    if (unauthorizedHandler) {
        unauthorizedHandler();
    } else if (!/^\/(login|register)\b/.test(window.location.pathname)) {
        window.location.assign("/login");
    }
};

// ---------------------------------------------------------------- helpers
// These calls answer 401 for "wrong email or password" or "no valid refresh cookie":
// the caller handles that itself, so no renewal and no redirect
const AUTH_PATHS = ["/auth/login", "/auth/register", "/auth/refresh"];
const isAuthRequest = (config) =>
    config?.skipAuthRedirect === true || AUTH_PATHS.some((path) => String(config?.url ?? "").split("?")[0].endsWith(path));

const bearerOf = (config) => {
    const header = config?.headers?.get?.("Authorization") ?? config?.headers?.Authorization;
    return typeof header === "string" ? header.replace(/^Bearer\s+/i, "") : null;
};

// ---------------------------------------------------------------- request: attach the token
api.interceptors.request.use((config) => {
    const token = getToken();
    if (token && !config.skipAuth && !config.headers?.Authorization) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

// ---------------------------------------------------------------- renewing the access token
let refreshInFlight = null;

/**
 * Asks the API for a new access token using the refresh cookie, saves it, and returns { user, token }.
 * If several callers ask at the same moment they share ONE request: the API replaces the refresh
 * cookie on every use, so a second parallel request with the old cookie would be rejected.
 * Throws when there is no valid refresh cookie.
 */
export const refreshAccessToken = () => {
    if (!refreshInFlight) {
        refreshInFlight = api
            .post("/auth/refresh", null, {
                withCredentials: true, // sends the httpOnly refresh cookie
                skipAuth: true, // the expired access token is of no use here
                skipAuthRedirect: true, // a 401 here is an answer, not an expired session
            })
            .then((response) => {
                const { user, accessToken } = response.data?.data ?? {};
                if (!accessToken) throw new Error("Unexpected response from the server: no access token in the refresh answer.");
                setToken(accessToken);
                return { user: user ?? null, token: accessToken };
            })
            .finally(() => {
                refreshInFlight = null;
            });
    }
    return refreshInFlight;
};

// ---------------------------------------------------------------- response: expired token -> renew and retry once
api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const config = error.config;
        if (error.response?.status !== 401 || !config || isAuthRequest(config)) {
            return Promise.reject(error);
        }

        const sentToken = bearerOf(config);
        // A 401 with no token behind it just means "not logged in": nothing to renew or to end
        if (!sentToken) return Promise.reject(error);

        // First failure of this request: get a fresh token and repeat it once
        if (!config._retried) {
            config._retried = true;
            try {
                // Another request may already have renewed the token while this one was in flight
                if (getToken() === sentToken || !getToken()) await refreshAccessToken();
                const fresh = getToken();
                if (!fresh) throw error;
                config.headers.Authorization = `Bearer ${fresh}`;
                return await api(config);
            } catch (retryError) {
                // The renewal failed (no valid refresh cookie), or the repeated request failed.
                // Only a 401 means the session is really over; any other error is passed on as it is.
                if (retryError?.response && retryError.response.status !== 401) return Promise.reject(retryError);
                endSession();
                return Promise.reject(retryError?.response ? retryError : error);
            }
        }

        // The repeated request was refused as well: the session is over
        endSession();
        return Promise.reject(error);
    }
);

// ---------------------------------------------------------------- readable errors for the screens
/**
 * Turns any failed request into something a screen can show:
 *   { message, status, fieldErrors }   fieldErrors: { email: "Enter a valid email." } from the API's `details`
 */
export const getApiError = (error, fallback = "Something went wrong. Please try again.") => {
    const response = error?.response;

    if (response) {
        const data = response.data;
        const body = data && typeof data === "object" && !(data instanceof Blob) ? data : {};
        const fieldErrors = {};
        if (Array.isArray(body.details)) {
            for (const item of body.details) {
                const name = String(item?.field ?? "").replace(/^(body|fields)\./, "");
                if (name && item?.message && !fieldErrors[name]) fieldErrors[name] = item.message;
            }
        }
        const message =
            typeof body.message === "string" && body.message
                ? body.message
                : response.status === 429
                  ? "Too many requests. Please wait a moment and try again."
                  : response.status >= 500
                    ? "The server had a problem. Please try again in a moment."
                    : `${fallback} (error ${response.status})`;
        return { message, status: response.status, fieldErrors };
    }

    if (error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT") {
        return { message: "The request took too long. Check your connection and try again.", status: 0, fieldErrors: {} };
    }
    if (axios.isCancel?.(error)) {
        return { message: "The request was cancelled.", status: 0, fieldErrors: {} };
    }
    // no response at all: the server is down or the network is
    return { message: "Cannot reach the server. Check your connection and try again.", status: 0, fieldErrors: {} };
};

export default api;
