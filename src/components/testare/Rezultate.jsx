import { useMemo, useState } from "react";
import {
  Users,
  CheckCircle2,
  XCircle,
  Award,
  Search,
  BarChart3,
  Eye,
  Download,
  Printer,
  CalendarDays,
  Clock3,
  RotateCcw,
  Filter,
} from "lucide-react";
import "./Rezultate.css";
import { TestingStats, TestingPagination } from "./TestingUI";
import IntegrityReport, {
  integrityMatches,
  integrityLabel,
  integrityCount,
} from "./IntegrityReport";
const PAGE_SIZE = 6;
const num = (value) =>
  value === null || value === undefined || value === ""
    ? null
    : Number.isFinite(Number(value))
      ? Number(value)
      : null;
const dateOf = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
const verdictOf = (r) => {
  const v = r.passed ?? r.is_passed;
  if (v === true || v === 1 || v === "true") return true;
  if (v === false || v === 0 || v === "false") return false;
  return null;
};
const scoreOf = (r) => num(r.percentage ?? r.score_percent);
const gradeOf = (r) => num(r.grade);
const titleOf = (r) => r.test_title || r.title || "Test fără titlu";
const userOf = (r) => r.user_name_snapshot || r.full_name || r.username || "Utilizator";
const initialsOf = (s) =>
  String(s)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() || "")
    .join("") || "U";
