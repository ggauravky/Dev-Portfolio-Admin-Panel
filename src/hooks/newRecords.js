// Remembers, in this browser only, the newest record already seen in each section.
export const trackedSections = ["contacts", "bookings", "transactions"];
const storageKey = "portfolio-admin-seen";
export const seenEvent = "admin-section-seen";
let memory = null;

const valid = (value) => typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function readSeen(storage = globalThis.localStorage) {
  let stored = memory;
  try { stored = JSON.parse(storage.getItem(storageKey)) || memory; } catch { /* Fall back to this page's memory. */ }
  return Object.fromEntries(trackedSections.filter((key) => valid(stored?.[key])).map((key) => [key, stored[key]]));
}

export function writeSeen(marks, storage = globalThis.localStorage) {
  const seen = readSeen(storage);
  let changed = false;
  for (const [key, value] of Object.entries(marks)) {
    if (!trackedSections.includes(key) || !valid(value) || seen[key] >= value) continue;
    seen[key] = value;
    changed = true;
  }
  if (!changed) return false;
  memory = seen;
  try { storage.setItem(storageKey, JSON.stringify(seen)); } catch { /* Storage can be blocked; memory still works. */ }
  return true;
}

// Only a full list ordered newest first shows every new record, so only that marks a section as seen.
export function newestSeen(items, { page = 1, sortBy = "createdAt", order = "desc" } = {}, filtered = false) {
  if (filtered || Number(page) !== 1 || sortBy !== "createdAt" || order !== "desc") return null;
  const value = items?.[0]?.createdAt;
  return valid(value) ? value : null;
}
