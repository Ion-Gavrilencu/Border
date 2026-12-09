import React, { useId, useState, useEffect, useRef } from "react";
import {
  ClipboardList,
  SlidersHorizontal,
  Settings2,
  ShieldCheck,
  Layers3,
  Target,
  Star,
  Calculator,
  Clock3,
  RefreshCw,
  Info,
  ChevronDown,
  Plus,
  X,
} from "lucide-react";
import { getTestPreferences, saveTestPreferences } from "../../services/professionalTestingService";
import "./DetaliiTest.css";
import "./DetaliiTestV4.css";

const CATEGORIES = [
  "Activitate operațională",
  "Legislație",
  "Management",
  "Documente",
  "Juridic",
  "General",
];
function Field({ label, required = false, hint, icon: Icon, children, action, className = "" }) {
  const id = useId();
  const InputGroup = action ? "div" : React.Fragment;
  return (
    <div className={`pte-field ptd-field ${className}`}>
      <div className="ptd-label-line">
        <label className="ptd-field-label" htmlFor={id}>
          {label}
          {required && <b> *</b>}
        </label>
        {hint && (
          <span className="ptd-hint" title={hint}>
            <Info size={15} />
          </span>
        )}
      </div>
      <InputGroup {...(action ? { className: "ptd-input-group" } : {})}>
      <div className="ptd-input-wrap">
        {Icon && <Icon className="ptd-input-icon" size={19} aria-hidden="true" />}
        {React.Children.map(children, (child) =>
          React.isValidElement(child) && ["input", "select", "textarea"].includes(child.type)
            ? React.cloneElement(child, {
                id,
                required,
                "aria-describedby": hint ? `${id}-hint` : undefined,
              })
            : child,
        )}
      </div>
      {action}
      </InputGroup>
      {hint && (
        <small className="ptd-help" id={`${id}-hint`}>
          {hint}
        </small>
      )}
    </div>
  );
}
function Switch({ checked, onChange, label, hint }) {
  return (
    <label className="pte-switch-row ptd-switch-row">
      <input
        type="checkbox"
        role="switch"
        checked={!!checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="pte-switch" aria-hidden="true" />
      <span className="ptd-switch-text">
        {label}
        {hint && <small className="ptd-help">{hint}</small>}
      </span>
    </label>
  );
}
function Section({ icon: Icon, title, subtitle, children, advanced = false }) {
  const heading = <><span className="ptd-section-symbol"><Icon size={20} aria-hidden="true" /></span><span className="ptd-section-copy"><span className="ptd-section-name">{title}</span><small>{subtitle}</small></span></>;
  return advanced ? (
    <details className="ptd-section ptd-advanced">
      <summary>{heading}<ChevronDown className="ptd-chevron" size={18} aria-hidden="true" /></summary>
      <div className="ptd-section-body">{children}</div>
    </details>
  ) : (
    <section className="ptd-section"><h3 className="ptd-section-heading">{heading}</h3><div className="ptd-section-body">{children}</div></section>
  );
}
export default function DetaliiTest({ form, set }) {
  const [personal, setPersonal] = useState([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const categoryLock = useRef(false);
  const inputRef = useRef(null);
  const addId = useId();
  const normalize = (value) => value.trim().toLocaleLowerCase("ro");
  useEffect(() => {
    let active = true;
    getTestPreferences().then((result) => {
      if (active && !categoryLock.current) setPersonal(result?.preferences?.personalCategories || []);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => { if (adding) inputRef.current?.focus(); }, [adding]);
  const categories = [...new Map([
    ...CATEGORIES,
    ...(Array.isArray(form.personalCategories) ? form.personalCategories : []),
    ...(Array.isArray(personal) ? personal : []),
    ...(form.category ? [form.category] : []),
  ].map((value) => [normalize(value), value])).values()];
  const addCategory = async () => {
    if (categoryLock.current) return;
    const value = name.trim();
    if (!value || value.length > 100) { setCategoryError("Introdu o denumire între 1 și 100 de caractere."); return; }
    const existing = categories.find((item) => normalize(item) === normalize(value));
    if (existing) { set("category", existing); setAdding(false); setName(""); setCategoryError(""); return; }
    categoryLock.current = true;
    setSaving(true);
    setCategoryError("");
    try {
      // PUT replaces preferences: read latest values and preserve unrelated settings.
      const result = await getTestPreferences();
      const preferences = result?.preferences || {};
      const current = Array.isArray(preferences.personalCategories) ? preferences.personalCategories : [];
      const match = current.find((item) => normalize(item) === normalize(value));
      if (!match && current.length >= 30) throw new Error("Limita este de 30 de categorii personale. Gestionează-le din Setări.");
      const next = match ? current : [...current, value];
      if (!match) await saveTestPreferences({ ...preferences, personalCategories: next });
      setPersonal(next);
      set("personalCategories", next);
      set("category", match || value);
      setAdding(false);
      setName("");
    } catch (error) {
      setCategoryError(error?.response?.data?.message || error.message || "Categoria nu a putut fi salvată.");
    } finally { categoryLock.current = false; setSaving(false); }
  };
  const bind = (key) => ({ value: form[key] ?? "", onChange: (e) => set(key, e.target.value) });
  const toggle = (key) => ({ checked: form[key], onChange: (value) => set(key, value) });
  const canRetry = form.allowRetake && Number(form.maxAttempts) > 1;
  return (
    <section className="pte-card ptd-details-card" aria-labelledby="ptd-title">
      <div className="pte-card-heading ptd-card-heading">
        <span className="pte-section-icon">
          <ClipboardList size={26} />
        </span>
        <div>
          <h2 id="ptd-title">Detalii test</h2>
          <p>Completează informațiile de bază și regulile testului.</p>
        </div>
      </div>
      <Section icon={ClipboardList} title="Informații generale" subtitle="Identificarea și scopul testului">
      <div className="pte-fields two ptd-general-grid">
        <Field label="Titlu test" required>
          <input
            {...bind("title")}
            maxLength={250}
            placeholder="Ex.: Testarea cunoștințelor de frontieră"
          />
        </Field>
        <div className="ptd-category-block">
          <Field label="Categorie" required icon={ShieldCheck} action={
            <button type="button" className="ptd-category-add ptd-category-inline" aria-label={adding ? "Închide adăugarea categoriei" : "Adaugă categorie"} title={adding ? "Închide" : "Adaugă categorie"} aria-expanded={adding} aria-controls={`${addId}-editor`} disabled={saving} onClick={() => { setAdding(!adding); setCategoryError(""); if (adding) setName(""); }}>
              {adding ? <X size={20} /> : <Plus size={20} />}
            </button>
          }>
            <select {...bind("category")} disabled={saving}>
              <option value="">Selectează categoria</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </Field>
          {adding && (
            <div className="ptd-category-editor" id={`${addId}-editor`}>
              <label htmlFor={addId}>Categorie nouă</label>
              <input id={addId} ref={inputRef} value={name} maxLength={100} disabled={saving} placeholder="Ex.: Controlul documentelor" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCategory(); } if (e.key === "Escape" && !saving) { e.preventDefault(); setAdding(false); setCategoryError(""); } }} />
              <div className="ptd-category-actions">
                <button type="button" className="ptd-category-cancel" disabled={saving} onClick={() => { setAdding(false); setName(""); setCategoryError(""); }}><X size={16} /> Anulează</button>
                <button type="button" className="ptd-category-save" disabled={saving || !name.trim()} onClick={addCategory}>{saving ? "Se salvează…" : "Salvează categoria"}</button>
              </div>
              <small>Categoria va fi disponibilă și la testele viitoare ale contului tău.</small>
              {categoryError && <p className="ptd-category-error" role="alert">{categoryError}</p>}
            </div>
          )}
        </div>
      </div>
      <Field label="Descriere (opțional)" className="ptd-description">
        <textarea
          {...bind("description")}
          rows={3}
          maxLength={10000}
          placeholder="Descrie obiectivul și conținutul testului..."
        />
      </Field>
      </Section>
      <Section icon={SlidersHorizontal} title="Evaluare și punctaj" subtitle="Stabilește criteriile de promovare">
        <div className="ptd-form-grid">
        <Field label="Metodă de notare" icon={Layers3}>
          <select {...bind("grading")}>
            <option value="grade-percent">Notă + procent</option>
            <option value="percent">Doar procent</option>
            <option value="grade">Doar notă</option>
          </select>
        </Field>
        <Field label="Prag de promovare" required icon={Target}>
          <input {...bind("passThreshold")} type="number" min="0" max="100" step="0.01" />
          <span className="ptd-input-suffix">%</span>
        </Field>
        <Field label="Nota maximă" icon={Star}>
          <input {...bind("maxGrade")} type="number" min="1" max="10" step="0.1" />
        </Field>
        <Field label="Rotunjire notă" icon={Calculator}>
          <select {...bind("rounding")}>
            <option value="one-decimal">La o zecimală (ex. 8,5)</option>
            <option value="integer">La număr întreg</option>
            <option value="two-decimals">La două zecimale</option>
          </select>
        </Field>
        <Field
          className="ptd-wide-field"
          label="Punctaj răspunsuri multiple"
          hint="În modul cu penalizare, fiecare opțiune greșită anulează o opțiune corectă. Punctajul nu poate fi negativ."
        >
          <select {...bind("scoringMode")}>
            <option value="exact">Integral sau zero</option>
            <option value="partial">Parțial (zero dacă există opțiuni greșite)</option>
            <option value="penalized">Parțial cu penalizare</option>
          </select>
        </Field>
        </div>
      </Section>
      <Section icon={Clock3} title="Desfășurarea testului" subtitle="Durată, încercări și selecția întrebărilor">
        <div className="ptd-form-grid">
        <Field label="Durata testului" required icon={Clock3}>
          <input {...bind("duration")} type="number" min="1" max="480" step="1" />
          <span className="ptd-input-suffix">minute</span>
        </Field>
        <Field label="Număr de încercări" icon={RefreshCw}>
          <input {...bind("maxAttempts")} type="number" min="1" max="100" step="1" />
        </Field>
        <Field
          label="Navigare între întrebări"
          hint="În modul secvențial, următoarea întrebare se deblochează pe server; întrebările anterioare nu mai pot fi modificate."
        >
          <select {...bind("navigationMode")}>
            <option value="free">Navigare liberă</option>
            <option value="sequential">Secvențială, fără revenire</option>
          </select>
        </Field>
        <Field
          label="Întrebări per încercare"
          icon={Layers3}
          hint="0 = toate întrebările. O valoare pozitivă selectează aleatoriu acel număr, fără repetări. Selecția rămâne fixă pe durata încercării."
        >
          <input {...bind("questionLimit")} type="number" min="0" max="10000" step="1" />
        </Field>
        <p className="ptd-help" role="status">
          În bancă: {form.questions.length} · Per încercare:{" "}
          {Number(form.questionLimit) || form.questions.length}
        </p>
        {Number(form.questionLimit) > form.questions.length && (
          <p className="ptd-help">Adaugă suficiente întrebări înainte de publicare.</p>
        )}
        </div>
        <div className="ptd-form-grid">
        <Switch {...toggle("shuffleQuestions")} label="Amestecă întrebările" />
        <Switch {...toggle("shuffleAnswers")} label="Amestecă variantele de răspuns" />
        </div>
      </Section>
      <Section icon={Settings2} title="Rezultate și feedback" subtitle="Ce informații primește participantul" advanced>
        <div className="ptd-feedback-layout">
        <Field
          className="ptd-feedback-policy"
          label="Dezvăluirea răspunsurilor corecte"
          hint={form.revealAnswers === "MANUAL" ? "Administratorul sau editorul responsabil autorizează accesul din revizuirea fiecărei încercări finalizate." : "Alege când participantul poate consulta variantele corecte."}
        >
          <select
            value={form.revealAnswers ?? (form.showCorrect ? "AFTER_SUBMISSION" : "NEVER")}
            onChange={(e) => set("revealAnswers", e.target.value)}
          >
            <option value="NEVER">Niciodată</option>
            <option value="AFTER_SUBMISSION">După finalizarea încercării</option>
            <option value="AFTER_DEADLINE">După expirarea termenului</option>
            <option value="MANUAL">După autorizare manuală</option>
          </select>
        </Field>
        <div className="ptd-feedback-switches">
        <Switch {...toggle("showGrade")} label="Afișează nota imediat după finalizare" />
        <Switch {...toggle("showExplanations")} label="Afișează explicații la răspunsuri" />
        <Switch
          {...toggle("notifyResult")}
          label="Notifică participantul la finalizare (în aplicație)"
        />
        </div>
        </div>
      </Section>
      <Section icon={ShieldCheck} title="Integritatea testării" subtitle="Inactivitate și părăsirea paginii" advanced>
        <div className="ptd-form-grid">
        <Field
          label="Avertizare de inactivitate"
          hint="Intervalul maxim fără activitate. Finalizarea automată este opțională."
        >
          <select
            {...bind("idleWarningMinutes")}
            onChange={(e) => {
              set("idleWarningMinutes", e.target.value);
              if (!Number(e.target.value)) set("idleAutoFinish", false);
            }}
          >
            {[0, 2, 5, 10, 15, 30].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Dezactivată" : `${n} minute`}
              </option>
            ))}
          </select>
        </Field>
        <Switch
          checked={!!form.idleAutoFinish && Number(form.idleWarningMinutes) > 0}
          onChange={(v) => set("idleAutoFinish", v && Number(form.idleWarningMinutes) > 0)}
          label="Finalizează automat pentru inactivitate"
          hint="Avertizare cu 60 secunde înainte. Necesită pagina vizibilă și conexiune continuă."
        />
        <Field label="Politica de integritate" hint="Regula se salvează la începerea încercării.">
          <select value={form.integrityPolicy ?? "INHERIT"} onChange={e => set("integrityPolicy",e.target.value)}>
            <option value="INHERIT">Utilizează setările generale</option>
            <option value="OFF">Părăsirea permisă</option>
            <option value="MONITOR_ONLY">Doar monitorizare</option>
            <option value="WARNING">Avertizare</option>
            <option value="AUTO_FINISH">Finalizare automată imediată</option>
          </select>
        </Field>
        <Field label="Prag de avertizare">
          <select {...bind("tabWarningLimit")} disabled={form.integrityPolicy !== "WARNING"}>
            {[1, 2, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        </div>
      </Section>
      <Section icon={RefreshCw} title="Reguli de reîncercare" subtitle="Reluarea testului și intervalul dintre încercări" advanced>
        <div className="ptd-retry-layout">
        <Switch {...toggle("allowRetake")} label="Permite reluarea testului după finalizare" hint="Reluarea este posibilă în limita numărului de încercări configurat." />
        <Field
          label="Interval minim între încercări"
          icon={Clock3}
          hint={
            canRetry
              ? "Se aplică după finalizarea sau expirarea unei încercări, în cadrul aceleiași atribuiri."
              : "Permite reluarea și configurează cel puțin două încercări pentru a utiliza intervalul."
          }
        >
          <select {...bind("retryIntervalHours")} disabled={!canRetry}>
            <option value="0">Fără interval</option>
            <option value="1">1 oră</option>
            <option value="24">24 ore</option>
            <option value="48">48 ore</option>
          </select>
        </Field>
        </div>
      </Section>
    </section>
  );
}
