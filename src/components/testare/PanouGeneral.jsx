import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  ArrowRight,
  Eye,
  Pencil,
  Clock3,
  FileCheck2,
  LayoutDashboard,
  Search,
  Users,
  BarChart3,
  CalendarDays,
  Layers3,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Activity,
  ClipboardCheck,
  Award,
  Play,
  ShieldCheck,
  MoreHorizontal,
  Trash2,
  X,
  RotateCcw,
  ArrowDownUp,
  Check,
} from "lucide-react";
import { createPortal } from "react-dom";
import "./PanouGeneral.css";

const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("ro-RO");
const number = (value) =>
  value == null || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const dateOf = (item) =>
  item?.updated_at ??
  item?.submitted_at ??
  item?.finished_at ??
  item?.completed_at ??
  item?.created_at ??
  item?.started_at ??
  null;
const dateLabel = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("ro-RO", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};
const statusOf = (item) => normalize(item.version_status ?? item.status).toUpperCase();
const statusMeta = (item) => {
  const s = statusOf(item);
  if (["PUBLISHED", "ACTIVE", "ACTIV"].includes(s)) {
    if (item.available_until && Date.parse(item.available_until) < Date.now())
      return { label: "Finalizat", cls: "finished", Icon: Check };
    if (item.available_from && Date.parse(item.available_from) > Date.now())
      return { label: "Programat", cls: "scheduled", Icon: CalendarDays };
    return { label: "Activ", cls: "active", Icon: Play };
  }
  if (["SCHEDULED", "PROGRAMAT"].includes(s))
    return { label: "Programat", cls: "scheduled", Icon: CalendarDays };
  if (["FINISHED", "COMPLETED", "CLOSED", "FINALIZAT"].includes(s))
    return { label: "Finalizat", cls: "finished", Icon: Check };
  if (s === "DRAFT" || s === "CIORNA") return { label: "Ciornă", cls: "draft", Icon: null };
  return { label: item.status ?? item.version_status ?? "Necunoscut", cls: "unknown", Icon: null };
};
const percentOf = (item) => {
  const value = number(item.score_percent ?? item.percentage ?? item.percent);
  return value == null ? null : Math.max(0, Math.min(100, value));
};

