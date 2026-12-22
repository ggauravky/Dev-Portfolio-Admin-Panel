const { maxTimeMS } = require("../repositories/reads");
const { transactionQuery, bookingQuery, only } = require("../payments/query");
const { money } = require("../payments/model");
const { createChatAccess } = require("../chat/access");
const { asyncRoute, send, invalid, missing } = require("../utils/http");

// Read-only views that combine several Portfolio collections: search, one customer's history,
// counts of new records, and rows for CSV export.
const paths = ["search", "customers", "new-counts", "export"];
const groupLimit = 5;
const historyLimit = 100;
const newLimit = 100;
const exportLimit = 5000;
const exportBytes = 3_500_000; // Vercel limits a function response to 4.5 MB.

const collections = { users: "users", contacts: "contacts", newsletters: "newsletters", bookings: "bookings",
  transactions: "paymenttransactions", "legacy-payments": "supportpayments", activity: "activityevents", "blog-supports": "supports" };
const scope = (kind) => kind === "transactions" ? { provider: "razorpay" } : {};
const fields = (list) => Object.fromEntries(list.split(" ").map((key) => [key, 1]));
const text = (value, max = 200) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
const email = (value) => { const clean = text(value, 254); return clean && /^[^\s@]+@[^\s@]+$/.test(clean) ? clean.toLowerCase() : null; };
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const date = (value) => value instanceof Date && Number.isFinite(+value) ? value : null;

const searches = {
  users: { match: "displayName name givenName familyName email", read: "displayName name email createdAt",
    show: (r) => ({ title: text(r.displayName) || text(r.name), detail: text(r.email) }) },
  contacts: { match: "name email subject message", read: "name email subject status createdAt",
    show: (r) => ({ title: text(r.subject), detail: text(r.name) || text(r.email), status: text(r.status, 40) }) },
  bookings: { match: "name email service", exact: "orderId paymentId", read: "name email service paymentStatus createdAt",
    show: (r) => ({ title: text(r.service), detail: text(r.name) || text(r.email), status: text(r.paymentStatus, 40) }) },
  transactions: { match: "customerName contributorName email serviceName internalReference", exact: "razorpayOrderId razorpayPaymentId receiptNumber",
    read: "customerName contributorName email serviceName internalReference status createdAt",
    show: (r) => ({ title: text(r.internalReference) || text(r.serviceName), detail: text(r.customerName) || text(r.contributorName) || text(r.email), status: text(r.status, 40) }) },
  "legacy-payments": { match: "contributorName email", exact: "orderId paymentId", read: "contributorName email paymentStatus createdAt",
    show: (r) => ({ title: text(r.contributorName), detail: text(r.email), status: text(r.paymentStatus, 40) }) },
  newsletters: { match: "email", read: "email subscribed createdAt",
    show: (r) => ({ title: text(r.email), status: r.subscribed === true ? "active" : r.subscribed === false ? "unsubscribed" : null }) },
};
const personName = (r) => text(r.displayName) || text(r.name) || text(r.customerName) || text(r.contributorName);

const history = {
  users: { read: "displayName name email createdAt", items: () => [{ title: "Account registered" }] },
  contacts: { read: "email subject message status createdAt",
    items: (r) => [{ title: text(r.subject) || "Contact message", detail: text(r.message, 180), status: text(r.status, 40) }] },
  newsletters: { read: "email subscribed subscribedAt unsubscribedAt createdAt", items: (r) => [
    { title: "Newsletter subscription", at: date(r.subscribedAt) || date(r.createdAt), status: r.subscribed === true ? "active" : r.subscribed === false ? "unsubscribed" : null },
    ...(date(r.unsubscribedAt) ? [{ title: "Newsletter unsubscribed", at: r.unsubscribedAt }] : []),
  ] },
  bookings: { owner: "userId", read: "userId email service preferredDate preferredTime paymentStatus createdAt",
    items: (r) => [{ title: text(r.service) || "Booking", preferredDate: date(r.preferredDate), detail: text(r.preferredTime, 40), status: text(r.paymentStatus, 40) }] },
  transactions: { owner: "userId", read: "userId email flowType serviceName internalReference amount amountPaise currency status createdAt",
    items: (r) => { const { paise, issue } = money(r); return [{ title: r.flowType === "support" ? "Support payment" : text(r.serviceName) || "Service payment",
      detail: text(r.internalReference), status: text(r.status, 40), paise, amountIssue: issue }]; } },
  "legacy-payments": { read: "email paymentStatus createdAt", items: (r) => [{ title: "Legacy support payment", status: text(r.paymentStatus, 40) }] },
  activity: { owner: "userId", email: "userEmail", read: "userId userEmail title actionType status createdAt",
    items: (r) => [{ title: text(r.title) || "Activity event", detail: text(r.actionType, 80), status: text(r.status, 40) }] },
  "blog-supports": { owner: "userId", email: null, read: "userId blogSnapshot.title createdAt",
    items: (r) => [{ title: "Supported a blog article", detail: text(r.blogSnapshot?.title) }] },
};
const anchors = ["users", "contacts", "newsletters", "bookings", "transactions", "legacy-payments"];

const istTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "medium" });
const istDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short" });
const when = (key) => (r) => date(r[key]) ? istTime.format(r[key]) : "";
const cell = (key) => (r) => ["string", "number", "boolean"].includes(typeof r[key]) ? String(r[key]) : "";
const rupees = (r) => { const { paise } = money(r); return paise === null ? "" : `${BigInt(paise) / 100n}.${String(BigInt(paise) % 100n).padStart(2, "0")}`; };
const recordId = ["Record ID", (r) => String(r._id)];
const exportSpecs = {
  contacts: { read: "name email subject message status createdAt updatedAt", columns: [["Received (IST)", when("createdAt")], ["Name", cell("name")],
    ["Email", cell("email")], ["Subject", cell("subject")], ["Message", cell("message")], ["Status", cell("status")], recordId] },
  newsletters: { read: "email subscribed subscribedAt unsubscribedAt createdAt", columns: [["Email", cell("email")],
    ["State", (r) => r.subscribed === true ? "Active" : r.subscribed === false ? "Unsubscribed" : "Unknown"],
    ["Subscribed (IST)", when("subscribedAt")], ["Unsubscribed (IST)", when("unsubscribedAt")], ["Created (IST)", when("createdAt")], recordId] },
  bookings: { query: bookingQuery, read: "name email phone service preferredDate preferredTime projectBrief amount paymentProvider paymentStatus paidAt orderId paymentId createdAt",
    columns: [["Created (IST)", when("createdAt")], ["Name", cell("name")], ["Email", cell("email")], ["Phone", cell("phone")], ["Service", cell("service")],
      ["Preferred date", (r) => date(r.preferredDate) ? istDate.format(r.preferredDate) : ""], ["Preferred time", cell("preferredTime")],
      ["Project brief", cell("projectBrief")], ["Recorded amount", cell("amount")], ["Provider", cell("paymentProvider")], ["Payment status", cell("paymentStatus")],
      ["Paid (IST)", when("paidAt")], ["Order ID", cell("orderId")], ["Payment ID", cell("paymentId")], recordId] },
  transactions: { query: transactionQuery, read: "internalReference flowType customerName contributorName email phone serviceName amount amountPaise currency status paidAt razorpayOrderId razorpayPaymentId receiptNumber createdAt",
    columns: [["Created (IST)", when("createdAt")], ["Reference", cell("internalReference")], ["Flow", cell("flowType")],
      ["Name", (r) => cell("customerName")(r) || cell("contributorName")(r)], ["Email", cell("email")], ["Phone", cell("phone")], ["Service", cell("serviceName")],
      ["Amount (INR)", rupees], ["Amount check", (r) => money(r).issue || "ok"], ["Status", cell("status")], ["Paid (IST)", when("paidAt")],
      ["Order ID", cell("razorpayOrderId")], ["Payment ID", cell("razorpayPaymentId")], ["Receipt number", cell("receiptNumber")], recordId] },
};

