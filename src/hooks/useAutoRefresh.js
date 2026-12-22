import { useEffect, useRef } from "react";

// Runs `refresh` on an interval while the tab is visible, and straight away on return if a run was missed.
export function useAutoRefresh(refresh, { interval = 60_000, enabled = true } = {}) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    const run = () => { last = Date.now(); latest.current(); };
    const tick = () => { if (document.visibilityState === "visible") run(); };
    const resume = () => { if (document.visibilityState === "visible" && Date.now() - last >= interval) run(); };
    const timer = setInterval(tick, interval);
    document.addEventListener("visibilitychange", resume);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [interval, enabled]);
}