export default function PanouGeneral({ ctx }) {
  const {
    canManage,
    canDelete,
    navigate,
    setDeleteTarget,
    setReportTest,
    setReportPage,
    dashboardMetrics,
    dashboardMetricsError,
    setTab,
    dashboardSearch,
    setDashboardSearch,
    dashboardPage,
    setDashboardPage,
    results = [],
    managed = [],
    attemptRows = [],
    setShowCreate,
    openEditor,
    openFinishedAttempt,
    versionIdOf,
  } = ctx;
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("newest");
  const [menuId, setMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const [pageSize, setPageSize] = useState(4);
  const menuTrigger = useRef(null);
  const menuPanel = useRef(null);
  const closeMenu = () => setMenuId(null);
  const toggleMenu = (event, key) => {
    if (menuId === key) return closeMenu();
    const rect = event.currentTarget.getBoundingClientRect();
    menuTrigger.current = event.currentTarget;
    const width = Math.min(220, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    const above =
      window.innerHeight - rect.bottom < 240 && rect.top > window.innerHeight - rect.bottom;
    setMenuPosition({
      width,
      left,
      ...(above ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
    });
    setMenuId(key);
  };
  useEffect(() => {
    if (menuId === null) return;
    const outside = (event) => {
      if (
        !menuPanel.current?.contains(event.target) &&
        !menuTrigger.current?.contains(event.target)
      )
        closeMenu();
    };
    const keyboard = (event) => {
      if (event.key === "Escape") {
        closeMenu();
        menuTrigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keyboard);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    menuPanel.current?.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keyboard);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
    };
  }, [menuId]);
  useEffect(() => {
    closeMenu();
  }, [dashboardSearch, category, status, sort, dashboardPage, pageSize, managed]);

  const allTests = Array.isArray(managed) ? managed : [];
  const categories = useMemo(
    () =>
      [...new Set(allTests.map((t) => String(t.category_name ?? t.category ?? "General")))].sort(),
    [managed],
  );
  const tests = useMemo(() => {
    const terms = normalize(dashboardSearch).trim().split(/\s+/).filter(Boolean);
    const base = (Array.isArray(managed) ? managed : []).filter((item) => {
      const text = normalize(
        [
          item.title ?? item.test_title,
          item.description,
          item.category_name ?? item.category ?? "General",
        ].join(" "),
      );
      return terms.every((term) => text.includes(term));
    });
    return base
      .filter(
        (item) =>
          (category === "all" ||
            String(item.category_name ?? item.category ?? "General") === category) &&
          (status === "all" || statusMeta(item).cls === status),
      )
      .sort((a, b) => {
        if (sort === "title")
          return String(a.title ?? a.test_title ?? "").localeCompare(
            String(b.title ?? b.test_title ?? ""),
            "ro",
          );
        const aa = new Date(dateOf(a) ?? 0).getTime() || 0;
        const bb = new Date(dateOf(b) ?? 0).getTime() || 0;
        return sort === "oldest" ? aa - bb : bb - aa;
      });
  }, [managed, dashboardSearch, category, status, sort]);
  const pages = Math.max(1, Math.ceil(tests.length / pageSize));
  const page = Math.max(1, Math.min(dashboardPage, pages));
  const visible = tests.slice((page - 1) * pageSize, page * pageSize);
  // Preferăm totalurile furnizate de API; rezultatele personale pot fi incomplete.
  const attemptsByVersion = useMemo(() => {
    const counts = new Map();
    const rows = Array.isArray(attemptRows) ? attemptRows : [];
    for (const row of rows) {
      const id = row.version_id ?? row.test_version_id ?? row.versionId;
      if (id == null) continue;
      const key = String(id);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [attemptRows]);
  const attemptCountFor = (item) => {
    const direct = item.attempt_count ?? item.attempts_count ?? item.total_attempts;
    if (direct != null && Number.isFinite(Number(direct))) return Number(direct);
    const id = versionIdOf(item);
    if (id == null) return "—";
    // Numărul din attemptRows este utilizabil numai dacă lista este completă.
    if (ctx.attemptRowsComplete === true) return attemptsByVersion.get(String(id)) ?? 0;
    return "—";
  };
  const metrics = dashboardMetrics;
  const attemptsCount = metrics?.total_attempts ?? "—";
  const rawRate = number(metrics?.pass_rate);
  const chartRate = rawRate != null && rawRate >= 0 && rawRate <= 100 ? rawRate : null;
  const rate = chartRate;
  const recent = [...(Array.isArray(results) ? results : [])]
    .filter((item) =>
      ["SUBMITTED", "EXPIRED", "FINISHED", "COMPLETED"].includes(
        String(item.status ?? item.attempt_status ?? "").toUpperCase(),
      ),
    )
    .sort((a, b) => (Date.parse(dateOf(b)) || 0) - (Date.parse(dateOf(a)) || 0))
    .slice(0, 4);
  const totalCompleted = metrics?.completed ?? null;
  const evaluated =
    metrics?.evaluated ??
    (metrics?.passed != null && metrics?.failed != null
      ? Number(metrics.passed) + Number(metrics.failed)
      : null);
  const passedCount = metrics?.passed ?? null;
  const failedCount = metrics?.failed ?? null;
  // Stil inline: evită suprascrierea gradientului de către alte fișiere CSS.
  const donutBackground =
    chartRate == null
      ? "#e3e8f7"
      : `conic-gradient(from -90deg, #08a349 0% ${chartRate}%, #e65d19 ${chartRate}% 100%)`;
  const stats = [
    { label: "Teste totale", value: metrics?.total_tests ?? "—", Icon: Layers3, theme: "blue" },
    { label: "Teste active", value: metrics?.active_tests ?? "—", Icon: Users, theme: "violet" },
    { label: "Încercări înregistrate", value: attemptsCount, Icon: ClipboardCheck, theme: "cyan" },
    {
      label: "Rată de promovare",
      value: rate == null ? "—" : `${Math.round(rate)}%`,
      Icon: Award,
      theme: "purple",
    },
  ];
  const goPage = (next) => {
    setDashboardPage(Math.max(1, Math.min(pages, next)));
    setMenuId(null);
  };
  const changeFilter = (setter) => (event) => {
    setter(event.target.value);
    setDashboardPage(1);
  };

  return (
    <div className="pt-dashboard pt-dashboard-premium pt-mobile-refresh">
      <div className="pt-dashboard-stats">
        {stats.map(({ label, value, Icon, theme }) => (
          <div className={`pt-dashboard-stat pt-ds-${theme}`} key={label}>
            <span className="pt-dashboard-stat-icon">
              <Icon size={29} strokeWidth={2.2} />
            </span>
            <div className="pt-stat-copy">
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          </div>
        ))}
      </div>

      {dashboardMetricsError && (
        <p className="pt-dashboard-muted" role="alert">
          Statisticile nu au putut fi încărcate: {dashboardMetricsError}
        </p>
      )}
      <div className="pt-dashboard-grid">
        <div className="pt-dashboard-main">
          <section className="pt-dashboard-card pt-dashboard-create">
            <div className="pt-dashboard-section-title">
              <span className="pt-dashboard-section-icon">
                <Layers3 size={27} />
              </span>
              <div>
                <h2>Creează un test nou</h2>
                <p>Adaugă un test, definește întrebările și configurează regulile de evaluare.</p>
              </div>
            </div>
            {canManage && (
              <button
                type="button"
                className="pt-button pt-button-primary pt-create-action"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={19} /> Creează test
              </button>
            )}
            <div className="pt-dashboard-steps">
              {[
                ["1. Detalii test", "Titlu, descriere, categorie", FileCheck2],
                ["2. Întrebări", "Adaugă sau importă întrebări", ListChecks],
                ["3. Publicare", "Activează testul", Play],
                ["4. Atribuire", "Selectează destinatarii", Users],
              ].map(([name, detail, Icon], index) => (
                <div className="pt-dashboard-step" key={name}>
                  <span>
                    <Icon size={25} />
                  </span>
                  <b>{name}</b>
                  <small>{detail}</small>
                  {index < 3 && <ChevronRight className="pt-dashboard-step-arrow" size={22} />}
                </div>
              ))}
            </div>
          </section>

          <section className="pt-dashboard-card pt-suite-card">
            <div className="pt-dashboard-section-title">
              <Layers3 className="pt-section-blue" size={27} />
              <div>
                <h2>Suita de teste</h2>
                <p>Testele create și administrate în platformă</p>
              </div>
            </div>
            <div className="pt-dashboard-filters">
              <label className="pt-dashboard-search">
                <Search size={20} />
                <input
                  value={dashboardSearch}
                  onChange={(e) => {
                    setDashboardSearch(e.target.value);
                    setDashboardPage(1);
                  }}
                  placeholder="Caută test după titlu, categorie..."
                  aria-label="Caută teste"
                />
                {dashboardSearch && (
                  <button
                    type="button"
                    className="pt-pg-clear"
                    aria-label="Șterge căutarea"
                    onClick={() => {
                      setDashboardSearch("");
                      setDashboardPage(1);
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </label>
              <label className="pt-filter-select">
                <LayoutDashboard size={17} />
                <select
                  value={category}
                  onChange={changeFilter(setCategory)}
                  aria-label="Filtrează după categorie"
                >
                  <option value="all">Toate categoriile</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <ChevronRight size={16} />
              </label>
              <label className="pt-filter-select">
                <Activity size={17} />
                <select
                  value={status}
                  onChange={changeFilter(setStatus)}
                  aria-label="Filtrează după stare"
                >
                  <option value="all">Toate stările</option>
                  <option value="active">Active</option>
                  <option value="draft">Ciorne</option>
                  <option value="scheduled">Programate</option>
                  <option value="finished">Finalizate</option>
                  <option value="unknown">Alte stări</option>
                </select>
                <ChevronRight size={16} />
              </label>
              <label className="pt-filter-select">
                <ArrowDownUp size={17} />
                <select value={sort} onChange={changeFilter(setSort)} aria-label="Sortează testele">
                  <option value="newest">Mai noi</option>
                  <option value="oldest">Mai vechi</option>
                  <option value="title">Titlu A–Z</option>
                </select>
                <ChevronRight size={16} />
              </label>
            </div>
            <div className="pt-pg-toolbar">
              <span aria-live="polite">
                {tests.length} din {allTests.length} teste
              </span>
              <button
                type="button"
                className="pt-pg-reset"
                disabled={
                  !dashboardSearch && category === "all" && status === "all" && sort === "newest"
                }
                onClick={() => {
                  setDashboardSearch("");
                  setCategory("all");
                  setStatus("all");
                  setSort("newest");
                  setDashboardPage(1);
                }}
              >
                <RotateCcw size={15} /> Resetează filtrele
              </button>
            </div>
            <div className="pt-dashboard-table-wrap">
              <table className="pt-dashboard-table">
                <thead>
                  <tr>
                    <th>Titlu test</th>
                    <th>Categorie</th>
                    <th>Întrebări</th>
                    <th>Durată</th>
                    <th>Încercări</th>
                    <th>Stare</th>
                    <th>Acțiuni</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item, index) => {
                    const s = statusMeta(item);
                    const testKey = item.id ?? item.version_id ?? `${page}-${index}`;
                    const cat = String(item.category_name ?? item.category ?? "General");
                    return (
                      <tr key={testKey}>
                        <td data-label="Titlu test">
                          <div className="pt-test-title-cell">
                            <span className="pt-test-row-icon">
                              <ShieldCheck size={20} />
                            </span>
                            <span>
                              <strong>{item.title ?? item.test_title ?? "Test fără titlu"}</strong>
                              <small>
                                {dateOf(item)
                                  ? `Actualizat: ${dateLabel(dateOf(item))}`
                                  : item.description || ""}
                              </small>
                            </span>
                          </div>
                        </td>
                        <td data-label="Categorie">
                          <span
                            className={`pt-category-chip pt-category-${normalize(cat).includes("legis") ? "blue" : normalize(cat).includes("manage") ? "violet" : "neutral"}`}
                          >
                            {cat}
                          </span>
                        </td>
                        <td data-label="Întrebări">
                          {item.question_count ?? item.questions_count ?? "—"}
                        </td>
                        <td data-label="Durată">
                          {item.duration_minutes != null ? `${item.duration_minutes} min` : "—"}
                        </td>
                        <td data-label="Încercări">{attemptCountFor(item)}</td>
                        <td data-label="Stare">
                          <span className={`pt-dashboard-status pt-status-${s.cls}`}>
                            {s.Icon && (
                              <s.Icon
                                size={13}
                                fill={s.cls === "active" ? "currentColor" : "none"}
                              />
                            )}
                            {s.label}
                          </span>
                        </td>
                        <td data-label="Acțiuni">
                          <div className="pt-row-actions">
                            <button
                              type="button"
                              className="pt-dashboard-view"
                              onClick={() => openEditor(item)}
                              disabled={versionIdOf(item) == null}
                              title="Deschide testul"
                              aria-label="Deschide testul"
                            >
                              <Eye size={19} />
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                className="pt-dashboard-view"
                                onClick={(event) => toggleMenu(event, testKey)}
                                aria-expanded={menuId === testKey}
                                title="Mai multe acțiuni"
                                aria-label="Mai multe acțiuni"
                              >
                                <MoreHorizontal size={21} />
                              </button>
                            )}
                            {menuId === testKey && canManage && (
                              <div className="pt-row-menu">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuId(null);
                                    openEditor(item);
                                  }}
                                  disabled={versionIdOf(item) == null}
                                >
                                  <Pencil size={15} />{" "}
                                  {statusOf(item) === "DRAFT" ? "Editează" : "Vizualizează"}
                                </button>
                                {statusOf(item) === "PUBLISHED" && versionIdOf(item) != null && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMenuId(null);
                                      navigate(
                                        `/testare/${encodeURIComponent(versionIdOf(item))}/editare?mod=atribuire`,
                                      );
                                    }}
                                  >
                                    <Users size={15} /> Atribuie
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={versionIdOf(item) == null}
                                  onClick={() => {
                                    setMenuId(null);
                                    setReportTest(String(versionIdOf(item)));
                                    setReportPage(1);
                                    setTab("reports");
                                  }}
                                >
                                  <BarChart3 size={15} /> Rezultate
                                </button>
                                {canDelete && item.id != null && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMenuId(null);
                                      setDeleteTarget({ id: item.id, title: item.title });
                                    }}
                                  >
                                    Arhivează testul
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && (
                <div className="pt-empty">Nu există teste pentru filtrele selectate.</div>
              )}
            </div>
            <div className="pt-dashboard-footer">
              <span>
                Afișează {visible.length ? (page - 1) * pageSize + 1 : 0} –{" "}
                {Math.min(page * pageSize, tests.length)} din {tests.length} teste
              </span>
              <label className="pt-pg-size">
                Pe pagină{" "}
                <select
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setDashboardPage(1);
                  }}
                  aria-label="Teste pe pagină"
                >
                  {[4, 8, 12, 24].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => goPage(page - 1)}
                  aria-label="Pagina precedentă"
                >
                  <ChevronLeft size={19} />
                </button>
                {Array.from(
                  { length: Math.min(pages, 5) },
                  (_, i) => Math.max(1, Math.min(pages - 4, page - 2)) + i,
                )
                  .filter((p) => p <= pages)
                  .map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={page === p ? "pt-page-current" : ""}
                      onClick={() => goPage(p)}
                      aria-label={`Pagina ${p}`}
                      aria-current={page === p ? "page" : undefined}
                    >
                      {p}
                    </button>
                  ))}
                <button
                  type="button"
                  disabled={page >= pages}
                  onClick={() => goPage(page + 1)}
                  aria-label="Pagina următoare"
                >
                  <ChevronRight size={19} />
                </button>
              </div>
            </div>
          </section>
        </div>
        <aside className="pt-dashboard-aside">
          <section className="pt-dashboard-card pt-recent-card">
            <div className="pt-dashboard-section-title">
              <Clock3 className="pt-section-blue" size={25} />
              <h2>Încercările mele recente</h2>
              <button type="button" className="pt-aside-link" onClick={() => setTab("results")}>
                Vezi toate <ArrowRight size={17} />
              </button>
            </div>
            {recent.map((item, index) => {
              const score = percentOf(item);
              const displayName =
                item.user_name ??
                item.full_name ??
                item.student_name ??
                item.assignee_name ??
                item.employee_name ??
                null;
              return (
                <button
                  className="pt-dashboard-recent"
                  type="button"
                  key={item.attempt_id ?? item.id ?? index}
                  onClick={() => openFinishedAttempt(item)}
                >
                  <span className="pt-dashboard-recent-icon">
                    <Users size={19} />
                  </span>
                  <span className="pt-recent-text">
                    <strong>
                      {displayName || item.test_title || item.title || "Test profesional"}
                    </strong>
                    <small>
                      {displayName
                        ? (item.test_title ?? item.title ?? "Test profesional")
                        : item.grade != null
                          ? `Nota: ${item.grade}`
                          : "Rezultat personal"}
                    </small>
                  </span>
                  {score != null && (
                    <span
                      className={`pt-score-pill ${item.passed === true ? "pt-score-good" : item.passed === false ? "pt-score-low" : "pt-score-mid"}`}
                    >
                      {Math.round(score)}%
                    </span>
                  )}
                  <time>
                    {dateOf(item)
                      ? new Date(dateOf(item)).toLocaleDateString("ro-RO", {
                          day: "2-digit",
                          month: "2-digit",
                        })
                      : ""}
                  </time>
                </button>
              );
            })}
            {!recent.length && (
              <p className="pt-dashboard-muted">Nu există încă rezultate personale.</p>
            )}
            <button type="button" className="pt-dashboard-all" onClick={() => setTab("results")}>
              Vezi rezultatele mele <ArrowRight size={17} />
            </button>
          </section>
          <section className="pt-dashboard-card pt-results-card">
            <div className="pt-dashboard-section-title">
              <BarChart3 className="pt-section-blue" size={26} />
              <h2>Statistici rezultate</h2>
            </div>
            <div className="pt-dashboard-rate">
              <div
                className={`pt-dashboard-donut ${chartRate == null ? "pt-donut-empty" : ""}`}
                style={{
                  "--pt-rate": `${chartRate ?? 0}%`,
                  backgroundImage: chartRate == null ? "none" : donutBackground,
                  backgroundColor: chartRate == null ? donutBackground : "transparent",
                }}
              >
                <strong>{chartRate == null ? "—" : `${Math.round(chartRate)}%`}</strong>
                <small>
                  Rată de
                  <br />
                  promovare
                </small>
              </div>
              <div className="pt-results-legend">
                <p>
                  <span className="pt-legend-dot pt-dot-green" />
                  Promovați <strong>{passedCount ?? "—"}</strong>
                </p>
                <p>
                  <span className="pt-legend-dot pt-dot-orange" />
                  Nepromovați <strong>{failedCount ?? "—"}</strong>
                </p>
                <p>
                  <span className="pt-legend-dot pt-dot-purple" />
                  Finalizate <strong>{totalCompleted ?? "—"}</strong>
                </p>
                <p className="pt-legend-total">
                  <span className="pt-legend-dot pt-dot-slate" />
                  Evaluate <strong>{evaluated ?? "—"}</strong>
                </p>
              </div>
            </div>
            {chartRate == null && (
              <p className="pt-dashboard-muted">
                {dashboardMetricsError
                  ? "Statisticile sunt momentan indisponibile."
                  : "Rata de promovare este disponibilă după evaluarea rezultatelor."}
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
