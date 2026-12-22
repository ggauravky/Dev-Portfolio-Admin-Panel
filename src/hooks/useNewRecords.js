import { useCallback, useEffect, useState } from "react";
import { getNewCounts } from "../services/api";
import { readSeen, seenEvent, trackedSections, writeSeen } from "./newRecords";
import { useAutoRefresh } from "./useAutoRefresh";

// Call from a section's list once its records are on screen.
export function useMarkSeen(section, newest) {
  useEffect(() => {
    if (section && newest && writeSeen({ [section]: newest })) window.dispatchEvent(new Event(seenEvent));
  }, [section, newest]);
}

export function useNewRecords() {
  const [counts, setCounts] = useState({});
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  useAutoRefresh(reload);
  useEffect(() => {
    window.addEventListener(seenEvent, reload);
    window.addEventListener("storage", reload);
    return () => { window.removeEventListener(seenEvent, reload); window.removeEventListener("storage", reload); };
  }, [reload]);
  useEffect(() => {
    const controller = new AbortController();
    const seen = readSeen();
    getNewCounts(seen, controller.signal).then(({ data }) => {
      if (controller.signal.aborted) return;
      // The first visit starts counting from now instead of calling every stored record new.
      writeSeen(Object.fromEntries(trackedSections.filter((key) => !seen[key]).map((key) => [key, data.checkedAt])));
      setCounts(Object.fromEntries(trackedSections.map((key) => [key, data.counts[key]
        ? data.counts[key] >= data.limit ? `${data.limit - 1}+` : String(data.counts[key]) : null])));
    }).catch(() => { /* Badges are a hint. Keep the last counts and try again on the next run. */ });
    return () => controller.abort();
  }, [attempt]);
  return counts;
}
