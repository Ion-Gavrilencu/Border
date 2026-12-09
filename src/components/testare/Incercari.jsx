import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Eye,
  Hourglass,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";
import "./Incercari.css";
import { TestingStats, TestingPagination } from "./TestingUI";
import IntegrityReport, { integrityMatches } from "./IntegrityReport";

const FINISHED = ["SUBMITTED", "EXPIRED", "FINISHED", "COMPLETED"];
const ACTIVE = ["STARTED", "IN_PROGRESS", "ACTIVE"];
const statusOf = (r) => String(r.status ?? r.attempt_status ?? "").toUpperCase();
const finished = (r) => FINISHED.includes(statusOf(r));
const active = (r) => ACTIVE.includes(statusOf(r));
const passedOf = (r) => {
  if (typeof r.passed === "boolean") return r.passed;
  if (typeof r.is_passed === "boolean") return r.is_passed;
  const v = String(r.result ?? "").toUpperCase();
  if (v === "PASSED") return true;
  if (v === "FAILED") return false;
  return null;
};
const percentOf = (r) => {
  const raw = r.percentage ?? r.score_percent;
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
};
const nameOf = (r) => r.user_name_snapshot || r.full_name || r.username || "Utilizator";
const dateOf = (r) => r.started_at || r.created_at || r.submitted_at || null;
const timeLabel = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("ro-RO", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};
const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
const durationOf = (r) => {
  const direct = r.duration_minutes ?? r.elapsed_minutes;
  if (direct != null && Number.isFinite(Number(direct))) return `${Math.round(Number(direct))} min`;
  if (r.started_at && (r.submitted_at || r.finished_at || r.completed_at)) {
    const ms = new Date(r.submitted_at || r.finished_at || r.completed_at) - new Date(r.started_at);
    if (Number.isFinite(ms) && ms >= 0) return `${Math.max(1, Math.round(ms / 60000))} min`;
  }
  return "—";
};
export default function Incercari({ ctx }) {
  const { attemptRows = [], attemptLoading, attemptError, navigate, openFinishedAttempt } = ctx;
  const [query, setQuery] = useState("");
  const [testFilter, setTestFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState("30");
  const [page, setPage] = useState(1);
  const [integrityFilter, setIntegrityFilter] = useState("all");
  const rows = Array.isArray(attemptRows) ? attemptRows : [];
  const summary = useMemo(() => {
    const evaluated = rows.filter((r) => finished(r) && passedOf(r) !== null);
    const passed = evaluated.filter((r) => passedOf(r) === true).length;
    const failed = evaluated.length - passed;
    const running = rows.filter(active).length;
    return {
      total: rows.length,
      passed,
      failed,
      running,
      rate: evaluated.length ? Math.round((passed * 100) / evaluated.length) : null,
    };
  }, [rows]);

  const tests = useMemo(
    () =>
      [...new Set(rows.map((r) => r.test_title).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ro"),
      ),
    [rows],
  );
  const users = useMemo(
    () => [...new Set(rows.map(nameOf))].sort((a, b) => a.localeCompare(b, "ro")),
    [rows],
  );
  const filtered = useMemo(
    () =>
      rows
        .filter((r) => {
          if (!integrityMatches(r, integrityFilter)) return false;
          const text = `${nameOf(r)} ${r.test_title ?? ""} ${r.category ?? ""}`.toLocaleLowerCase(
            "ro",
          );
          if (!text.includes(query.trim().toLocaleLowerCase("ro"))) return false;
          if (testFilter !== "all" && r.test_title !== testFilter) return false;
          if (userFilter !== "all" && nameOf(r) !== userFilter) return false;
          if (resultFilter === "passed" && passedOf(r) !== true) return false;
          if (resultFilter === "failed" && passedOf(r) !== false) return false;
          if (resultFilter === "active" && !active(r)) return false;
          if (resultFilter === "finished" && !finished(r)) return false;
          if (periodFilter !== "all") {
            const date = dateOf(r);
            if (!date || Number.isNaN(new Date(date).getTime())) return false;
            const diff = Date.now() - new Date(date).getTime();
            if (diff < 0 || diff > Number(periodFilter) * 86400000) return false;
          }
          return true;
        })
        .sort((a, b) => new Date(dateOf(b) || 0) - new Date(dateOf(a) || 0)),
    [rows, query, testFilter, userFilter, resultFilter, periodFilter, integrityFilter],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 6));
  const safePage = Math.min(page, pages);
  const visible = filtered.slice((safePage - 1) * 6, safePage * 6);
  const reset = () => {
    setQuery("");
    setTestFilter("all");
    setUserFilter("all");
    setResultFilter("all");
    setPeriodFilter("30");
    setIntegrityFilter("all");
    setPage(1);
  };
  const open = (r) => {
    const id = r.attempt_id ?? r.id;
    if (id == null) return;

    const encodedId = encodeURIComponent(id);

    if (finished(r)) {
      if (typeof openFinishedAttempt === "function") {
        openFinishedAttempt(r);
      } else {
        navigate(`/testare/incercari/${encodedId}/revizuire-manager`);
      }
      return;
    }

    navigate(`/testare/incercari/${encodedId}`);
  };
  const cards = [
    { title: "Total încercări", value: summary.total, icon: ClipboardCheck, color: "blue" },
    {
      title: "Promovate",
      value: summary.passed,
      icon: CheckCircle2,
      color: "green",
      extra: summary.rate == null ? null : `${summary.rate}%`,
    },
    {
      title: "Nepromovate",
      value: summary.failed,
      icon: XCircle,
      color: "red",
      extra: summary.rate == null ? null : `${100 - summary.rate}%`,
    },
    { title: "În desfășurare", value: summary.running, icon: Hourglass, color: "purple" },
  ];
  return (
    <div className="pt-ia-page">
      <TestingStats items={cards.map(({ title, value, icon, color, extra }) => ({ label: title, value, Icon: icon, tone: color, detail: extra }))} />
      <div className="pt-ia-layout">
        <main className="pt-ia-main">
          <section className="pt-ia-panel pt-ia-data">
            <div className="pt-ia-section-head"><div><h2>Istoricul încercărilor</h2><p>Consultă rezultatele și evenimentele de integritate.</p></div><span>{filtered.length} din {rows.length} încercări</span></div>
            <div className="pt-ia-filters">
              <label className="pt-ia-search">
                <Search size={19} />
                <input
                  aria-label="Caută încercări"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Caută după utilizator, test sau categorie..."
                />
              </label>
              <select
                aria-label="Filtrează după test"
                value={testFilter}
                onChange={(e) => {
                  setTestFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Toate testele</option>
                {tests.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrează după utilizator"
                value={userFilter}
                onChange={(e) => {
                  setUserFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Toți utilizatorii</option>
                {users.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrează după rezultat"
                value={resultFilter}
                onChange={(e) => {
                  setResultFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Toate rezultatele</option>
                <option value="passed">Promovate</option>
                <option value="failed">Nepromovate</option>
                <option value="active">În desfășurare</option>
                <option value="finished">Finalizate</option>
              </select>
              <select
                aria-label="Filtrează după perioadă"
                value={periodFilter}
                onChange={(e) => {
                  setPeriodFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="7">Ultimele 7 zile</option>
                <option value="30">Ultimele 30 zile</option>
                <option value="90">Ultimele 90 zile</option>
                <option value="all">Orice perioadă</option>
              </select>
              <select
                className="pt-integrity-filter"
                aria-label="Filtrează după integritate"
                value={integrityFilter}
                onChange={(e) => {
                  setIntegrityFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Toată integritatea</option>
                <option value="events">Cu evenimente</option>
                <option value="threshold">Prag atins</option>
                <option value="zero">Fără evenimente înregistrate</option>
                <option value="off">Nemonitorizate</option>
                <option value="unknown">Date indisponibile</option>
              </select>
              <button className="pt-ia-reset" type="button" onClick={reset}>
                <RotateCcw size={17} /> Resetează
              </button>
            </div>
            {attemptError && (
              <div className="pt-error" role="alert">
                {attemptError}
              </div>
            )}
            {attemptLoading ? (
              <div className="pt-loading">
                <span className="pt-spinner" /> Se încarcă încercările...
              </div>
            ) : (
              <>
                <div className="pt-ia-table-scroll">
                  <table className="pt-ia-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Utilizator</th>
                        <th>Test</th>
                        <th>Data începerii</th>
                        <th>Durată</th>
                        <th>Scor</th>
                        <th>Rezultat</th>
                        <th>Status</th>
                        <th>Integritate</th>
                        <th>Acțiuni</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((r, i) => {
                        const p = passedOf(r);
                        const score = percentOf(r);
                        return (
                          <tr key={`${r.version_id ?? "v"}-${r.attempt_id ?? r.id ?? i}`}>
                            <td>{(safePage - 1) * 6 + i + 1}</td>
                            <td>
                              <div className="pt-ia-person">
                                <span className="pt-ia-avatar">{initials(nameOf(r))}</span>
                                <strong>{nameOf(r)}</strong>
                              </div>
                            </td>
                            <td>
                              <strong>{r.test_title || "Test profesional"}</strong>
                              {r.category && <small className="pt-ia-category">{r.category}</small>}
                            </td>
                            <td>
                              <span className="pt-ia-nowrap">
                                <CalendarDays size={15} /> {timeLabel(dateOf(r))}
                              </span>
                            </td>
                            <td>
                              <span className="pt-ia-nowrap">
                                <Clock3 size={15} /> {durationOf(r)}
                              </span>
                            </td>
                            <td>
                              <strong>{score == null ? "—" : `${score}%`}</strong>
                            </td>
                            <td>
                              <span
                                className={`pt-ia-pill ${p === true ? "pt-ia-pill-green" : p === false ? "pt-ia-pill-red" : active(r) ? "pt-ia-pill-blue" : "pt-ia-pill-neutral"}`}
                              >
                                {p === true
                                  ? "✓ Promovat"
                                  : p === false
                                    ? "✕ Nepromovat"
                                    : active(r)
                                      ? "În desfășurare"
                                      : "Neevaluat"}
                              </span>
                            </td>
                            <td>
                              <span className="pt-ia-pill pt-ia-pill-neutral">
                                {active(r)
                                  ? "Activă"
                                  : finished(r)
                                    ? r.completion_reason === "IDLE"
                                      ? "Finalizată – inactivitate"
                                      : r.completion_reason === "TIME"
                                        ? "Finalizată – timp expirat"
                                        : "Finalizată"
                                    : statusOf(r) || "—"}
                              </span>
                            </td>
                            <td className="pt-integrity-cell">
                              <IntegrityReport row={r} name={nameOf(r)} title={r.test_title} />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="pt-ia-view"
                                title="Vezi încercarea"
                                aria-label={`Vezi încercarea: ${nameOf(r)}`}
                                disabled={(r.attempt_id ?? r.id) == null}
                                onClick={() => open(r)}
                              >
                                <Eye size={19} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!visible.length && (
                    <div className="pt-ia-empty">
                      Nu există încercări pentru filtrele selectate.
                    </div>
                  )}
                </div>
                <div className="pt-ia-footer">
                  <span>
                    Afișează {visible.length ? (safePage - 1) * 6 + 1 : 0} –{" "}
                    {Math.min(safePage * 6, filtered.length)} din {filtered.length} încercări
                  </span>
                  <TestingPagination page={safePage} pages={pages} onChange={setPage} label="Paginare încercări" />
                </div>
              </>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
