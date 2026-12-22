import { useCallback, useEffect, useState } from "react";

const KEY = "fileflow_theme";

const readTheme = () => (document.documentElement.classList.contains("dark") ? "dark" : "light");

/** Light/dark theme. The first value comes from the class index.html already set, so there is no flash. */
export function useTheme() {
    const [theme, setTheme] = useState(readTheme);

    useEffect(() => {
        document.documentElement.classList.toggle("dark", theme === "dark");
    }, [theme]);

    const toggle = useCallback(() => {
        setTheme((current) => {
            const next = current === "dark" ? "light" : "dark";
            try {
                localStorage.setItem(KEY, next);
            } catch {
                /* private mode: the choice just lasts until the page closes */
            }
            return next;
        });
    }, []);

    return { theme, toggle };
}
