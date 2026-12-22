import { useCallback, useEffect, useState } from "react";

export function useResource(load, query = "", { enabled = true, delay = 0 } = {}) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState({ id: 0, quiet: false });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await load(query, controller.signal);
        if (!controller.signal.aborted) setResult({ load, query, attempt: attempt.id, data, updatedAt: Date.now() });
      } catch (error) {
        if (controller.signal.aborted) return;
        // A failed background refresh keeps the last good data and reports the problem beside it.
        setResult((old) => attempt.quiet && old?.data && old.load === load && old.query === query ?
          { ...old, attempt: attempt.id, refreshError: error } : { load, query, attempt: attempt.id, error });
      }
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, query, delay, attempt, enabled]);
  const refresh = useCallback((options) => setAttempt((old) => ({ id: old.id + 1, quiet: options?.quiet === true })), []);
  const current = result?.query === query && result.load === load && enabled ? result : null;
  return { data: current?.data, error: current?.error, refreshError: current?.refreshError, updatedAt: current?.updatedAt,
    pending: !current || current.attempt !== attempt.id && !attempt.quiet, refresh };
}
