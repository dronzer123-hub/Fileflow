// The one place that reads and writes the login token in the browser.
// localStorage can throw (private windows, blocked site data), so every call is wrapped:
// the app keeps working, you are just logged out after a reload.

const TOKEN_KEY = "fileflow_token";

export const getToken = () => {
    try {
        return localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
};

export const setToken = (token) => {
    try {
        localStorage.setItem(TOKEN_KEY, token);
    } catch {
        // storage unavailable: the session lasts until the page is reloaded
    }
};

export const clearToken = () => {
    try {
        localStorage.removeItem(TOKEN_KEY);
    } catch {
        // nothing to clear
    }
};
