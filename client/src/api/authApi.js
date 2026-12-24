import api, { refreshAccessToken } from "./axiosClient.js";

/*
 * Auth calls. Each one returns plain data, never the Axios response:
 *   register(...)   -> { user }           the API does not log you in on sign-up: call login next
 *   login(...)      -> { user, token }
 *   getMe()         -> user
 *   refresh()       -> { user, token }    new access token from the refresh cookie (also saved)
 *   logout()        -> nothing
 * Failed calls throw the Axios error; screens turn it into text with getApiError(error).
 * The access token is kept by AuthContext (and tokenStorage), not here.
 *
 * The API answers { success, message, data: {...} }.
 */

// A wrong password is a 401 too. skipAuthRedirect keeps the client from treating it as an expired session.
const AUTH_FORM_OPTIONS = { skipAuthRedirect: true };

export const register = async ({ name, email, password }) => {
    const response = await api.post(
        "/auth/register",
        { name: name?.trim(), email: email?.trim(), password },
        AUTH_FORM_OPTIONS
    );
    const user = response.data?.data?.user;
    if (!user) throw new Error("Unexpected response from the server: no user in the register answer.");
    return { user };
};

export const login = async ({ email, password }) => {
    const response = await api.post(
        "/auth/login",
        { email: email?.trim(), password },
        { ...AUTH_FORM_OPTIONS, withCredentials: true } // lets the browser keep the refresh cookie the API sets
    );
    const { user, accessToken } = response.data?.data ?? {};
    if (!user || !accessToken) {
        throw new Error("Unexpected response from the server: no user or access token in the login answer.");
    }
    return { user, token: accessToken };
};

// Used when the app starts, to turn a saved token back into a user
export const getMe = async () => {
    const response = await api.get("/auth/me");
    const user = response.data?.data?.user;
    if (!user) throw new Error("Unexpected response from the server: no user in the answer.");
    return user;
};

// Used when the app starts without a saved token but the refresh cookie may still be valid
export const refresh = () => refreshAccessToken();

// Ends the session on the server (removes the refresh token). The caller clears local state either way.
export const logout = async () => {
    await api.post("/auth/logout", null, { withCredentials: true });
};

export const getProviders = async () => (await api.get("/auth/providers")).data?.data ?? {};
export const forgotPassword = async (email) => (await api.post("/auth/forgot-password", { email: email.trim() }, AUTH_FORM_OPTIONS)).data?.message;
export const resetPassword = async (token, password) => (await api.post("/auth/reset-password", { token, password }, AUTH_FORM_OPTIONS)).data?.message;
// A full page visit, not an XHR: Google's screens have to take over the window
export const googleSignInUrl = `${(import.meta.env?.VITE_API_URL || "/api").replace(/\/+$/, "")}/auth/google`;
