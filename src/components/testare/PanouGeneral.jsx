import { TestingStats, TestingPagination } from "./TestingUI";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Eye,
  Pencil,
  FileCheck2,
  Search,
  Users,
  BarChart3,
  CalendarDays,
  Layers3,
  ChevronRight,
  ListChecks,
  ClipboardCheck,
  Play,
  MoreHorizontal,
  X,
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
    dashboardSearch,
    setDashboardSearch,
    dashboardPage,
    setDashboardPage,
    managed = [],
    attemptRows = [],
    openEditor,
    versionIdOf,
  } = ctx;
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("newest");
  const [menuId, setMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const pageSize = 5;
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
    { label: "Teste disponibile", value: metrics?.total_tests ?? "—", detail: `${metrics?.active_tests ?? "—"} active`, Icon: Layers3 },
    { label: "Încercări", value: attemptsCount, detail: `${totalCompleted ?? "—"} finalizate`, Icon: ClipboardCheck },
    { label: "Rezultate evaluate", value: evaluated ?? "—", detail: "Cu rezultat stabilit", Icon: FileCheck2 },
    { label: "Destinatari unici", value: metrics?.unique_recipients ?? "—", detail: "Utilizatori activi atribuiți", Icon: Users },
  ];
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = Number(category !== "all") + Number(status !== "all") + Number(sort !== "newest");
  const resetFilters = () => { setDashboardSearch(""); setCategory("all"); setStatus("all"); setSort("newest"); setDashboardPage(1); };
  const changeFilter = (setter) => (event) => { setter(event.target.value); setDashboardPage(1); };
  const goPage = (next) => setDashboardPage(Math.max(1, Math.min(pages, next)));
  return (
    <div className="bpg">
      {dashboardMetricsError && <p className="bpg-error" role="alert">Statisticile nu au putut fi încărcate: {dashboardMetricsError}</p>}
      <TestingStats items={stats} />
      <div className="bpg-grid">
        <section className="bpg-card bpg-tests">
          <header className="bpg-card-head"><div><h2>Teste recente</h2><p>Gestionează testele și versiunile acestora.</p></div><button type="button" className="bpg-link" onClick={()=>ctx.changeTab("manage")}>Toate testele <ArrowRight size={16}/></button></header>
          <div className="bpg-searchbar"><label className="bpg-search"><Search size={19}/><input aria-label="Caută teste" placeholder="Caută un test…" value={dashboardSearch} onChange={e=>{setDashboardSearch(e.target.value);setDashboardPage(1);}}/>{dashboardSearch && <button type="button" className="bpg-icon" aria-label="Șterge căutarea" onClick={()=>{setDashboardSearch("");setDashboardPage(1);}}><X size={17}/></button>}</label><button type="button" className="bpg-outline" aria-expanded={filtersOpen} aria-controls="bpg-filters" onClick={()=>setFiltersOpen(v=>!v)}><ListChecks size={18}/> Filtre{filterCount ? ` (${filterCount})` : ""}</button></div>
          {filtersOpen && <div id="bpg-filters" className="bpg-filters">
            <label>Categorie<select value={category} onChange={changeFilter(setCategory)}><option value="all">Toate categoriile</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
            <label>Stare<select value={status} onChange={changeFilter(setStatus)}><option value="all">Toate stările</option>{[["active","Active"],["draft","Ciorne"],["scheduled","Programate"],["finished","Finalizate"],["unknown","Alte stări"]].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label>Sortare<select value={sort} onChange={changeFilter(setSort)}><option value="newest">Mai noi</option><option value="oldest">Mai vechi</option><option value="title">Titlu A–Z</option></select></label>
          </div>}
          <div className="bpg-count"><span aria-live="polite">{tests.length} din {allTests.length} teste</span>{(filterCount>0||dashboardSearch)&&<button type="button" className="bpg-link" onClick={resetFilters}>Resetează</button>}</div>
          <div className="bpg-list">
            <div className="bpg-table-head" aria-hidden="true"><span>Denumire test</span><span>Întrebări</span><span>Durată</span><span>Încercări</span><span>Stare</span><span>Acțiuni</span></div>
            {visible.map((item,index)=>{
              const st=statusMeta(item), key=item.id??item.version_id??`${page}-${index}`, version=versionIdOf(item);
              return <article className="bpg-test" key={key}>
                <div className="bpg-test-name"><button type="button" className="bpg-name" disabled={version==null} onClick={()=>openEditor(item)}>{item.title??item.test_title??"Test fără titlu"}</button><small>{item.category_name??item.category??"General"}{dateLabel(dateOf(item)) ? ` · ${dateLabel(dateOf(item))}` : ""}</small></div>
                <div className="bpg-test-value"><small>Întrebări</small><strong>{item.question_count??item.questions_count??"—"}</strong></div>
                <div className="bpg-test-value"><small>Durată</small><strong>{item.duration_minutes!=null?`${item.duration_minutes} min`:"—"}</strong></div>
                <div className="bpg-test-value"><small>Încercări</small><strong>{attemptCountFor(item)}</strong></div>
                <span className={`bpg-status bpg-status-${st.cls}`}><i/>{st.label}</span>
                <div className="bpg-row-actions"><button type="button" className="bpg-icon bpg-view" aria-label="Deschide testul" title="Deschide testul" disabled={version==null} onClick={()=>openEditor(item)}><Eye size={19}/><span>Deschide</span></button>{canManage&&<button type="button" className="bpg-icon" aria-label="Mai multe acțiuni" aria-expanded={menuId===key} onClick={e=>toggleMenu(e,key)}><MoreHorizontal size={21}/></button>}</div>
                {menuId===key&&canManage&&menuPosition&&createPortal(<div className="bpg-menu" ref={menuPanel} style={{position:"fixed",...menuPosition}}>
                  <button type="button" disabled={version==null} onClick={()=>{closeMenu();openEditor(item);}}><Pencil size={16}/> {statusOf(item)==="DRAFT"?"Editează":"Vizualizează"}</button>
                  {statusOf(item)==="PUBLISHED"&&version!=null&&<button type="button" onClick={()=>{closeMenu();navigate(`/testare/${encodeURIComponent(version)}/editare?mod=atribuire`);}}><Users size={16}/> Atribuie</button>}
                  <button type="button" disabled={version==null} onClick={()=>{closeMenu();setReportTest(String(version));setReportPage(1);ctx.changeTab("reports");}}><BarChart3 size={16}/> Rezultate</button>
                  {canDelete&&item.id!=null&&<button type="button" className="bpg-danger" onClick={()=>{closeMenu();setDeleteTarget({id:item.id,title:item.title});}}>Arhivează testul</button>}
                </div>,document.body)}
              </article>;
            })}
            {!visible.length&&<p className="bpg-empty">{allTests.length ? "Nu există teste pentru filtrele selectate." : "Nu există încă teste."}</p>}
          </div>
          <TestingPagination page={page} pages={pages} onChange={goPage} label="Paginare teste recente" />
        </section>
        <aside className="bpg-aside">
          <section className="bpg-card bpg-performance"><header className="bpg-card-head"><div><h2>Performanța testării</h2><p>Rezultatele evaluate</p></div><BarChart3 size={21}/></header>
            <div className="bpg-rate"><div className="bpg-ring" style={{background:donutBackground}}><div><strong>{rate==null?"—":`${Math.round(rate)}%`}</strong><small>Promovare</small></div></div><div className="bpg-legend"><div><span><i className="bpg-green"/>Promovate</span><b>{passedCount??"—"}</b></div><div><span><i className="bpg-orange"/>Nepromovate</span><b>{failedCount??"—"}</b></div></div></div>
            {rate==null&&<p className="bpg-empty">Rata este indisponibilă până la evaluarea rezultatelor.</p>}
            <button type="button" className="bpg-outline bpg-full" onClick={()=>{setReportTest("all");setReportPage(1);ctx.changeTab("reports");}}>Vezi rezultatele <ArrowRight size={17}/></button>
          </section>
          {canManage&&<section className="bpg-card bpg-quick"><header className="bpg-card-head"><div><h2>Acces rapid</h2><p>Administrarea testării</p></div></header>{[["assignments","Atribuiri",Users],["attempts","Încercări și evaluări",ClipboardCheck],["bank","Bancă de întrebări",Layers3]].map(([id,label,Icon])=><button key={id} type="button" onClick={()=>ctx.changeTab(id)}><Icon size={20}/><span>{label}</span><ChevronRight size={17}/></button>)}</section>}
        </aside>
      </div>
    </div>
  );
}
