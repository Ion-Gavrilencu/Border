import React, { useMemo, useState } from "react";
import {
  Users,
  Layers3,
  CalendarDays,
  CheckCircle2,
  Search,
  Eye,
  Play,
  Zap,
  Bell,
  RefreshCw,
  ArrowRight,
  Clock3,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { TestingStats, TestingPagination } from "./TestingUI";
import "./Atribuiri.css";

const normalize = (value) => String(value ?? "").toLowerCase();
const statusOf = (item) => normalize(item.progress_status).toUpperCase();
const dateOf = (item) => item.assigned_at || item.created_at;
const labelType = (item) =>
  ({ USER: "Individual", GROUP: "Grup", ALL: "Toți utilizatorii" })[
    String(item.target_type || "").toUpperCase()
  ] ||
  item.target_label ||
  "—";
const fmt = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("ro-RO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
const validityOf = (item) => {
  const from = item.available_from ?? item.starts_at ?? item.start_at;
  const until = item.deadline_at ?? item.available_until ?? item.expires_at ?? item.ends_at;
  if (!from && !until) return "Termen nespecificat";
  return `${from ? fmt(from) : "Fără început"} – ${until ? fmt(until) : "Fără termen-limită"}`;
};

const isFinished = (s) => ["FINISHED", "COMPLETED", "SUBMITTED"].includes(s);
const isActive = (s) => ["IN_PROGRESS", "STARTED", "ACTIVE"].includes(s);
const isScheduled = (s) => ["SCHEDULED", "PROGRAMMED"].includes(s);
const isPending = (s) => ["NOT_STARTED", "PENDING"].includes(s);

export default function Atribuiri({ ctx }) {
  const {
    assignmentRows = [],
    assignmentLoading,
    assignmentError,
    assignmentSearch = "",
    setAssignmentSearch,
    assignmentStatus = "all",
    setAssignmentStatus,
    assignmentPage = 1,
    setAssignmentPage,
    loadAssignments,
    openEditor,
    managed = [],
    canManage,
    user,
    openAssignedTest,
    startingId,
    attemptDate,
    setTab,
  } = ctx;
  const [testFilter, setTestFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [period, setPeriod] = useState("all");
  const [quickTest, setQuickTest] = useState("");
  const [quickNotice, setQuickNotice] = useState("");
  const [quickType, setQuickType] = useState("group");
  const rows = Array.isArray(assignmentRows) ? assignmentRows : [];
  const testOptions = useMemo(
    () => [
      ...new Map(
        rows
          .filter((x) => x.test_title)
          .map((x) => [
            String(x.version_id ?? x.test_title),
            { value: String(x.version_id ?? x.test_title), label: x.test_title },
          ]),
      ).values(),
    ],
    [rows],
  );
  const summary = useMemo(
    () => ({
      total: rows.length,
      active: rows.filter((x) => isActive(statusOf(x)) || isPending(statusOf(x))).length,
      scheduled: rows.filter((x) => isScheduled(statusOf(x))).length,
      finished: rows.filter((x) => isFinished(statusOf(x))).length,
    }),
    [rows],
  );
  const filtered = useMemo(
    () =>
      rows.filter((item) => {
        const search = normalize(assignmentSearch).trim();
        if (
          search &&
          ![
            item.test_title,
            item.full_name,
            item.username,
            item.target_label,
            item.group_name,
          ].some((v) => normalize(v).includes(search))
        )
          return false;
        if (assignmentStatus !== "all" && statusOf(item) !== assignmentStatus) return false;
        if (testFilter !== "all" && String(item.version_id ?? item.test_title) !== testFilter)
          return false;
        if (typeFilter !== "all" && String(item.target_type || "").toUpperCase() !== typeFilter)
          return false;
        if (period !== "all") {
          const d = new Date(dateOf(item));
          if (
            Number.isNaN(d.getTime()) ||
            Date.now() - d.getTime() > Number(period) * 86400000 ||
            d.getTime() > Date.now()
          )
            return false;
        }
        return true;
      }),
    [rows, assignmentSearch, assignmentStatus, testFilter, typeFilter, period],
  );
  const deadlineSummary = (() => {
    const now = Date.now();
    let soon = 0;
    let expired = 0;
    for (const item of rows) {
      const state = statusOf(item);
      if (!isPending(state) && !isActive(state) && !isScheduled(state)) continue;
      const raw = item.deadline_at ?? item.available_until ?? item.expires_at ?? item.ends_at;
      if (!raw) continue;
      const end = Date.parse(raw);
      if (!Number.isFinite(end)) continue;
      if (end <= now) expired += 1;
      else if (end - now <= 86400000) soon += 1;
    }
    return { soon, expired };
  })();
  const pageSize = 5;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(Math.max(Number(assignmentPage) || 1, 1), pages);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const reset = () => {
    setAssignmentSearch("");
    setAssignmentStatus("all");
    setTestFilter("all");
    setTypeFilter("all");
    setPeriod("all");
    setAssignmentPage(1);
  };
  const goToEditor = (item) => {
    const versionId = item.version_id ?? item.current_version_id;
    if (versionId)
      window.location.assign(`/testare/${encodeURIComponent(versionId)}/editare?mod=atribuire`);
    else setQuickNotice("Nu este disponibil ID-ul versiunii pentru atribuire.");
  };
  const quickOptions = managed.filter(t => String(t.version_status ?? t.status ?? "").toUpperCase() === "PUBLISHED" && !t.archived_at && !t.is_archived).map(t => ({
    value: String(t.version_id ?? t.current_version_id ?? ""),
    label: t.title || t.name || "Test fără titlu",
  })).filter(t => t.value);
  const startAssignment = () => {
    if (!canManage || !quickOptions.some(t => t.value === quickTest)) return;
    window.location.assign(`/testare/${encodeURIComponent(quickTest)}/editare?mod=atribuire&tip=${encodeURIComponent(quickType)}`);
  };
  const cards = [
    { label: "Atribuiri totale", value: summary.total, Icon: Layers3, tone: "blue" },
    { label: "Atribuiri active", value: summary.active, Icon: Users, tone: "blue" },
    { label: "Atribuiri programate", value: summary.scheduled, Icon: CalendarDays, tone: "blue" },
    { label: "Atribuiri finalizate", value: summary.finished, Icon: CheckCircle2, tone: "green" },
  ];
  return (
    <section className="pt-assignments-page pt-a4">
      <div className="pt-a4-layout">
        <TestingStats items={cards} />
        <aside className={`pt-a4-side ${!canManage ? "is-single" : ""}`}>
          {canManage && <section className="pt-a4-side-card">
            <h3>
              <Zap size={22} /> Atribuire rapidă
            </h3>
            <p>Alege tipul atribuirii și testul. Confirmarea se face în editor.</p>
            <fieldset className="pt-a4-quick-types">
              <legend>Tipul atribuirii</legend>
              {[["group", "Către un grup"], ["individual", "Către utilizatori individuali"], ["all", "Către toți utilizatorii"]].map(([value, label]) => (
                <label key={value} className={quickType === value ? "is-selected" : ""}>
                  <input type="radio" name="quick-assign" value={value} checked={quickType === value} onChange={() => setQuickType(value)} />
                  <Users size={17} aria-hidden="true" /> <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <select
              className="pt-a4-quick-select"
              value={quickTest}
              onChange={(e) => setQuickTest(e.target.value)}
              aria-label="Selectează testul pentru atribuire"
            >
              <option value="">Selectează testul</option>
              {quickOptions.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <button
              className="pt-a4-continue"
              type="button"
              onClick={startAssignment}
              disabled={!canManage || !quickOptions.some(t => t.value === quickTest)}
            >
              Continuă <ArrowRight size={18} />
            </button>
            {!quickOptions.length && <p role="status">Nu există teste publicate disponibile.</p>}
          </section>}
          <section className="pt-a4-side-card pt-a4-notification-card">
            <h3>
              <Bell size={22} /> Termene și notificări
            </h3>
            <p>Urmărește termenele atribuirilor și configurează notificările.</p>
            <div className="pt-a4-notification-list" aria-live="polite">
              <div className="pt-a4-notification-row">
                <span className="pt-a4-notification-icon is-warning">
                  <Clock3 size={19} />
                </span>
                <span>
                  <strong>Expiră în următoarele 24 h</strong>
                  <small>Destinatari cu teste nefinalizate</small>
                </span>
                <b>{assignmentLoading || assignmentError ? "—" : deadlineSummary.soon}</b>
              </div>
              <div className="pt-a4-notification-row">
                <span className="pt-a4-notification-icon is-expired">
                  <CalendarDays size={19} />
                </span>
                <span>
                  <strong>Termen depășit</strong>
                  <small>Teste nefinalizate cu termen trecut</small>
                </span>
                <b>{assignmentLoading || assignmentError ? "—" : deadlineSummary.expired}</b>
              </div>
              <div className="pt-a4-notification-row">
                <span className="pt-a4-notification-icon is-neutral">
                  <Bell size={19} />
                </span>
                <span>
                  <strong>Livrarea notificărilor</strong>
                  <small>Starea trimiterii nu este furnizată de API.</small>
                </span>
              </div>
            </div>
            <p className="pt-a4-notification-note">
              {assignmentError
                ? "Datele sunt incomplete. Actualizează lista pentru a reîncerca."
                : "Contoarele se bazează pe destinatarii încărcați, nu pe numărul notificărilor trimise."}
            </p>
            <div className="pt-a4-notification-actions">
              <button
                type="button"
                className="pt-a4-secondary"
                disabled={!canManage || typeof setTab !== "function"}
                onClick={() => setTab("settings")}
              >
                Deschide setările <ArrowRight size={16} />
              </button>
              <button
                type="button"
                className="pt-a4-secondary pt-a4-notification-refresh"
                disabled={assignmentLoading || typeof loadAssignments !== "function"}
                onClick={() => loadAssignments()}
              >
                <RefreshCw size={16} />{" "}
                {assignmentLoading ? "Se actualizează..." : "Actualizează statusul"}
              </button>
            </div>
          </section>
        </aside>
        <main className="pt-a4-main">

          <section className="pt-a4-panel">
            <header className="pt-a4-panel-head">
              <div className="pt-a4-title">
                <div>
                  <h2>Istoricul atribuirilor</h2>
                  <p>Consultă destinatarii, termenele și progresul testelor atribuite.</p>
                </div>
              </div>
            </header>
            {quickNotice && <p role="status" className="pt-a4-notice">{quickNotice}</p>}
            <div className="pt-a4-filters">
              <label className="pt-a4-search">
                <Search size={19} />
                <input
                  aria-label="Caută atribuiri"
                  placeholder="Caută după test sau utilizator..."
                  value={assignmentSearch}
                  onChange={(e) => {
                    setAssignmentSearch(e.target.value);
                    setAssignmentPage(1);
                  }}
                />
              </label>
              <select
                aria-label="Filtru test"
                value={testFilter}
                onChange={(e) => {
                  setTestFilter(e.target.value);
                  setAssignmentPage(1);
                }}
              >
                <option value="all">Toate testele</option>
                {testOptions.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Tip atribuire"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setAssignmentPage(1);
                }}
              >
                <option value="all">Toate tipurile</option>
                <option value="GROUP">Grupuri</option>
                <option value="USER">Individual</option>
                <option value="ALL">Toți utilizatorii</option>
              </select>
              <select
                aria-label="Stare atribuire"
                value={assignmentStatus}
                onChange={(e) => {
                  setAssignmentStatus(e.target.value);
                  setAssignmentPage(1);
                }}
              >
                <option value="all">Toate stările</option>
                <option value="NOT_STARTED">Neîncepute</option>
                <option value="IN_PROGRESS">În desfășurare</option>
                <option value="FINISHED">Finalizate</option>
                <option value="SCHEDULED">Programate</option>
              </select>
              <select
                aria-label="Perioada atribuirii"
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value);
                  setAssignmentPage(1);
                }}
              >
                <option value="all">Orice perioadă</option>
                <option value="7">Ultimele 7 zile</option>
                <option value="30">Ultimele 30 zile</option>
                <option value="90">Ultimele 90 zile</option>
              </select>
              <button type="button" className="pt-a4-reset" onClick={reset}>
                <RotateCcw size={17} /> Resetează
              </button>
            </div>
            {assignmentError && (
              <div className="pt-error" role="alert">
                {assignmentError}
              </div>
            )}
            {assignmentLoading ? (
              <div className="pt-loading">Se încarcă atribuirile...</div>
            ) : (
              <div className="pt-a4-table-scroll">
                <table className="pt-a4-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Test</th>
                      <th>Tip atribuire</th>
                      <th>Destinatari</th>
                      <th>Data atribuirii</th>
                      <th>Valabilitate</th>
                      <th>Stare</th>
                      <th>Progres</th>
                      <th>Acțiuni</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((item, index) => {
                      const s = statusOf(item);
                      const name =
                        item.full_name || item.username || item.target_label || "Destinatar";
                      const done = isFinished(s);
                      // Arată pornirea doar pentru atribuirea destinată contului autentificat.
                      // Backendul rămâne responsabil pentru autorizarea efectivă.
                      const ownAssignment =
                        user?.id != null &&
                        item.user_id != null &&
                        String(user.id) === String(item.user_id);
                      const canStartOwn = ownAssignment && !done && !isScheduled(s);
                      const progress = done ? 100 : isPending(s) || isScheduled(s) ? 0 : null;
                      return (
                        <tr
                          key={`${item.version_id}-${item.assignment_id}-${item.user_id}-${index}`}
                        >
                          <td>{(safePage - 1) * pageSize + index + 1}</td>
                          <td>
                            <div className="pt-a4-test">
                              <span className="pt-a4-test-icon">
                                <ShieldCheck size={19} />
                              </span>
                              <span>
                                <strong>{item.test_title || "Test"}</strong>
                                <small>{item.category || ""}</small>
                              </span>
                            </div>
                          </td>
                          <td>{labelType(item)}</td>
                          <td>
                            <strong>{name}</strong>
                          </td>
                          <td>
                            {typeof attemptDate === "function"
                              ? attemptDate(dateOf(item))
                              : fmt(dateOf(item))}
                          </td>
                          <td>{validityOf(item)}</td>
                          <td>
                            <span
                              className={`pt-a4-pill ${done ? "is-done" : isActive(s) ? "is-active" : isScheduled(s) ? "is-scheduled" : "is-pending"}`}
                            >
                              {done
                                ? "Finalizată"
                                : isActive(s)
                                  ? "În desfășurare"
                                  : isScheduled(s)
                                    ? "Programată"
                                    : isPending(s)
                                      ? "Neîncepută"
                                      : item.progress_status || "—"}
                            </span>
                          </td>
                          <td>
                            {progress == null ? (
                              <span className="pt-a4-muted">—</span>
                            ) : (
                              <div className="pt-a4-progress">
                                <span>{progress}%</span>
                                <div>
                                  <i style={{ width: `${progress}%` }} />
                                </div>
                              </div>
                            )}
                          </td>
                          <td>
                            {canStartOwn && typeof openAssignedTest === "function" && (
                              <button
                                type="button"
                                className="pt-a4-eye"
                                title="Susține testul atribuit contului tău"
                                aria-label={`Susține testul ${item.test_title || "profesional"}`}
                                disabled={startingId != null}
                                onClick={() => openAssignedTest(item)}
                              >
                                <Play size={19} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="pt-a4-eye"
                              title="Deschide atribuirea"
                              aria-label={`Deschide atribuirea pentru ${name}`}
                              onClick={() => goToEditor(item)}
                            >
                              <Eye size={19} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {!visible.length && (
                      <tr>
                        <td colSpan={9} className="pt-a4-empty">
                          Nu există atribuiri pentru filtrele selectate.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <footer className="pt-a4-footer">
              <span>
                Afișează {visible.length ? (safePage - 1) * pageSize + 1 : 0} –{" "}
                {Math.min(safePage * pageSize, filtered.length)} din {filtered.length} destinatari
              </span>
              <TestingPagination page={safePage} pages={pages} onChange={setAssignmentPage} label="Paginarea atribuirilor" />
            </footer>
          </section>
        </main>

      </div>
      <p className="pt-assignments-note">
        Atribuirile către grupuri sau către toți utilizatorii pot apărea pe mai multe rânduri, câte
        unul pentru fiecare destinatar. API-ul limitează datele la 2.000 de destinatari pentru
        fiecare versiune.
      </p>
    </section>
  );
}
