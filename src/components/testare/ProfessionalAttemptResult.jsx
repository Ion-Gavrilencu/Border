import { useEffect, useRef } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock3, Trophy, Target, ListChecks, Check, X, CircleX, CircleHelp, Eye, BookOpen, Scale, ShieldCheck } from "lucide-react";
import {isInteractive,interactiveLabel} from "./interactiveQuestionUtils";
import {InteractiveReview} from "./InteractiveQuestion";
import {MediaGallery,MediaImage} from "./TestMedia";
import IntegrityReport from "./IntegrityReport";
import "../../pages/SustinereTestProfesional.css";
import "./InteractiveQuestion.css";
import "./ProfessionalAttemptResult.css";
const keyOf = String;
const formatDuration = (value) => {
  if (value == null) return "—";
  if (!Number.isFinite(Number(value))) return "—";
  const s = Math.max(0, Math.floor(Number(value)));
  if (s < 60) return `${s} sec`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} sec`;
};

export default function ProfessionalAttemptResult({review,attemptId,onBack,backLabel="Înapoi la teste",administrative=false,busy=false,renderManual,manualFooter}) {
    const headingRef = useRef(null);
    const questionRefs = useRef(new Map());
    useEffect(() => {
      headingRef.current?.focus({preventScroll:true});
      headingRef.current?.scrollIntoView({block:"start", behavior:"instant"});
    }, [attemptId, administrative]);
    const a = review.attempt;
    const questions = review.questions || [];
    const answered = questions.filter((q) => q.answered).length;
    const revealed = administrative || (!a.manual_pending && Boolean(review.reveal_answers));
    const needsGrade = (q) => administrative && a.manual_pending && q.question_type === "FREE_TEXT" && q.answer_data != null && !q.manual_evaluated_at;
    const pendingCount = questions.filter(needsGrade).length;
    const correct = revealed ? questions.filter((q) => !needsGrade(q) && q.is_correct).length : null;
    const isPartial = (q) =>
      !needsGrade(q) && q.answered && !q.is_correct && (q.is_partial === true || Number(q.awarded_points) > 0);
    const partial = revealed ? questions.filter(isPartial).length : 0;
    const wrong = revealed
      ? questions.filter((q) => !needsGrade(q) && q.answered && !q.is_correct && !isPartial(q)).length
      : null;
    const unanswered = questions.length - answered;
    const displayGrade = !a.manual_pending && (administrative || a.show_grade !== false) && a.grade != null;
    const displayPercent = !a.manual_pending && (administrative || a.show_grade !== false) && a.percentage != null;
    const percentage = Math.max(0, Math.min(100, Number(a.percentage) || 0));
    const statusOf = (q) =>
      needsGrade(q) ? "pending" : !q.answered ? "unanswered" : q.is_correct ? "correct" : isPartial(q) ? "partial" : "wrong";
    return (
      <section className="st-page st-review-page brr-page">
        {a.completion_reason === "TAB_EXIT" && (
          <div className="st-integrity-notice" role="alert">
            <AlertTriangle size={22} /> <strong>Test finalizat automat</strong>
            <p>
              Pagina de testare a fost părăsită sau redeschisă. Încercarea a fost închisă definitiv.
              Rezultatul reflectă răspunsurile salvate.
            </p>
          </div>
        )}
        <button type="button" className="st-back" onClick={onBack} disabled={busy}>
          <ArrowLeft size={17} /> {backLabel}
        </button>
        <div className="st-review-heading">
          <div>
            <span className="st-eyebrow">BORDER / TESTARE PROFESIONALĂ / REZULTATE</span>
            <h1 ref={headingRef} tabIndex={-1}>{a.title || "Rezultatul testului"}</h1>
            <p>
              {administrative && `${a.user_name_snapshot || "Utilizator"} · `}Încercarea nr. {a.attempt_number} · {questions.length} întrebări
            </p>
          </div>
          <span className={`st-result-status ${a.manual_pending?"bi-manual-note":a.passed===true ? "st-pass" : a.passed===false ? "st-fail" : "bi-manual-note"}`}>
            {a.manual_pending||a.passed==null?<Clock3 size={17}/>:a.passed ? <CheckCircle2 size={17} /> : <CircleX size={17} />}
            {a.manual_pending?"În așteptarea evaluării manuale":a.passed===true ? "Promovat" : a.passed===false?"Nepromovat":"Neevaluat"}
          </span>
        </div>
        {a.manual_pending&&<p className="bi-context bi-manual-note" role="status">{administrative ? "Lucrarea necesită evaluare manuală. Completează punctajele și justificările înainte de finalizare." : "Răspunsurile au fost înregistrate. Nota finală va apărea după evaluarea de către un evaluator autorizat."}</p>}
        <div className="st-review-hero">
          <div className="st-review-score">
            <div
              className="st-score-ring"
              style={{ "--st-progress": `${displayPercent ? percentage : 0}%` }}
            >
              <div className="st-score-ring-inner">
                <Trophy size={24} />
                <strong>
                  {displayGrade ? a.grade : displayPercent ? `${a.percentage}%` : "—"}
                </strong>
                <span>
                  {displayGrade
                    ? "Nota obținută"
                    : displayPercent
                      ? "Scor obținut"
                      : a.manual_pending ? "În așteptarea evaluării" : "Evaluare finalizată"}
                </span>
              </div>
            </div>
          </div>
          <div className="st-review-summary">
            <div className="st-summary-kicker">
              <CheckCircle2 size={17} /> {a.manual_pending ? "În așteptarea evaluării" : "Evaluare finalizată"}
            </div>
            <h2>{administrative ? "Rezultatul evaluării" : "Rezultatul evaluării tale"}</h2>
            <p>
              {a.manual_pending ? "Lucrarea a fost transmisă. Nota va fi disponibilă după evaluarea manuală." : `Testul a fost evaluat. Poți consulta răspunsurile înregistrate mai jos${revealed ? " și variantele corecte." : "."}`}
            </p>
            <div className="st-summary-stats">
              {displayPercent && (
                <div className="st-summary-stat">
                  <Target size={19} />
                  <div>
                    <span>Scor obținut</span>
                    <strong>{a.percentage}%</strong>
                  </div>
                </div>
              )}
              <div className="st-summary-stat">
                <Clock3 size={19} />
                <div>
                  <span>Timp utilizat</span>
                  <strong>{formatDuration(a.duration_seconds ?? (administrative && a.started_at && a.submitted_at ? (new Date(a.submitted_at)-new Date(a.started_at))/1000 : null))}</strong>
                </div>
              </div>
              <div className="st-summary-stat">
                <ListChecks size={19} />
                <div>
                  <span>Completate</span>
                  <strong>
                    {answered} / {questions.length}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="st-review-overview">
          {revealed && (
            <div className="st-overview-item st-overview-correct">
              <CheckCircle2 size={22} />
              <div>
                <strong>{correct}</strong>
                <span>Corecte</span>
              </div>
            </div>
          )}
          {revealed && (
            <div className="st-overview-item st-overview-wrong">
              <CircleX size={22} />
              <div>
                <strong>{wrong}</strong>
                <span>Greșite</span>
              </div>
            </div>
          )}
          {revealed && partial > 0 && (
            <div className="st-overview-item st-overview-neutral">
              <Target size={22} />
              <div>
                <strong>{partial}</strong>
                <span>Parțial corecte</span>
              </div>
            </div>
          )}
          <div className="st-overview-item st-overview-neutral">
            <CircleHelp size={22} />
            <div>
              <strong>{unanswered}</strong>
              <span>Fără răspuns</span>
            </div>
          </div>
        </div>
        {pendingCount > 0 && <div className="st-overview-item st-overview-neutral"><Clock3 size={22}/><div><strong>{pendingCount}</strong><span>De evaluat</span></div></div>}
        {administrative && <section className="st-card brr-integrity"><div className="brr-integrity-copy"><ShieldCheck size={22}/><div><h2>Integritatea încercării</h2><p>Evenimente înregistrate în timpul testului.</p></div></div><IntegrityReport row={a} name={a.user_name_snapshot} title={a.title}/></section>}
        <div className="st-review-section-heading">
          <div>
            <span className="st-eyebrow">ANALIZA TESTULUI</span>
            <h2>{administrative ? "Răspunsurile utilizatorului" : "Răspunsurile tale"}</h2>
            <p>{administrative ? "Consultă răspunsurile și punctajele acordate." : "Verifică fiecare întrebare și variantele selectate."}</p>
          </div>
          <span className="st-question-count">
            <ListChecks size={17} /> {questions.length} întrebări
          </span>
        </div>
        {questions.length > 0 && <nav className="brr-jump" aria-label="Navigare între întrebări"><strong>Acces rapid la întrebări</strong><div className="brr-jump-items">{questions.map((q,i)=><button type="button" key={q.id} className={`brr-jump-button brr-${revealed?statusOf(q):"hidden"}`} aria-label={`Întrebarea ${i+1}${revealed? ({correct:", corectă",wrong:", greșită",pending:", de evaluat",partial:", parțial corectă",unanswered:", fără răspuns"}[statusOf(q)]||""):""}`} onClick={()=>{const el=questionRefs.current.get(q.id);el?.focus({preventScroll:true});el?.scrollIntoView({block:"start",behavior:"auto"});}}>{i+1}</button>)}</div></nav>}
        <div className="st-review-list">
          {questions.map((q, i) => {
            const status = revealed ? statusOf(q) : "hidden";
            return (
              <article className={`st-card st-review-question st-question-${status}`} key={q.id} tabIndex={-1} ref={el=>{if(el)questionRefs.current.set(q.id,el);else questionRefs.current.delete(q.id);}}>
                <div className="st-review-question-head">
                  <span className="st-question-index">{String(i + 1).padStart(2, "0")}</span>
                  <div className="st-review-question-main">
                    <h3>{q.question_text}</h3>{q.question_type!=="HOTSPOT"&&<MediaGallery ids={q.media_ids||[]} attemptId={attemptId}/>} 
                    <span>
                      {isInteractive(q.question_type)?interactiveLabel(q.question_type):q.question_type === "ORDERING" ? "Ordonare" : q.question_type === "MULTIPLE_CHOICE"
                        ? "Răspunsuri multiple"
                        : "Răspuns unic"}
                    </span>
                  </div>
                  <div className="st-review-question-meta">
                    <span
                      className={`st-question-badge st-badge-${status === "partial" || status === "pending" ? "unanswered" : status}`}
                    >
                      {revealed ? (
                        status === "correct" ? (
                          <CheckCircle2 size={15} />
                        ) : status === "wrong" ? (
                          <CircleX size={15} />
                        ) : (
                          <CircleHelp size={15} />
                        )
                      ) : (
                        <Eye size={15} />
                      )}
                      {revealed
                        ? status === "pending" ? "De evaluat" : status === "correct"
                          ? "Corect"
                          : status === "partial"
                            ? "Parțial corect"
                            : status === "wrong"
                              ? "Greșit"
                              : "Fără răspuns"
                        : q.answered
                          ? "Înregistrat"
                          : "Fără răspuns"}
                    </span>
                    <span className="st-review-points">
                      {needsGrade(q) ? `De evaluat / ${q.points} pct.` : revealed && q.awarded_points != null
                        ? `${q.awarded_points} / ${q.points} pct.`
                        : `${q.points} pct.`}
                    </span>
                  </div>
                </div>
                {isInteractive(q.question_type)&&<InteractiveReview question={q} attemptId={attemptId} reveal={revealed}/>}
                <div className="st-review-options">
                  {(q.options || []).map((o) => {
                    const selected = (q.selected_option_ids || []).map(keyOf).includes(keyOf(o.id));
                    const correctOption = revealed && q.question_type !== "ORDERING" && o.is_correct === true;
                    const incorrectSelected = revealed && q.question_type !== "ORDERING" && selected && !correctOption;
                    return (
                      <div
                        className={`st-review-option ${correctOption ? "st-answer-correct" : incorrectSelected ? "st-answer-wrong" : selected ? "st-answer-selected" : ""}`}
                        key={o.id}
                      >
                        <span className="st-option-mark">
                          {correctOption ? (
                            <Check size={15} />
                          ) : incorrectSelected ? (
                            <X size={15} />
                          ) : selected ? (
                            <Check size={15} />
                          ) : null}
                        </span>
                        <div className="st-option-text">{q.question_type === "ORDERING" && selected && `Poziția aleasă: ${(q.selected_option_ids||[]).map(keyOf).indexOf(keyOf(o.id))+1} · `}{q.question_type === "ORDERING" && revealed && o.correct_rank != null && `Poziția corectă: ${o.correct_rank} · `}{o.option_text}<MediaImage id={o.media_id} attemptId={attemptId}/></div>
                        <span className="st-option-labels">
                          {selected && (
                            <span className="st-option-label st-label-selected">Ales</span>
                          )}
                          {correctOption && (
                            <span className="st-option-label st-label-correct">Corect</span>
                          )}
                          {incorrectSelected && (
                            <span className="st-option-label st-label-wrong">Greșit</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {revealed && (q.explanation || q.legal_reference) && (
                  <div className="st-review-notes">
                    {q.explanation && (
                      <p>
                        <BookOpen size={16} />
                        <span>
                          <strong>Explicație:</strong> {q.explanation}
                        </span>
                      </p>
                    )}
                    {q.legal_reference && (
                      <p>
                        <Scale size={16} />
                        <span>
                          <strong>Temei:</strong> {q.legal_reference}
                        </span>
                      </p>
                    )}
                  </div>
                )}
                {needsGrade(q) && renderManual?.(q)}
              </article>
            );
          })}
        </div>
        {!revealed && (
          <div className="st-review-locked">
            <Eye size={19} />
            <span>
              Răspunsurile corecte nu sunt încă disponibile conform setărilor acestui test.
            </span>
          </div>
        )}
        {administrative && manualFooter}
        <div className="st-review-bottom">
          <button type="button" className="st-primary" onClick={onBack} disabled={busy}>
            <ArrowLeft size={17} /> {backLabel}
          </button>
        </div>
      </section>
    );
  
}