const dateText = (value) => {
  const d = dateOf(value);
  return d
    ? d.toLocaleString("ro-RO", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
};
const endDate = (r) => r.submitted_at ?? r.finished_at ?? r.completed_at ?? r.started_at;
const durationOf = (r) => {
  const fmt = sec => { const n=Math.max(0,Math.round(sec)); return n<60?`${n} s`:`${Math.floor(n/60)} min${n%60?` ${n%60} s`:""}`; };
  const seconds = num(r.duration_seconds);
  if (seconds != null) return fmt(seconds);
  const direct = num(r.duration_minutes ?? r.duration_min);
  if (direct != null) return fmt(direct*60);
  const start = dateOf(r.started_at),
    end = dateOf(r.submitted_at ?? r.finished_at ?? r.completed_at);
  if (!start || !end || end < start) return "—";
  return fmt((end-start)/1000);
};
const categoryOf = (r, tests) => {
  const found = tests.find(
    (t) => String(t.version_id ?? t.current_version_id ?? t.id) === String(r.version_id),
  );
  return r.category_name || r.category || found?.category_name || found?.category || null;
};
const csvCell = (v) =>
  `"${String(v ?? "")
    .replace(/^\s*[=+@-]|^[\t\r\n]/, "'$&")
    .replace(/"/g, '""')}"`;
const EMAIL_STATES = {
  PENDING: "În așteptare",
  SENDING: "În curs / neconfirmat",
  SENT: "Acceptat de SMTP",
  FAILED: "Eșuat / neconfirmat",
  SKIPPED: "Destinatar neeligibil",
  NONE: "Fără înregistrare",
  OFF: "Dezactivat",
  UNKNOWN: "Date indisponibile",
};
const emailState = (r) => {
  if (["PENDING", "SENDING", "SENT", "FAILED", "SKIPPED"].includes(r.result_email_status))
    return r.result_email_status;
  if (r.notify_result === false) return "OFF";
  if (r.notify_result === true && r.result_email_status === null) return "NONE";
  return "UNKNOWN";
};
const emailLabel = (r) => EMAIL_STATES[emailState(r)];
function ResultEmailStatus({ row }) {
  const state = emailState(row);
  return (
    <details style={{ marginTop: 8, fontSize: 12, whiteSpace: "normal", overflowWrap: "anywhere" }}>
      <summary
        style={{
          cursor: "pointer",
          color: state === "FAILED" ? "#b91c1c" : state === "SENT" ? "#087637" : "#40547f",
        }}
      >
        E-mail: {emailLabel(row)}
      </summary>
      <div style={{ padding: "6px 0", lineHeight: 1.5 }}>
        {row.result_email_created_at && (
          <div>Înregistrat: {dateText(row.result_email_created_at)}</div>
        )}
        {row.result_email_updated_at && (
          <div>Actualizat: {dateText(row.result_email_updated_at)}</div>
        )}
        {row.result_email_detail && <div>{row.result_email_detail}</div>}
        {state === "SENT" && <div>Acceptarea SMTP nu confirmă citirea sau recepția în inbox.</div>}
        {state === "NONE" && <div>Nu există o livrare înregistrată; motivul nu este cunoscut.</div>}
        {state === "SENDING" && <div>Poate fi o expediere întreruptă; nu retrimite automat.</div>}
      </div>
    </details>
  );
}

export default function Rezultate({ ctx }) {
  const {
    managed = [],
    reportRows = [],
    attemptLoading = false,
    attemptError,
    loadAttempts,
    openEditor,
    openFinishedAttempt,
    versionIdOf,
  } = ctx;
  const [search, setSearch] = useState("");
  const [test, setTest] = useState("all");
  const [group, setGroup] = useState("all");
  const [verdict, setVerdict] = useState("all");
  const [period, setPeriod] = useState("all");
  const [page, setPage] = useState(1);
  const [integrityFilter, setIntegrityFilter] = useState("all");
  const [emailFilter, setEmailFilter] = useState("all");
  const tests = Array.isArray(managed) ? managed : [];
  const rows = Array.isArray(reportRows) ? reportRows : [];
  const testOptions = useMemo(
    () => Array.from(new Set(rows.map(titleOf))).sort((a, b) => a.localeCompare(b, "ro")),
    [rows],
  );
  const groupOf = (r) => r.group_name || r.target_label || r.group_label || null;
  const groupOptions = useMemo(
    () =>
      Array.from(new Set(rows.map(groupOf).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, "ro"),
      ),
    [rows],
  );
  const reset = () => {
    setSearch("");
    setTest("all");
    setGroup("all");
    setVerdict("all");
    setPeriod("all");
    setIntegrityFilter("all");
    setEmailFilter("all");
    setPage(1);
  };
  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (!integrityMatches(r, integrityFilter)) return false;
        if (emailFilter !== "all" && emailState(r) !== emailFilter) return false;
        const q = search.trim().toLocaleLowerCase("ro");
        if (
          q &&
          ![userOf(r), titleOf(r), categoryOf(r, tests) || "", groupOf(r) || ""].some((v) =>
            String(v).toLocaleLowerCase("ro").includes(q),
          )
        )
          return false;
        if (test !== "all" && titleOf(r) !== test) return false;
        if (group !== "all" && groupOf(r) !== group) return false;
        if (verdict === "passed" && verdictOf(r) !== true) return false;
        if (verdict === "failed" && verdictOf(r) !== false) return false;
        if (verdict === "unknown" && verdictOf(r) !== null) return false;
        if (period !== "all") {
          const d = dateOf(endDate(r));
          if (!d) return false;
          const now = new Date();
          const from = new Date(now);
          from.setDate(now.getDate() - Number(period));
          if (d < from || d > now) return false;
        }
        return true;
      }),
    [rows, search, test, group, verdict, period, tests, integrityFilter, emailFilter],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const evaluated = filtered.filter((r) => verdictOf(r) !== null);
  const passed = evaluated.filter((r) => verdictOf(r) === true).length;
  const failed = evaluated.length - passed;
  const rate = evaluated.length ? Math.round((passed / evaluated.length) * 100) : null;
  const grades = filtered.map(gradeOf).filter((v) => v != null);
  const average = grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : null;
  const formatGrade = (v) =>
    v == null
      ? "—"
      : v.toLocaleString("ro-RO", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const gradeBuckets = [0, 0, 0, 0, 0];
  grades.forEach((n) => {
    gradeBuckets[n < 5 ? 0 : n < 7 ? 1 : n < 8 ? 2 : n < 9 ? 3 : 4]++;
  });
  const maxBucket = Math.max(1, ...gradeBuckets);
  const top = filtered
    .filter((r) => gradeOf(r) != null)
    .sort((a, b) => gradeOf(b) - gradeOf(a))
    .slice(0, 3);
  const exportCsv = () => {
    const header = [
      "Utilizator",
      "Test",
      "Categorie",
      "Data finalizării",
      "Durată",
      "Scor (%)",
      "Notă",
      "Rezultat",
      "Monitorizare",
      "Evenimente de integritate",
      "Stare e-mail",
      "Actualizare e-mail",
      "Detalii e-mail",
    ];
    const body = filtered.map((r) => [
      userOf(r),
      titleOf(r),
      categoryOf(r, tests) || "",
      dateText(endDate(r)),
      durationOf(r),
      scoreOf(r) ?? "",
      gradeOf(r) ?? "",
      verdictOf(r) === true ? "Promovat" : verdictOf(r) === false ? "Nepromovat" : "Neevaluat",
      integrityLabel(r),
      integrityCount(r) ?? "",
      emailLabel(r),
      r.result_email_updated_at ? dateText(r.result_email_updated_at) : "",
      r.result_email_detail ?? "",
    ]);
    const csv =
      "\uFEFF" + [header, ...body].map((line) => line.map(csvCell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "BORDER-rezultate.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const openRow = (r) => {
    if (typeof openFinishedAttempt === "function") openFinishedAttempt(r);
    else if (typeof openEditor === "function") openEditor(r);
  };
  const statCards = [
    { label: "Rezultate", value: filtered.length, Icon: Users },
    { label: "Promovate", value: passed, Icon: CheckCircle2, tone: "green", detail: rate == null ? "—" : `${rate}% din cele evaluate` },
    { label: "Nepromovate", value: failed, Icon: XCircle, detail: rate == null ? "—" : `${100 - rate}% din cele evaluate` },
    { label: "Nota medie", value: formatGrade(average), Icon: Award },
  ];
  return (
    <div className="pt-reports-page">
      <div className="pt-reports-layout">
        <main className="pt-reports-main">
          <TestingStats items={statCards} />
          <section className="pt-reports-panel pt-reports-data">
            <div className="pt-r-section-head">
              <div><h2>Istoricul rezultatelor</h2><p>Consultă evaluările, integritatea și starea notificărilor.</p></div>
              <div className="pt-reports-actions">
                <button type="button" onClick={exportCsv} className="pt-r-button pt-r-export" disabled={!filtered.length}><Download size={17}/> <span>Exportă CSV</span></button>
                <button type="button" onClick={() => window.print()} className="pt-r-button"><Printer size={17}/> Tipărește / PDF</button>
              </div>
            </div>
            <div className="pt-reports-filters">
              <label className="pt-r-search">
                <Search size={19} />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Caută după utilizator, test sau categorie..."
                  aria-label="Caută rezultate"
                />
              </label>
              <label className="pt-r-select">
                <span className="pt-r-sr">Test</span>
                <select
                  value={test}
                  onChange={(e) => {
                    setTest(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">Toate testele</option>
                  {testOptions.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </label>
              {groupOptions.length > 0 && (
                <label className="pt-r-select">
                  <span className="pt-r-sr">Grup</span>
                  <select
                    value={group}
                    onChange={(e) => {
                      setGroup(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="all">Toate grupurile</option>
                    {groupOptions.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="pt-r-select">
                <span className="pt-r-sr">Rezultat</span>
                <select
                  value={verdict}
                  onChange={(e) => {
                    setVerdict(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">Toate rezultatele</option>
                  <option value="passed">Promovați</option>
                  <option value="failed">Nepromovați</option>
                  <option value="unknown">Neevaluați</option>
                </select>
              </label>
              <label className="pt-r-select">
                <CalendarDays size={17} />
                <span className="pt-r-sr">Perioadă</span>
                <select
                  value={period}
                  onChange={(e) => {
                    setPeriod(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">Orice perioadă</option>
                  <option value="7">Ultimele 7 zile</option>
                  <option value="30">Ultimele 30 zile</option>
                  <option value="90">Ultimele 90 zile</option>
                </select>
              </label>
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
              <label className="pt-r-select">
                <span className="pt-r-sr">Stare e-mail</span>
                <select
                  value={emailFilter}
                  onChange={(e) => {
                    setEmailFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">Toate e-mailurile</option>
                  {Object.entries(EMAIL_STATES).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="pt-r-reset" onClick={reset}>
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
                <span className="pt-spinner" /> Se încarcă rezultatele...
              </div>
            ) : (
              <>
                <div className="pt-reports-table-scroll">
                  <table className="pt-reports-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Utilizator</th>
                        <th>Test</th>
                        <th>Categorie</th>
                        <th>Data finalizării</th>
                        <th>Durată</th>
                        <th>Scor</th>
                        <th>Notă</th>
                        <th>Rezultat</th>
                        <th>Integritate</th>
                        <th>Acțiuni</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((r, i) => {
                        const v = verdictOf(r);
                        const cat = categoryOf(r, tests);
                        return (
                          <tr key={`${r.version_id}-${r.id ?? i}-${i}`}>
                            <td>{(safePage - 1) * PAGE_SIZE + i + 1}</td>
                            <td>
                              <div className="pt-r-user">
                                <span className="pt-r-avatar">{initialsOf(userOf(r))}</span>
                                <div>
                                  <strong>{userOf(r)}</strong>
                                  {r.user_role_snapshot && <small>{r.user_role_snapshot}</small>}
                                </div>
                              </div>
                            </td>
                            <td>
                              <strong>{titleOf(r)}</strong>
                            </td>
                            <td>
                              <span className="pt-r-category">{cat || "—"}</span>
                            </td>
                            <td>
                              <span className="pt-r-inline">
                                <CalendarDays size={15} />
                                {dateText(endDate(r))}
                              </span>
                            </td>
                            <td>
                              <span className="pt-r-inline">
                                <Clock3 size={15} />
                                {durationOf(r)}
                              </span>
                            </td>
                            <td>
                              <strong>{scoreOf(r) == null ? "—" : `${scoreOf(r)}%`}</strong>
                            </td>
                            <td>
                              <strong>{formatGrade(gradeOf(r))}</strong>
                            </td>
                            <td>
                              <span
                                className={`pt-r-verdict ${v === true ? "is-pass" : v === false ? "is-fail" : "is-unknown"}`}
                              >
                                {v === true ? (
                                  <CheckCircle2 size={14} />
                                ) : v === false ? (
                                  <XCircle size={14} />
                                ) : (
                                  <Filter size={14} />
                                )}{" "}
                                {v === true ? "Promovat" : v === false ? "Nepromovat" : "Neevaluat"}
                              </span>
                            </td>
                            <td className="pt-integrity-cell">
                              <IntegrityReport row={r} name={userOf(r)} title={titleOf(r)} />
                              {r.completion_reason === "IDLE" && (
                                <small style={{ display: "block", color: "#986313" }}>
                                  Finalizare: inactivitate
                                </small>
                              )}
                              <ResultEmailStatus row={r} />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="pt-r-icon-button"
                                onClick={() => openRow(r)}
                                title="Vezi rezultatul"
                                aria-label={`Vezi rezultatul pentru ${userOf(r)}`}
                                disabled={
                                  typeof openFinishedAttempt !== "function" &&
                                  typeof openEditor !== "function"
                                }
                              >
                                <Eye size={19} /> <span>Detalii</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!visible.length && (
                    <div className="pt-r-empty">Nu există rezultate pentru filtrele selectate.</div>
                  )}
                </div>
                <div className="pt-r-mobile-list" aria-label="Rezultate teste">
                  {visible.map((r, i) => {
                    const v = verdictOf(r);
                    const cat = categoryOf(r, tests);
                    const canView =
                      typeof openFinishedAttempt === "function" || typeof openEditor === "function";
                    return (
                      <article
                        className="pt-r-mobile-card"
                        key={`mobile-${r.version_id}-${r.id ?? i}-${i}`}
                      >
                        <div className="pt-r-mobile-header">
                          <div className="pt-r-mobile-person">
                            <span className="pt-r-avatar">{initialsOf(userOf(r))}</span>
                            <div className="pt-r-mobile-person-text">
                              <strong>{userOf(r)}</strong>
                              {r.user_role_snapshot && <small>{r.user_role_snapshot}</small>}
                            </div>
                          </div>
                          <span
                            className={`pt-r-verdict ${v === true ? "is-pass" : v === false ? "is-fail" : "is-unknown"}`}
                          >
                            {v === true ? (
                              <CheckCircle2 size={14} />
                            ) : v === false ? (
                              <XCircle size={14} />
                            ) : (
                              <Filter size={14} />
                            )}
                            {v === true ? "Promovat" : v === false ? "Nepromovat" : "Neevaluat"}
                          </span>
                        </div>
                        <div className="pt-r-mobile-test">
                          <span className="pt-r-mobile-caption">Test</span>
                          <strong>{titleOf(r)}</strong>
                          {cat && <span className="pt-r-mobile-category">{cat}</span>}
                        </div>
                        <div className="pt-r-mobile-metrics">
                          <div>
                            <span>Scor</span>
                            <strong>{scoreOf(r) == null ? "—" : `${scoreOf(r)}%`}</strong>
                          </div>
                          <div>
                            <span>Notă</span>
                            <strong>{formatGrade(gradeOf(r))}</strong>
                          </div>
                          <div>
                            <span>Durată</span>
                            <strong>{durationOf(r)}</strong>
                          </div>
                        </div>
                        <div className="pt-r-mobile-integrity">
                          <span className="pt-r-mobile-caption">Integritate și notificări</span>
                          <IntegrityReport row={r} name={userOf(r)} title={titleOf(r)} />
                          {r.completion_reason === "IDLE" && <small>Finalizare: inactivitate</small>}
                          <ResultEmailStatus row={r} />
                        </div>
                        <div className="pt-r-mobile-footer">
                          <span>
                            <CalendarDays size={15} /> {dateText(endDate(r))}
                          </span>
                          <button type="button" onClick={() => openRow(r)} disabled={!canView}>
                            <Eye size={16} /> Vezi detalii
                          </button>
                        </div>
                      </article>
                    );
                  })}
                  {!visible.length && (
                    <div className="pt-r-empty">Nu există rezultate pentru filtrele selectate.</div>
                  )}
                </div>
                <div className="pt-r-pagination">
                  <span>
                    Afișează {filtered.length ? (safePage - 1) * PAGE_SIZE + 1 : 0} –{" "}
                    {Math.min(safePage * PAGE_SIZE, filtered.length)} din {filtered.length}{" "}
                    rezultate
                  </span>
                  <TestingPagination page={safePage} pages={pages} onChange={setPage} />
                </div>
              </>
            )}
          </section>
          <details className="pt-reports-panel pt-r-analysis">
            <summary><BarChart3 size={19}/> Analiză suplimentară a notelor</summary>
            <div className="pt-r-analysis-grid">
              <section><h3>Distribuția notelor</h3>
                {gradeBuckets.map((n,i) => <div className="pt-r-bucket" key={i}><span>{["1–4,9", "5–6,9", "7–7,9", "8–8,9", "9–10"][i]}</span><div className="pt-r-track"><span style={{width: `${n / maxBucket * 100}%`}}/></div><strong>{n}</strong></div>)}
                {!grades.length && <p>Nu există note disponibile.</p>}
              </section>
              <section><h3>Top rezultate</h3>{top.length ? top.map((r,i) => <div className="pt-r-top" key={`${r.id ?? i}-${i}`}><span><strong>{userOf(r)}</strong><small>{titleOf(r)}</small></span><strong>{formatGrade(gradeOf(r))}</strong></div>) : <p>Nu există rezultate cu note.</p>}</section>
            </div>
          </details>
        </main>

      </div>
      <p className="pt-r-source-note">
        Statisticile sunt calculate din rezultatele încărcate prin API. Dacă API-ul limitează
        numărul de rezultate, totalurile pot fi incomplete. Exportul Excel este în format CSV
        compatibil; butonul PDF deschide imprimarea browserului pentru salvare ca PDF.
      </p>
    </div>
  );
}
