import { financePath, recordPaths } from "../../routes/workspace.js";

export const kindLabels = { users: "Registered users", contacts: "Messages", newsletters: "Newsletter", bookings: "Bookings", transactions: "Payments",
  "legacy-payments": "Legacy payments", activity: "Account activity", "blog-supports": "Blog support", chats: "AI chats" };

export const customerPath = (reference) => recordPaths.customers + "/" + encodeURIComponent(reference);

const chatDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
export function recordPath(kind, { id, at }) {
  if (kind === "chats") {
    const params = new URLSearchParams({ view: "conversations", conversation: id });
    if (at) params.set("on", chatDay.format(new Date(at)));
    return "/admin/chats?" + params;
  }
  const base = kind === "legacy-payments" ? financePath(kind) : recordPaths[kind];
  return base + "/" + encodeURIComponent(id);
}
