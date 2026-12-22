import { useEffect, useRef } from "react";

/**
 * Calls `callback` every `intervalMs` while `enabled` is true.
 * Pauses while the browser tab is hidden and calls once right away when the tab comes back.
 * Cleans up its timer on unmount. The callback may change between renders without restarting the timer.
 */
export function usePolling(callback, intervalMs, enabled = true) {
    const saved = useRef(callback);
    useEffect(() => {
        saved.current = callback;
    });

    useEffect(() => {
        if (!enabled) return undefined;
        let timer = null;

        const start = () => {
            if (timer === null) timer = setInterval(() => saved.current(), intervalMs);
        };
        const stop = () => {
            if (timer !== null) {
                clearInterval(timer);
                timer = null;
            }
        };
        const onVisibility = () => {
            if (document.hidden) stop();
            else {
                saved.current(); // catch up straight away after the user returns
                start();
            }
        };

        if (!document.hidden) start();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            stop();
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [intervalMs, enabled]);
}