function createInsights(registry, db, now) {
  const chatAccess = createChatAccess(db);
  const read = (kind, filter, projection, limit) => registry.access(collections[kind], (c) =>
    c.find(filter, { projection: { _id: 1, ...fields(projection) }, maxTimeMS }).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray());

  async function search(query) {
    only(query, ["q"]);
    const term = query.q?.trim() || "";
    if (term.length < 2 || term.length > 100) throw invalid("Enter 2 to 100 characters");
    const pattern = { $regex: escape(term), $options: "i" };
    const matches = (spec) => ({ $or: [...spec.match.split(" ").map((key) => ({ [key]: pattern })), ...(spec.exact?.split(" ") || []).map((key) => ({ [key]: term }))] });
    const people = new Map();
    const [records, chats] = await Promise.all([
      Promise.all(Object.entries(searches).map(async ([kind, spec]) => {
        const found = await registry.optional(() => read(kind, { ...scope(kind), ...matches(spec) }, spec.read, groupLimit + 1));
        return { kind, status: found.status, rows: found.data || [] };
      })),
      registry.optional(() => chatAccess.run("chat_turns", (c) => c.find(matches({ match: "question answer" }), { projection: { _id: 1, question: 1, createdAt: 1 }, maxTimeMS })
        .sort({ createdAt: -1, _id: -1 }).limit(groupLimit + 1).toArray())),
    ]);
    // "searches" lists registered users first, so a person's link prefers their account.
    for (const { kind, rows } of records) for (const row of rows) {
      const key = email(row.email);
      if (!key) continue;
      const person = people.get(key) || { reference: kind + "-" + row._id, email: key, name: null, kinds: [] };
      person.name ||= personName(row);
      if (!person.kinds.includes(kind)) person.kinds.push(kind);
      people.set(key, person);
    }
    const group = (kind, status, rows, show) => ({ kind, status, more: rows.length > groupLimit,
      items: rows.slice(0, groupLimit).map((row) => ({ id: String(row._id), at: date(row.createdAt), ...show(row) })) });
    return { people: [...people.values()].slice(0, 8), groups: [
      ...records.map(({ kind, status, rows }) => group(kind, status, rows, searches[kind].show)),
      group("chats", chats.status, chats.data || [], (r) => ({ title: text(r.question, 160) })),
    ] };
  }

  async function customer(reference, query) {
    only(query, []);
    const [, kind, value] = /^([a-z-]+)-([a-f\d]{24})$/i.exec(reference) || [];
    if (!anchors.includes(kind)) throw invalid("Invalid customer reference");
    const _id = registry.identifier(value);
    const [anchor] = await read(kind, { _id, ...scope(kind) }, "displayName name customerName contributorName email emailVerified lastLoginAt createdAt userId", 1);
    if (!anchor) throw missing();
    const account = kind === "users" ? anchor : (await read("users", anchor.userId ? { _id: anchor.userId } :
      email(anchor.email) ? { email: new RegExp("^" + escape(email(anchor.email)) + "$", "i") } : { _id: null },
    "displayName name email emailVerified lastLoginAt createdAt", 1))[0];
    const userId = account?._id || anchor.userId || null;
    const address = email(account?.email) || email(anchor.email);
    const exactEmail = address && new RegExp("^\\s*" + escape(address) + "\\s*$", "i");
    const same = (row) => userId && row.userId && String(row.userId) === String(userId);

    const sources = await Promise.all(Object.entries(history).map(async ([name, spec]) => {
      const any = [];
      if (name === kind) any.push({ _id });
      if (name === "users") { if (account) any.push({ _id: account._id }); } else {
        if (spec.owner && userId) any.push({ [spec.owner]: userId });
        // An email match never pulls in a record that already belongs to a different account.
        if (exactEmail && spec.email !== null) any.push({ [spec.email || "email"]: exactEmail, ...(spec.owner && account ? { [spec.owner]: null } : {}) });
      }
      if (!any.length) return { kind: name, status: "available", rows: [] };
      const found = await registry.optional(() => read(name, { ...scope(name), $or: any }, spec.read, historyLimit + 1));
      return { kind: name, status: found.status, rows: found.data || [] };
    }));
    const timeline = sources.flatMap(({ kind: name, rows }) => rows.slice(0, historyLimit).flatMap((row) => history[name].items(row).map((item) => ({
      kind: name, id: String(row._id), at: date(row.createdAt), ...item,
      match: name === "users" || same(row) ? "account" : address ? "email" : "record",
    })))).sort((a, b) => (b.at ? +b.at : -Infinity) - (a.at ? +a.at : -Infinity) || 0);
    const payments = sources.find((source) => source.kind === "transactions");
    const paid = payments.rows.filter((row) => row.status === "paid").map(money);
    return { reference: kind + "-" + String(_id),
      name: personName(account || {}) || personName(anchor), email: address,
      account: account ? { id: String(account._id), emailVerified: account.emailVerified ?? null, createdAt: date(account.createdAt), lastLoginAt: date(account.lastLoginAt) } : null,
      paid: payments.status !== "available" || payments.rows.length > historyLimit ? null :
        { paise: String(paid.reduce((sum, { paise }) => sum + BigInt(paise || 0), 0n)), count: paid.length, unverified: paid.filter(({ issue }) => issue).length },
      sources: sources.map(({ kind: name, status, rows }) => ({ kind: name, status, count: status === "available" ? Math.min(rows.length, historyLimit) : null, more: rows.length > historyLimit })),
      timeline };
  }

  async function newCounts(query) {
    const kinds = ["contacts", "bookings", "transactions"];
    only(query, kinds);
    const checkedAt = new Date();
    const since = Object.fromEntries(kinds.map((kind) => {
      if (query[kind] === undefined) return [kind, null];
      const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(query[kind]) ? new Date(query[kind]) : null;
      if (!at || !Number.isFinite(+at)) throw invalid("Invalid timestamp");
      return [kind, at];
    }));
    const counts = Object.fromEntries(await Promise.all(kinds.map(async (kind) => {
      if (!since[kind]) return [kind, null];
      const found = await registry.optional(() => registry.access(collections[kind], (c) =>
        c.countDocuments({ ...scope(kind), createdAt: { $gt: since[kind] } }, { limit: newLimit, maxTimeMS })));
      return [kind, found.data ?? null];
    })));
    return { checkedAt, limit: newLimit, counts };
  }

  async function exportRows(kind, query) {
    if (!Object.hasOwn(exportSpecs, kind)) throw missing();
    for (const key of ["page", "pageSize", "limit", "skip"]) if (query[key] !== undefined) throw invalid("Unsupported query parameter");
    if (kind === "bookings" && query.view === "review") throw invalid("This view cannot be exported");
    const spec = exportSpecs[kind];
    const { filter, sort } = spec.query ? spec.query(query, now()) : registry.query(kind, query);
    const [rows, total] = await registry.access(collections[kind], (c) => Promise.all([
      c.find(filter, { projection: { _id: 1, ...fields(spec.read) }, maxTimeMS }).sort(sort).limit(exportLimit).toArray(),
      c.countDocuments(filter, { maxTimeMS }),
    ]));
    const values = [];
    let size = 0;
    for (const row of rows) {
      const line = spec.columns.map(([, value]) => value(row));
      size += Buffer.byteLength(JSON.stringify(line)) + 1;
      if (size > exportBytes) break;
      values.push(line);
    }
    return { columns: spec.columns.map(([title]) => title), rows: values, total, truncated: values.length < total };
  }

  return { search, customer, newCounts, exportRows };
}

function insights(router, { registry, db, auth, security, now }) {
  const views = createInsights(registry, db, now);
  router.get("/search", auth, asyncRoute(async (req, res) => send(res, await views.search(req.query))));
  router.get("/customers/:reference", auth, asyncRoute(async (req, res) => send(res, await views.customer(req.params.reference, req.query))));
  router.get("/new-counts", auth, asyncRoute(async (req, res) => send(res, await views.newCounts(req.query))));
  router.get("/export/:kind", auth, asyncRoute(async (req, res) => {
    const data = await views.exportRows(req.params.kind, req.query);
    security.dataExported(req);
    send(res, data);
  }));
}

module.exports = { insights, insightPaths: paths };
