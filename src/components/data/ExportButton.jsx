import { useEffect, useRef, useState } from "react";
import { exportRecords } from "../../services/api";
import { Button } from "../ui/Primitives";
import { csvName, toCsv } from "./csv";
import { number } from "./format";

export function ExportButton({ kind, params, disabled }) {
  const [state, setState] = useState({});
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function download() {
    controller.current?.abort();
    const current = controller.current = new AbortController();
    setState({ loading: true });
    try {
      const { data } = await exportRecords(kind, params, current.signal);
      if (current.signal.aborted) return;
      if (!data.rows.length) return setState({ notice: "No matching records to export." });
      const url = URL.createObjectURL(new Blob([toCsv(data.columns, data.rows)], { type: "text/csv;charset=utf-8" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: csvName(kind) });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState({ notice: data.truncated ? `Exported ${number(data.rows.length)} of ${number(data.total)} records. Narrow the filters to export the rest.` :
        `Exported ${number(data.rows.length)} ${data.rows.length === 1 ? "record" : "records"}.` });
    } catch (error) {
      if (!current.signal.aborted) setState({ notice: error.message, failed: true });
    }
  }

  return <>
    <Button onClick={download} loading={state.loading} disabled={disabled}>{state.loading ? "Exporting…" : "Export CSV"}</Button>
    {state.notice && <p role={state.failed ? "alert" : "status"} className={`self-center text-small ${state.failed ? "text-error" : "text-muted"}`}>{state.notice}</p>}
  </>;
}
