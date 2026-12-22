import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { searchRecords } from "../../services/api";
import { useResource } from "../../hooks/useResource";
import { queryString } from "../data/query";
import { displayDate } from "../data/format";
import { Badge } from "../data/Records";
import { InlineAlert, control } from "../ui/Primitives";
import { customerPath, kindLabels, recordPath } from "./links";

export function SearchPanel({ onNavigate }) {
  const [text, setText] = useState("");
  const root = useRef(null);
  const term = text.trim();
  const enabled = term.length >= 2;
  const { data, error, pending } = useResource(searchRecords, queryString({ q: term }), { enabled, delay: 250 });
  const groups = data?.groups.filter((group) => group.items.length) || [];
  const unavailable = data?.groups.filter((group) => group.status !== "available") || [];
  const empty = data && !groups.length && !data.people.length;

  // Arrow keys move through the results; Enter in the box opens the first one.
  function move(event) {
    const links = [...root.current.querySelectorAll("a[data-result]")];
    const index = links.indexOf(document.activeElement);
    if (event.key === "Enter" && index < 0 && links.length && !event.nativeEvent.isComposing) {
      event.preventDefault();
      links[0].click();
    } else if (["ArrowDown", "ArrowUp"].includes(event.key) && links.length) {
      event.preventDefault();
      const next = index + (event.key === "ArrowDown" ? 1 : -1);
      if (next < 0) root.current.querySelector("input").focus();
      else links[Math.min(next, links.length - 1)].focus();
    }
  }

  return <div ref={root} onKeyDown={move} className="grid min-w-0 gap-3">
    <label className="grid gap-1 text-sm">Name, email, service, order ID or message text
      <input type="search" data-initial-focus="" autoComplete="off" spellCheck="false" maxLength={100} className={control} value={text}
        onChange={(event) => setText(event.target.value)} />
    </label>
    <div role="status" className="text-small text-muted">
      {!enabled ? "Type at least 2 characters." : error ? "" : pending ? "Searching…" : empty ? "No matching records." :
        "Use the arrow keys to move through results and Enter to open one."}
    </div>
    {error && enabled && <InlineAlert tone="error">{error.message}</InlineAlert>}
    {data?.people.length > 0 && <section aria-label="People">
      <h3 className="workspace-kicker">People</h3>
      <ul className="editorial-index">{data.people.map((person) => <li key={person.reference}>
        <Link data-result="" to={customerPath(person.reference)} onClick={onNavigate} className="search-result">
          <span className="min-w-0"><strong>{person.name || person.email}</strong>{person.name && <span className="search-detail">{person.email}</span>}</span>
          <span className="search-detail">{person.kinds.map((kind) => kindLabels[kind]).join(", ")}</span>
        </Link></li>)}</ul>
    </section>}
    {groups.map((group) => <section key={group.kind} aria-label={kindLabels[group.kind]}>
      <h3 className="workspace-kicker">{kindLabels[group.kind]}{group.more ? ` · latest ${group.items.length}` : ""}</h3>
      <ul className="editorial-index">{group.items.map((item) => <li key={item.id}>
        <Link data-result="" to={recordPath(group.kind, item)} onClick={onNavigate} className="search-result">
          <span className="min-w-0"><strong>{item.title || "Untitled record"}</strong>{item.detail && <span className="search-detail">{item.detail}</span>}</span>
          <span className="search-meta">{item.status && <Badge value={item.status} />}{item.at && <time dateTime={item.at}>{displayDate(item.at)}</time>}</span>
        </Link></li>)}</ul>
    </section>)}
    {unavailable.length > 0 && <p className="text-small text-muted">Could not search: {unavailable.map((group) => kindLabels[group.kind]).join(", ")}.</p>}
  </div>;
}
