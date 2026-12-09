import React, { useRef } from "react";
import "./IntegrityReport.css";

export function integrityCount(row) {
  if (row.tab_event_count == null || row.tab_event_count === "") return null;
  const n = Number(row.tab_event_count);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
const threshold = (row) => {
  if (row.integrity_policy === "AUTO_FINISH") return 1;
  if (row.integrity_policy === "MONITOR_ONLY" || row.integrity_policy === "OFF") return null;
  const n = Number(row.tab_warning_limit);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const stateOf = (row) => {
  if (row.monitor_tabs === false) return "off";
  const count = integrityCount(row);
  if (row.monitor_tabs !== true || count === null) return "unknown";
  if (count === 0) return "zero";
  return threshold(row) !== null && (row.integrity_policy === "WARNING" ? count > threshold(row) : count >= threshold(row)) ? "threshold" : "events";
};
export function integrityMatches(row, filter) {
  const state = stateOf(row);
  return (
    filter === "all" ||
    (filter === "events" ? ["events", "threshold"].includes(state) : state === filter)
  );
}
export function integrityLabel(row) {
  return {
    off: "Nemonitorizat",
    unknown: "Date indisponibile",
    zero: "Fără evenimente înregistrate",
    events: "Cu evenimente",
    threshold: "Prag atins",
  }[stateOf(row)];
}
const policyLabel = (p) => ({OFF:"Părăsire permisă",MONITOR_ONLY:"Monitorizare",WARNING:"Avertizare",AUTO_FINISH:"Finalizare imediată"})[p] || "Necunoscută (istoric)";
const kindLabel = (k) => ({PAGE_HIDDEN:"Filă ascunsă",PAGE_LEFT:"Părăsirea paginii",PAGE_REOPENED:"Redeschidere / schimbare sesiune"})[k] || "Eveniment de integritate (istoric)";
const actionLabel = (a) => ({RECORDED:"Înregistrat",WARNED:"Avertisment",FINALIZED:"Finalizare automată"})[a] || "Necunoscută (istoric)";
const dateText = (value) => {
  const d = new Date(value);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("ro-RO", {
        timeZone: "Europe/Chisinau",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
};
const csvCell = (value) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]|^[\t\r\n]/, "'$&")
    .replace(/"/g, '""')}"`;
export default function IntegrityReport({ row, name, title }) {
  const ref = useRef(null);
  const state = stateOf(row);
  const count = integrityCount(row);
  const limit = threshold(row);
  const times = Array.isArray(row.tab_event_times) ? row.tab_event_times : [];
  const events = Array.isArray(row.integrity_events) && row.integrity_events.length ? row.integrity_events : times.map(t=>({created_at:t}));
  const canReport = (row.monitor_tabs === true || count > 0) && count !== null;
  const exportReport = () => {
    const lines = [
      [
        "Încercare",
        "Participant",
        "Test",
        "Status",
        "Total evenimente",
        "Prag",
        "Evenimente incluse",
        "Data/ora (Europe/Chisinau)", "Politica încercării", "Tip eveniment", "Politica evenimentului", "Nr. incident", "Acțiune", "Motiv finalizare",
      ],
      ...(events.length ? events : [null]).map((event) => [
        row.attempt_id ?? row.id,
        name,
        title,
        integrityLabel(row),
        count,
        limit,
        events.length,
        event ? dateText(event.created_at) : "",
        policyLabel(row.integrity_policy),
        event ? kindLabel(event.event_kind) : "",
        event ? policyLabel(event.applied_policy) : "",
        event?.event_number,
        event ? actionLabel(event.action_taken) : "",
        row.completion_reason,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + lines.map((line) => line.map(csvCell).join(";")).join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `BORDER-integritate-${row.attempt_id ?? row.id ?? "raport"}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <button
        type="button"
        className={`pt-integrity-badge is-${state}`}
        disabled={!canReport}
        onClick={() => ref.current?.showModal()}
        title={integrityLabel(row)}
      >
        {canReport ? `${count} evenimente` : integrityLabel(row)}
        {state === "threshold" && <span> · Prag atins</span>}
      </button>
      {canReport && (
        <dialog
          ref={ref}
          className="pt-integrity-dialog"
          onClick={(e) => {
            if (e.target === e.currentTarget) ref.current?.close();
          }}
          aria-label="Raport de integritate"
        >
          <div className="pt-integrity-content">
            <header>
              <div>
                <h2>Raport de integritate</h2>
                <p>
                  {name} · {title || "Test profesional"}
                </p>
              </div>
              <button
                type="button"
                className="pt-integrity-close"
                onClick={() => ref.current?.close()}
                aria-label="Închide raportul"
              >
                ×
              </button>
            </header>
            <div className="pt-integrity-metrics">
              <div>
                <small>Evenimente înregistrate</small>
                <strong>{count}</strong>
              </div>
              <div>
                <small>{row.integrity_policy === "WARNING" ? "Avertismente permise" : "Prag"}</small>
                <strong>{limit ?? "—"}</strong>
              </div>
            </div>
            <p className={`pt-integrity-state is-${state}`}>{integrityLabel(row)}</p>
            <p>Politica: {policyLabel(row.integrity_policy)} · Motiv finalizare: {row.completion_reason || "—"}</p>
            <h3>Istoricul evenimentelor</h3>
            {count > events.length && (
              <p>
                Se afișează {events.length} dintre cele {count} evenimente (maximum 100, cele mai
                recente).
              </p>
            )}
            {events.length ? (
              <ol className="pt-integrity-events">
                {events.map((event, i) => (
                  <li key={`${event.created_at}-${i}`}>
                    <span>{event.event_number ? `#${event.event_number} · ` : ""}{kindLabel(event.event_kind)} · {actionLabel(event.action_taken)}</span>
                    <time>{dateText(event.created_at)}</time>
                  </li>
                ))}
              </ol>
            ) : (
              <p>
                {count === 0
                  ? "Nu există evenimente înregistrate."
                  : "Istoricul nu este disponibil."}
              </p>
            )}
            <p className="pt-integrity-note">
              Evenimentele de vizibilitate nu dovedesc copierea și nu indică site-ul accesat sau
              durata petrecută în afara testului. Pot exista evenimente neînregistrate.
            </p>
            <footer>
              <button type="button" onClick={exportReport}>
                Exportă istoricul afișat (CSV)
              </button>
              <button type="button" onClick={() => ref.current?.close()}>
                Închide
              </button>
            </footer>
          </div>
        </dialog>
      )}
    </>
  );
}
