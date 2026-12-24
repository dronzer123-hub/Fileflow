import { useCallback, useEffect, useRef, useState } from "react";
import { getApiError } from "../api/axiosClient.js";
import { getJob } from "../api/jobsApi.js";
import { ACTIVE_STATUSES, POLL_INTERVAL_MS } from "../utils/constants.js";
import { usePolling } from "./usePolling.js";

/**
 * One job with its result and events. Refreshes by itself every few seconds while the job is queued or processing.
 * Returns { job, result, events, loading, error, notFound, reload }. `reload()` refetches quietly (no spinner).
 */
export function useJob(id) {
    const [state, setState] = useState({ job: null, result: null, events: [], duplicates: [], math: [], loading: true, error: null, notFound: false });
    const requestRef = useRef(0);
    const controllerRef = useRef(null);

    // Fetches the job. `quiet` = a background refresh: it keeps what is on screen if the request fails.
    const run = useCallback(
        ({ quiet = false } = {}) => {
            controllerRef.current?.abort();
            const controller = new AbortController();
            controllerRef.current = controller;
            const request = ++requestRef.current;
            return getJob(id, { signal: controller.signal })
                .then((data) => {
                    if (request !== requestRef.current) return;
                    setState({ job: data.job, result: data.result ?? null, events: data.events ?? [], duplicates: data.duplicates ?? [], math: data.math ?? [], vendorSuggestion: data.vendorSuggestion ?? null, loading: false, error: null, notFound: false });
                })
                .catch((err) => {
                    if (controller.signal.aborted || err?.code === "ERR_CANCELED" || quiet) return;
                    const apiError = getApiError(err);
                    setState((s) => ({ ...s, loading: false, error: apiError.message, notFound: apiError.status === 404 || apiError.status === 400 }));
                });
        },
        [id],
    );

    // The page is mounted with key={id}, so a new job always starts from the initial loading state
    useEffect(() => {
        const controller = new AbortController();
        const request = ++requestRef.current;
        getJob(id, { signal: controller.signal })
            .then((data) => {
                if (request !== requestRef.current) return;
                setState({ job: data.job, result: data.result ?? null, events: data.events ?? [], duplicates: data.duplicates ?? [], math: data.math ?? [], vendorSuggestion: data.vendorSuggestion ?? null, loading: false, error: null, notFound: false });
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                const apiError = getApiError(err);
                setState((s) => ({ ...s, loading: false, error: apiError.message, notFound: apiError.status === 404 || apiError.status === 400 }));
            });
        return () => {
            controller.abort();
            controllerRef.current?.abort();
        };
    }, [id]);

    const retryLoad = () => {
        setState((s) => ({ ...s, loading: true, error: null, notFound: false }));
        run();
    };

    const active = ACTIVE_STATUSES.includes(state.job?.status);
    usePolling(() => run({ quiet: true }), POLL_INTERVAL_MS, active);

    return { ...state, reload: () => run({ quiet: true }), retryLoad };
}
