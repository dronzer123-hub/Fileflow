import { useCallback, useEffect, useRef, useState } from "react";
import { getApiError } from "../api/axiosClient.js";
import { getStats, listJobs } from "../api/jobsApi.js";

/**
 * Loads one page of jobs for the given filters. Reloads when `params` change (compare by value),
 * cancels the request that is no longer wanted, and keeps the old rows on screen while a new page loads.
 * Returns { jobs, pagination, loading, refreshing, error, reload }.
 */
export function useJobs(params) {
    const key = JSON.stringify(params);
    const [state, setState] = useState({ jobs: [], pagination: null, loading: true, refreshing: false, error: null });
    const [tick, setTick] = useState(0);
    const loadedOnce = useRef(false);
    const quietRef = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        const quiet = quietRef.current;
        quietRef.current = false;
        if (!quiet) setState((s) => ({ ...s, loading: !loadedOnce.current, refreshing: loadedOnce.current, error: null }));

        listJobs(JSON.parse(key), { signal: controller.signal })
            .then((data) => {
                loadedOnce.current = true;
                setState({ jobs: data.jobs ?? [], pagination: data.pagination ?? null, loading: false, refreshing: false, error: null });
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                if (quiet) return; // a failed background refresh keeps the rows on screen
                setState((s) => ({ ...s, loading: false, refreshing: false, error: getApiError(err).message }));
            });

        return () => controller.abort();
    }, [key, tick]);

    const reload = useCallback(({ quiet = false } = {}) => {
        quietRef.current = quiet;
        setTick((t) => t + 1);
    }, []);
    return { ...state, reload };
}

/** Counts per status for the stat cards. */
export function useJobStats() {
    const [state, setState] = useState({ stats: null, loading: true, error: null });
    const [tick, setTick] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        getStats({ signal: controller.signal })
            .then((data) => setState({ stats: data, loading: false, error: null }))
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                setState((s) => ({ ...s, loading: false, error: getApiError(err).message }));
            });
        return () => controller.abort();
    }, [tick]);

    const reload = useCallback(() => setTick((t) => t + 1), []);
    return { ...state, reload };
}
