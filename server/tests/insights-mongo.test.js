const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createApp } = require("../app");
const { createDatabases } = require("../config/database");
const { login, http } = require("./auth-fixture");
const { businessFixture, id, now, today } = require("./business-fixture");
const { tx } = require("./financial-fixture");
const { chatFixture, uid } = require("./chat-fixture");

test("search, customer history, new counts and exports read isolated MongoDB data", {
  skip: process.env.RUN_ADMIN_MONGO_TEST !== "1", timeout: 30_000,
}, async (t) => {
  const fixture = await businessFixture();
  const chat = await chatFixture();
  await chat.client.close();
  const db = createDatabases(fixture.config);
  t.after(async () => { await db.close(); await fixture.client.close(); });
  const primary = fixture.primary;
  await primary.collection("contacts").insertOne({ _id: id(601), name: "Alice via form", email: "ALICE@example.test", subject: "=HYPERLINK(1)",
    message: "Second message", status: "unread", createdAt: new Date("2026-11-25T04:00:00Z"), ipAddress: "withheld-ip" });
  await primary.collection("newsletters").insertOne({ _id: id(602), email: "alice@example.test", subscribed: true, subscribedAt: today, createdAt: today });
  await primary.collection("supportpayments").insertOne({ _id: id(603), contributorName: "Alice", email: "alice@example.test", amount: 50, paymentStatus: "paid", createdAt: today });
  await primary.collection("bookings").insertMany([
    { _id: id(604), email: "alice@example.test", name: "Alice guest", service: "Guest booking", paymentStatus: "created", orderId: "order_guest", createdAt: today },
    // Bob's account typed Alice's address: it must stay with Bob.
    { _id: id(605), userId: id(402), email: "alice@example.test", name: "Bob", service: "Bob booking", paymentStatus: "paid", orderId: "order_bob", createdAt: today },
  ]);
  await primary.collection("paymenttransactions").insertOne(tx(606, { userId: id(401), currency: "USD", createdAt: today }));

  const logs = [];
  const request = await http(t, createApp({ config: fixture.config, db, businessNow: now, financialNow: now, log: (event) => logs.push(event) }));
  for (const path of ["/search?q=alice", "/customers/users-" + id(401), "/new-counts", "/export/contacts"]) assert.equal((await request(path)).status, 401, path);
  const owner = await login(request);
  const get = async (path, expected = 200) => {
    const response = await request(path, { cookie: owner.cookie });
    const value = await response.json();
    assert.equal(response.status, expected, path + " " + JSON.stringify(value).slice(0, 200));
    assert.doesNotMatch(JSON.stringify(value), /withheld-|hidden-fixture|"owner"|"sessionId"|"ipHash"|private-fixture-ip/);
    return value.data ?? value;
  };
  const group = (result, kind) => result.groups.find((item) => item.kind === kind);

  await t.test("search", async () => {
    const found = await get("/search?q=ALICE");
    assert.equal(group(found, "users").items[0].title, "Fixture Alice");
    assert.equal(group(found, "contacts").items[0].id, String(id(601)));
    assert.equal(group(found, "bookings").items.length, 2);
    assert.equal(group(found, "legacy-payments").items.length, 1);
    assert.equal(found.people.length, 1);
    assert.equal(found.people[0].reference, "users-" + id(401));
    assert.deepEqual(found.people[0].kinds, ["users", "contacts", "bookings", "legacy-payments", "newsletters"]);
    assert.equal(group(await get("/search?q=order_fixture461"), "transactions").items[0].id, String(id(461)));
    assert.equal(group(await get("/search?q=" + encodeURIComponent("[literal]")), "chats").items[0].id, uid(1));
    const many = group(await get("/search?q=archive"), "contacts");
    assert.equal(many.items.length, 5);
    assert.equal(many.more, false);
    // Regular expression characters are plain text.
    assert.ok((await get("/search?q=" + encodeURIComponent(".*"))).groups.every((item) => item.items.length === 0));
    for (const query of ["", "?q=a", "?q=" + "a".repeat(101), "?q=alice&limit=500"]) await get("/search" + query, 400);
  });

  await t.test("customer history", async () => {
    const alice = await get("/customers/users-" + id(401));
    assert.equal(alice.email, "alice@example.test");
    assert.equal(alice.account.id, String(id(401)));
    const ids = (kind) => alice.timeline.filter((item) => item.kind === kind).map((item) => item.id);
    assert.deepEqual(ids("contacts"), [String(id(601))]);
    assert.deepEqual(ids("bookings").sort(), [String(id(471)), String(id(604))]);
    assert.deepEqual(ids("transactions").sort(), [String(id(461)), String(id(606))]);
    assert.equal(ids("activity").length, 2);
    assert.equal(ids("blog-supports").length, 2);
    assert.equal(alice.timeline.find((item) => item.id === String(id(471))).match, "account");
    assert.equal(alice.timeline.find((item) => item.id === String(id(604))).match, "email");
    // The unverified USD record is reported, never added to the INR total.
    assert.deepEqual(alice.paid, { paise: "12345", count: 2, unverified: 1 });
    const times = alice.timeline.map((item) => Date.parse(item.at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    // Every record of the same person opens the same history.
    for (const reference of ["contacts-" + id(601), "newsletters-" + id(602), "legacy-payments-" + id(603), "bookings-" + id(604), "transactions-" + id(461)]) {
      const other = await get("/customers/" + reference);
      assert.equal(other.account.id, String(id(401)), reference);
      assert.equal(other.timeline.length, alice.timeline.length, reference);
    }
    assert.equal((await get("/customers/bookings-" + id(605))).account.id, String(id(402)));
    const visitor = await get("/customers/contacts-" + id(411));
    assert.equal(visitor.account, null);
    assert.equal(visitor.timeline.length, 1);
    // Records without an email are never grouped with each other.
    assert.deepEqual((await get("/customers/contacts-" + id(413))).timeline.map((item) => item.id), [String(id(413))]);
    await get("/customers/users-" + id(999), 404);
    for (const reference of ["users", "users-12", "activity-" + id(451), "chats-" + uid(1)]) await get("/customers/" + reference, 400);
  });

  await t.test("new counts", async () => {
    const first = await get("/new-counts");
    assert.deepEqual(first.counts, { contacts: null, bookings: null, transactions: null });
    assert.ok(Date.parse(first.checkedAt));
    const since = "2026-11-24T18:29:59.500Z";
    assert.deepEqual((await get(`/new-counts?contacts=${since}&bookings=${since}&transactions=${since}`)).counts, { contacts: 2, bookings: 3, transactions: 2 });
    assert.equal((await get("/new-counts?contacts=2026-11-25T04:00:00.000Z")).counts.contacts, 0);
    for (const query of ["contacts=yesterday", "contacts=2026-13-45T00:00:00.000Z", "users=" + since]) await get("/new-counts?" + query, 400);
  });

  await t.test("export", async () => {
    const contacts = await get("/export/contacts?status=unread");
    assert.equal(contacts.total, 2);
    assert.equal(contacts.truncated, false);
    assert.equal(contacts.rows[0][contacts.columns.indexOf("Received (IST)")], "2026-11-25 09:30:00");
    assert.equal(contacts.rows[0][contacts.columns.indexOf("Message")], "Second message");
    const transactions = await get("/export/transactions?range=all");
    const amount = transactions.rows.map((row) => [row[transactions.columns.indexOf("Amount (INR)")], row[transactions.columns.indexOf("Amount check")]]);
    assert.deepEqual(amount.sort(), [["", "currency_unverified"], ["123.45", "ok"], ["123.45", "ok"]]);
    assert.equal((await get("/export/bookings?range=all&paymentStatus=paid")).total, 2);
    assert.equal((await get("/export/newsletters")).rows.length, 4);
    for (const value of [transactions, contacts]) assert.ok(value.rows.every((row) => row.length === value.columns.length && row.every((item) => typeof item === "string")));
    await get("/export/users", 404);
    await get("/export/constructor", 404);
    for (const path of ["contacts?page=2", "contacts?pageSize=5", "bookings?view=review", "contacts?unknown=1"]) await get("/export/" + path, 400);
    assert.equal(logs.filter((event) => event.type === "data_exported").length, 4);
  });

  for (const path of ["/search", "/customers/users-" + id(401), "/new-counts", "/export/contacts"]) {
    assert.equal((await request(path, { method: "POST", cookie: owner.cookie, csrf: owner.csrf })).status, 403, path);
  }
});

test("search and customer sources fail independently", async (t) => {
  const { fixtureConfig } = require("./auth-fixture");
  const db = { get: () => null, status: () => ({ primary: "unavailable", chat: "not_configured" }) };
  const request = await http(t, createApp({ config: await fixtureConfig(), db, log: () => {} }));
  const { cookie } = await login(request);
  const response = await request("/search?q=alice", { cookie });
  assert.equal(response.status, 200);
  assert.ok((await response.json()).data.groups.every((group) => group.status === "unavailable"));
  const counts = await request("/new-counts?contacts=2026-11-25T04:00:00.000Z", { cookie });
  assert.equal((await counts.json()).data.counts.contacts, null);
  assert.equal((await request("/customers/users-000000000000000000000001", { cookie })).status, 503);
});
