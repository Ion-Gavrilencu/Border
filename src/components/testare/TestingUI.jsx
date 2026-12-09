import { ChevronLeft, ChevronRight, ChevronDown, Check, LayoutDashboard, Settings2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export function TestingStats({ items = [] }) {
  return <div className="btu-stats">
    {items.map(({ label, value, detail, Icon, tone }) => (
      <article className="btu-stat" key={label}>
        {Icon && <span className={`btu-stat-icon${tone === "green" ? " btu-stat-success" : ""}`} aria-hidden="true"><Icon size={22} /></span>}
        <div className="btu-stat-copy">
          <span className="btu-stat-label">{label}</span>
          <strong>{value ?? "—"}</strong>
          {detail != null && detail !== "" && <small>{detail}</small>}
        </div>
      </article>
    ))}
  </div>;
}

export function TestingPagination({ page, pages, onChange, label = "Paginare" }) {
  if (pages <= 1) return null;
  return <nav className="btu-pagination" aria-label={label}>
    <button type="button" aria-label="Pagina precedentă" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft size={20} /></button>
    <span aria-live="polite">Pagina {page} din {pages}</span>
    <button type="button" aria-label="Pagina următoare" disabled={page >= pages} onClick={() => onChange(page + 1)}><ChevronRight size={20} /></button>
  </nav>;
}

const sectionDescriptions = {
  dashboard: "Imagine de ansamblu", assigned: "Evaluări atribuite", results: "Istoricul personal",
  development: "Pregătire și progres", manage: "Creare și configurare", attempts: "Încercări și evaluare manuală",
  assignments: "Distribuirea testelor", reports: "Performanță și rezultate", bank: "Gestionarea întrebărilor", settings: "Configurarea modulului",
};

export function TestingSectionPicker({ label, items, value, onChange, mobile = false }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const panel = useRef(null);
  const id = useId();
  const selected = items.find(item => item.id === value);
  useEffect(() => {
    if (!open) return;
    const close = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  useEffect(() => { if (open) (panel.current?.querySelector('[aria-current="page"]') || panel.current?.querySelector('button'))?.focus(); }, [open]);
  useEffect(() => { setOpen(false); }, [value]);
  function handleKey(event) {
    if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
    if (!open || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(panel.current?.querySelectorAll('button') || []);
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : event.key === "ArrowDown" ? (current + 1) % buttons.length : (current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length);
    buttons[next]?.focus();
  }
  const CurrentIcon = selected?.icon || (mobile ? LayoutDashboard : Settings2);
  return <div ref={root} className={`bpg-nav-select btu-picker${mobile ? " bpg-nav-mobile" : ""}`} onKeyDown={handleKey} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <span id={`${id}-label`} className="btu-picker-label">{label}</span>
    <button ref={trigger} type="button" className="btu-picker-trigger" aria-labelledby={`${id}-label ${id}-value`} aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen(v => !v)} onKeyDown={event => { if (!open && ["ArrowDown","ArrowUp"].includes(event.key)) { event.preventDefault(); setOpen(true); } }}>
      <CurrentIcon size={19} aria-hidden="true"/><span id={`${id}-value`}>{selected?.label || "Alege secțiunea"}</span><ChevronDown size={17} className="btu-picker-chevron" aria-hidden="true"/>
    </button>
    <div id={`${id}-panel`} ref={panel} className="btu-picker-panel" hidden={!open} role="group" aria-labelledby={`${id}-label`}>
      <div className="btu-picker-caption">{label}</div>
      {items.map(({id: key, label: name, icon: Icon}) => <button key={key} type="button" aria-current={key === value ? "page" : undefined} onClick={() => { setOpen(false); trigger.current?.focus(); onChange(key); }}>
        <span className="btu-picker-icon"><Icon size={19} aria-hidden="true"/></span><span className="btu-picker-copy"><strong>{name}</strong><small>{sectionDescriptions[key]}</small></span>{key === value ? <Check size={17} aria-hidden="true"/> : <ChevronRight size={15} aria-hidden="true"/>}
      </button>)}
    </div>
  </div>;
}
