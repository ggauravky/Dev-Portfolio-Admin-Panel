import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Workspace } from "./Shared";
import { getCustomer } from "../../../services/api";
import { useResource } from "../../../hooks/useResource";
import { LoadState } from "../../../components/data/Controls";
import { EditorialSection, MetricStrip } from "../../../components/data/Editorial";
import { Badge, Fields, linkClass, RecordLink } from "../../../components/data/Records";
import { displayDate, words } from "../../../components/data/format";
import { formatPaise } from "../../../components/data/money";
import { CopyAction } from "../../../components/ui/CopyAction";
import { control } from "../../../components/ui/Primitives";
import { SearchPanel } from "../../../components/search/SearchPanel";
import { kindLabels, recordPath } from "../../../components/search/links";

const preferred = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const detail = (item) => [item.preferredDate && "Preferred " + preferred.format(new Date(item.preferredDate)),
  item.kind === "activity" ? item.detail && words(item.detail) : item.detail].filter(Boolean).join(" · ");
const labels = { ...kindLabels, users: "Account" };
const emailOnly = { email: "Matched by email only", record: "No email recorded" };

function Timeline({ items }) {
  if (!items.length) return <p className="text-muted">No records of this type.</p>;
  return <ol className="editorial-index" aria-label="Customer history, newest first">
    {items.map((item, index) => <li key={item.kind + item.id + index} className="inbox-row">
      <div className="min-w-0"><Link className={linkClass} to={recordPath(item.kind, item)}>{item.title}</Link>
        <p className="mt-1 text-small text-muted">{labels[item.kind]}{emailOnly[item.match] ? " · " + emailOnly[item.match] : ""}</p>
        {detail(item) && <p className="mt-1 text-small break-words">{detail(item)}</p>}</div>
      <div className="inbox-meta">
        {item.kind === "transactions" && <span className="font-mono">{item.amountIssue ? "Check amount" : formatPaise(item.paise)}</span>}
        {item.status && <Badge value={item.status} />}
        {item.at ? <time dateTime={item.at}>{displayDate(item.at)}</time> : <span>Date unavailable</span>}</div>
    </li>)}
  </ol>;
}

function History({ data }) {
  const [kind, setKind] = useState("");
  const source = Object.fromEntries(data.sources.map((item) => [item.kind, item]));
  const count = (name) => source[name].count === null ? null : source[name].count + (source[name].more ? "+" : "");
  const unavailable = data.sources.filter((item) => item.status !== "available");
  const limited = data.sources.filter((item) => item.more);
  const kinds = data.sources.filter((item) => item.count > 0).map((item) => item.kind);
  return <>
    <EditorialSection title={data.name || data.email || "Name unrecorded"}>
      <Fields fields={[["Email", data.email], ["Portfolio account", data.account ? <RecordLink kind="users" id={data.account.id}>Open account</RecordLink> : "No registered account"],
        ["Email verification", data.account ? data.account.emailVerified === true ? "Verified" : data.account.emailVerified === false ? "Unverified" : "Unknown" : null],
        ["Registered", data.account && displayDate(data.account.createdAt)], ["Last recorded login", data.account && displayDate(data.account.lastLoginAt)]]} />
      <CopyAction value={data.email} label="Email" />
    </EditorialSection>
    <MetricStrip label="Customer totals" items={[
      { title: "Messages", value: count("contacts") }, { title: "Bookings", value: count("bookings") },
      { title: "Payment attempts", value: count("transactions") },
      { title: "Recorded paid", value: data.paid && formatPaise(data.paid.paise),
        context: data.paid?.unverified ? `Razorpay · ${data.paid.unverified} paid with an unverified amount, not added` : "Razorpay · legacy payments not added" },
    ]} />
    <EditorialSection title="History" description="Newest first. Email matches come from forms anyone can fill in, so they do not prove who sent them.">
      <div className="workspace-tabs mb-3" role="group" aria-label="Record type">
        {["", ...kinds].map((name) => <button type="button" key={name} aria-pressed={kind === name} onClick={() => setKind(name)}>{name ? labels[name] : "Everything"}</button>)}
      </div>
      <Timeline items={kind ? data.timeline.filter((item) => item.kind === kind) : data.timeline} />
      {limited.length > 0 && <p className="mt-3 text-small text-muted">Showing the latest 100 for: {limited.map((item) => labels[item.kind]).join(", ")}.</p>}
      {unavailable.length > 0 && <p className="mt-3 text-small text-muted">Could not read: {unavailable.map((item) => labels[item.kind]).join(", ")}.</p>}
      <p className="mt-3 text-small text-muted">AI chats are stored without a name, email or account, so they cannot be linked to a customer.</p>
    </EditorialSection>
  </>;
}

function Customer({ reference }) {
  const resource = useResource(getCustomer, reference);
  return <div className="space-y-4">
    <div><button type="button" className={control} onClick={resource.refresh}>Refresh record</button></div>
    <LoadState resource={resource} />
    {resource.data && <History data={resource.data} />}
  </div>;
}

export default function CustomerPage() {
  const { id } = useParams();
  return <Workspace title="Customers" description={id ? undefined : "Find a person to see their messages, bookings, payments and account activity together."}>
    {id ? <Customer key={id} reference={id} /> : <SearchPanel />}
  </Workspace>;
}
