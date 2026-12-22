import assert from "node:assert/strict";
import { test } from "node:test";
import { aiView, financePath, intendedDestination, linkFor, navigation, recordPaths, workspaceLocation, workspaceRoutes } from "../src/routes/workspace.js";
import { customerPath, kindLabels, recordPath } from "../src/components/search/links.js";
import { csvName, toCsv } from "../src/components/data/csv.js";
import { newestSeen, readSeen, writeSeen } from "../src/hooks/newRecords.js";

test("existing bookmarks, optional IDs and aliases resolve to canonical navigation", () => {
  const id = "000000000000000000000123";
  for (const entry of navigation) assert.equal(workspaceLocation(linkFor(entry)).active, entry.name);
  assert.equal(workspaceLocation(`${recordPaths.users}/${id}`).current, "location");
  assert.equal(workspaceLocation(`/admin/financial/bookings/${id}`).active, "bookings");
  assert.equal(workspaceLocation(`/admin/bookings/${id}`).crumbs.at(-1).label, "Record details");
  assert.equal(workspaceLocation(`/admin/blog-engagement/supports/${id}`).active, "blog");
  assert.equal(workspaceLocation(`/admin/security/audit/${id}`).active, undefined);
  assert.equal(workspaceLocation(financePath("receipts")).active, "finance");
  assert.equal(new Set(workspaceRoutes.map(({ path }) => path)).size, workspaceRoutes.length);
});

test("sign-in restores a local workspace path and falls back for invalid destinations", () => {
  for (const path of ["/admin/", "/admin/chats?view=conversations#transcript", "/admin/financial/bookings/000000000000000000000123"]) {
    assert.equal(intendedDestination(path), path);
  }
  for (const path of [undefined, "https://example.test/admin", "//example.test", "/admin/%20", "/admin/users\\", "/admin\n",
    "/admin//users", "/admin/../login", "/admin/login?return=1", "/ADMIN/LOGIN/#form", "/admin/login/extra"]) {
    assert.equal(intendedDestination(path), "/admin");
  }
});

test("AI views have stable URL fallbacks and retired or unknown URLs have no active route", () => {
  assert.equal(aiView("?view=__proto__"), "overview");
  assert.equal(workspaceLocation("/admin/chats", "?view=operations").title, "Operations");
  assert.equal(workspaceLocation("/admin/chats", "?view=conversations").active, "ai");
  for (const path of ["/admin/mllogs", "/admin/financial/no-such-view", "/admin/users/one/two"]) {
    assert.equal(workspaceLocation(path).title, "Page unavailable");
    assert.equal(workspaceLocation(path).active, undefined);
  }
});

test("customer pages and search results resolve to workspace routes", () => {
  const id = "000000000000000000000123";
  assert.equal(workspaceLocation(customerPath("users-" + id)).active, "customers");
  assert.equal(intendedDestination(customerPath("legacy-payments-" + id)), "/admin/customers/legacy-payments-" + id);
  for (const kind of ["users", "contacts", "newsletters", "bookings", "transactions", "legacy-payments", "activity", "blog-supports"]) {
    assert.equal(workspaceLocation(recordPath(kind, { id })).title, "Record details", kind);
    assert.ok(kindLabels[kind]);
  }
  assert.equal(recordPath("chats", { id: "507f1f77-0000-4000-8000-000000000001", at: "2026-11-24T19:00:00Z" }),
    "/admin/chats?view=conversations&conversation=507f1f77-0000-4000-8000-000000000001&on=2026-11-25");
});

test("CSV cells are quoted and cannot start a spreadsheet formula", () => {
  const csv = toCsv(["Name", "Note"], [["=HYPERLINK(1)", 'say "hi", ok'], ["+91 98765", "two\nlines"], ["-12.50", " @cmd"], ["गौरव", null]]);
  assert.equal(csv, '\ufeffName,Note\r\n\'=HYPERLINK(1),"say ""hi"", ok"\r\n\'+91 98765,"two\nlines"\r\n-12.50,\' @cmd\r\nगौरव,\r\n');
  assert.equal(csvName("contacts", new Date("2026-11-24T19:00:00Z")), "portfolio-contacts-2026-11-25.csv");
});

test("new record marks only move forward and need a full newest-first list", () => {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const [early, late] = ["2026-11-24T19:00:00.000Z", "2026-11-25T19:00:00.000Z"];
  assert.deepEqual(readSeen(storage), {});
  assert.equal(writeSeen({ contacts: late, users: late, bookings: "soon" }, storage), true);
  assert.equal(writeSeen({ contacts: early }, storage), false);
  assert.deepEqual(readSeen(storage), { contacts: late });
  data.set("portfolio-admin-seen", '{"contacts":"broken","bookings":5}');
  assert.deepEqual(readSeen(storage), {});
  const items = [{ createdAt: late }, { createdAt: early }];
  assert.equal(newestSeen(items, { page: 1 }), late);
  for (const [query, filtered] of [[{ page: 2 }], [{ sortBy: "name" }], [{ order: "asc" }], [{}, true]]) assert.equal(newestSeen(items, query, filtered), null);
  assert.equal(newestSeen([], {}), null);
});
