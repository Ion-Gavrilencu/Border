import {isInteractive,interactiveLabel,typeLabels,defaultConfig} from "../testare/interactiveQuestionUtils";
import {InteractiveEditor} from "../testare/InteractiveQuestion";
import { MediaPicker } from "../testare/TestMedia";
import "./Intrebari.css";
import React, { useState } from "react";
import {
  ListChecks,
  Upload,
  FileQuestion,
  Database,
  Save,
  Search,
  ArrowUp,
  ArrowDown,
  Download,
  Plus,
  GripVertical,
  Copy,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Trash2,
  HelpCircle,
  MoreHorizontal,
  Play,
} from "lucide-react";
import api from "../../services/api";
import { toast } from "sonner";
import { bankPayload, validBankPayload } from "../testare/questionBankUtils";

const TRUE_FALSE_ANSWERS = [
  { text: "Adevărat", correct: false },
  { text: "Fals", correct: false },
];

const Field = ({ label, required, children }) => (
  <label className="pte-field">
    <span>
      {label}
      {required && <b> *</b>}
    </span>
    {children}
  </label>
);

const getType = (question, questionType) => {
  const type = questionType(question);
  if (isInteractive(type)) return type.toLowerCase();
  if (type === "ordering" || type === "ORDERING") return "ordering";

  if (type === "truefalse" || type === "TRUE_FALSE") {
    return "truefalse";
  }

  if (type === "multiple" || type === "MULTIPLE_CHOICE") {
    return "multiple";
  }

  return "single";
};

const typeLabel = (type) => {
  if(isInteractive(type)) return interactiveLabel(type);
  if (type === "ordering") return "Ordonare";
  if (type === "multiple") return "Răspuns multiplu";
  if (type === "truefalse") return "Adevărat sau fals";
  return "Un singur răspuns";
};

export default function Intrebari({
  form,
  set,
  onImportQuestions,
  onExportQuestions,
  onPreview,
  newId,
  setSelectedQuestionId,
  addQuestion,
  selectedIndex,
  setDraggedQuestion,
  draggedQuestion,
  reorderQuestion,
  questionType,
  questionValid,
  duplicateQuestion,
  questionCounts,
  selectedQuestion,
  updateQuestion,
  changeQuestionType,
  setCorrectAnswer,
  showExplanation,
  setShowExplanation,
  removeQuestion,
}) {
  const [menuId, setMenuId] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [savingBank, setSavingBank] = useState(false);
  const saveToBank = async (question) => {
    if (savingBank) return;
    const payload = bankPayload(question, form.category);
    if (!validBankPayload(payload)) {
      toast.error("Completează categoria, întrebarea și răspunsurile corecte.");
      return;
    }
    setSavingBank(true);
    try {
      const { data } = await api.post("/testare/banca", { items: [payload], skipDuplicates: true });
      if (data.added) toast.success("Întrebarea a fost salvată în bancă.");
      else toast.info("Întrebarea există deja în această categorie.");
      window.dispatchEvent(new Event("border:question-bank-updated"));
    } catch (error) {
      toast.error(error?.response?.data?.message || "Salvarea în bancă a eșuat.");
    } finally {
      setSavingBank(false);
    }
  };
  const [draggedAnswer, setDraggedAnswer] = useState(null);

  const questions = form.questions || [];
  const total = questions.length;

  const currentType = selectedQuestion ? getType(selectedQuestion, questionType) : "single";


  const counts = {
    single: 0,
    multiple: 0,
    truefalse: 0,
    ordering: 0,
    ...Object.fromEntries(Object.keys(typeLabels).map(k=>[k.toLowerCase(),0])),
  };

  questions.forEach((question) => {
    const type = getType(question, questionType);
    counts[type] += 1;
  });

  const changeType = (type) => {
    if (!selectedQuestion) return;
    if(type===currentType)return;
    if(isInteractive(type)){
      if(!window.confirm("Schimbarea tipului înlocuiește variantele și configurația răspunsului. Continui?"))return;
      updateQuestion(selectedIndex,{type,answers:[],interactiveConfig:defaultConfig(type)});return;
    }
    if(isInteractive(currentType)){
      if(!window.confirm("Schimbarea tipului elimină configurația interactivă. Continui?"))return;
      updateQuestion(selectedIndex,{type,interactiveConfig:null,answers:type==="truefalse"?[{text:"Adevărat",correct:true},{text:"Fals",correct:false}]:[{text:"",correct:true},{text:"",correct:false}]});return;
    }

    if (type === "truefalse") {
      const previousAnswers = selectedQuestion.answers || [];

      const selectedCorrect = previousAnswers.find((answer) => answer.correct);

      const selectedText = selectedCorrect?.text?.trim().toLowerCase();

      const answers = TRUE_FALSE_ANSWERS.map((answer) => ({
        ...answer,
        correct: selectedText === answer.text.toLowerCase(),
      }));

      updateQuestion(selectedIndex, {
        type: "truefalse",
        answers,
      });

      return;
    }

    const existingAnswers = selectedQuestion.answers || [];

    let answers = existingAnswers.map((answer) => ({
      ...answer,
    }));

    if (answers.length < 2) {
      answers = [
        { text: "", correct: false },
        { text: "", correct: false },
      ];
    }

    if (currentType === "truefalse") {
      answers = [
        { text: "", correct: false },
        { text: "", correct: false },
      ];
    }

    if (type === "single") {
      let foundCorrect = false;

      answers = answers.map((answer) => {
        if (answer.correct && !foundCorrect) {
          foundCorrect = true;
          return answer;
        }

        return {
          ...answer,
          correct: false,
        };
      });
    }

    updateQuestion(selectedIndex, {
      type,
      answers,
    });
  };

  const selectCorrect = (index) => {
    if (!selectedQuestion) return;

    if (currentType === "truefalse") {
      updateQuestion(selectedIndex, {
        answers: TRUE_FALSE_ANSWERS.map((answer, i) => ({
          ...answer,
          correct: i === index,
        })),
      });

      return;
    }

    setCorrectAnswer(selectedIndex, index);
  };

  const reorderAnswers = (from, to) => {
    if (!selectedQuestion || currentType === "truefalse" || from === to || from < 0 || to < 0) {
      return;
    }

    const answers = [...(selectedQuestion.answers || [])];

    if (from >= answers.length || to >= answers.length) {
      return;
    }

    answers.splice(to, 0, answers.splice(from, 1)[0]);

    updateQuestion(selectedIndex, { answers });
  };

  const addAnswer = () => {
    if (!selectedQuestion || currentType === "truefalse") {
      return;
    }

    const answers = [...(selectedQuestion.answers || []), { text: "", correct: false }];

    if (answers.length > 12) return;

    updateQuestion(selectedIndex, { answers });
  };

  const removeAnswer = (index) => {
    if (!selectedQuestion || currentType === "truefalse") {
      return;
    }

    const answers = selectedQuestion.answers || [];

    if (answers.length <= 2) return;

    updateQuestion(selectedIndex, {
      answers: answers.filter((_, i) => i !== index),
    });
  };

  const updateAnswerText = (index, text) => {
    if (!selectedQuestion || currentType === "truefalse") {
      return;
    }

    updateQuestion(selectedIndex, {
      answers: (selectedQuestion.answers || []).map((answer, i) =>
        i === index ? { ...answer, text } : answer,
      ),
    });
  };

  const displayedAnswers =
    currentType === "truefalse"
      ? TRUE_FALSE_ANSWERS.map((answer, index) => ({
          ...answer,
          correct: selectedQuestion?.answers?.[index]?.correct === true,
        }))
      : selectedQuestion?.answers || [];

  const isQuestionValid = (question) => {
    const type = getType(question, questionType);

    if (type === "truefalse") {
      const answers = question.answers || [];

      return (
        Boolean(question.text?.trim()) &&
        Number(question.points) > 0 &&
        answers.length === 2 &&
        answers[0]?.text === "Adevărat" &&
        answers[1]?.text === "Fals" &&
        answers.filter((answer) => answer.correct).length === 1
      );
    }

    return questionValid(question);
  };

  const visibleCount = questions.filter(q => String(q.text || "").toLowerCase().includes(search.trim().toLowerCase()) && (statusFilter === "all" || isQuestionValid(q) === (statusFilter === "valid"))).length;
  const distribution = [["single", "Un singur răspuns"], ["multiple", "Răspuns multiplu"], ["truefalse", "Adevărat sau fals"], ["ordering", "Ordonare"], ...Object.entries(typeLabels).map(([k,v]) => [k.toLowerCase(),v])].filter(([key], i, all) => counts[key] > 0 && all.findIndex(([k]) => k === key) === i);
  return (
    <section className="pte-questions-workspace">
      <div className="pte-questions-toolbar">
        <div className="pte-questions-title">
          <span className="pte-section-icon pte-section-icon-blue">
            <ListChecks size={24} />
          </span>

          <div>
            <h2>Întrebările testului</h2>
            <p>Creează și verifică întrebările care vor fi incluse în test.</p>
          </div>
        </div>

        <div className="pte-questions-actions">
          <button
            type="button"
            className="pte-btn pte-btn-light"
            disabled={!onImportQuestions}
            onClick={() =>
              onImportQuestions?.(questions, (imported) => {
                if (!Array.isArray(imported)) return;

                set(
                  "questions",
                  imported.map((question) => ({
                    ...question,
                    id: question.id || newId(),
                  })),
                );

                setSelectedQuestionId(null);
              })
            }
          >
            <Upload size={17} />
            Importă întrebări
          </button>

          <button
            type="button"
            className="pte-btn pte-btn-light"
            disabled={!onExportQuestions || !total}
            onClick={() => onExportQuestions?.(questions)}
          >
            <Download size={17} />
            Export (Excel)
          </button>

          <button
            type="button"
            className="pte-btn pte-btn-light"
            disabled={!onPreview || !total}
            onClick={() => onPreview?.(form)}
          >
            <Play size={17} />
            Previzualizare test
          </button>

          <button type="button" className="pte-btn pte-btn-primary" onClick={addQuestion}>
            <Plus size={18} />
            Adaugă întrebare
          </button>
        </div>
      </div>

      <div className="pte-question-overview">
        <div>
          <span>Total întrebări</span>
          <strong>{total}</strong>
        </div>
        <div>
          <span>Complete</span>
          <strong>{questions.filter(isQuestionValid).length}</strong>
        </div>
        <div>
          <span>Punctaj total</span>
          <strong>
            {Math.round(questions.reduce((n, q) => n + (Number(q.points) || 0), 0) * 100) / 100}
          </strong>
        </div>
      </div>
      {total === 0 ? <div className="pte-q-empty-state">
        <span className="pte-q-empty-icon"><FileQuestion size={32} /></span>
        <h3>Începe să construiești testul</h3>
        <p>Folosește „Adaugă întrebare” pentru a crea una nouă, „Importă întrebări” pentru un fișier sau biblioteca de mai sus pentru întrebări existente.</p>
        
      </div> : <div className="pte-questions-columns">
        <div className="pte-questions-left">
          <div className="pte-q-list-heading"><h3>Lista întrebărilor</h3><span>{visibleCount} din {total}</span></div>
          <div className="pte-question-filters">
            <label>
              <Search size={17} />
              <input
                aria-label="Caută în întrebările testului"
                placeholder="Caută în test..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Starea întrebării"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Toate</option>
              <option value="valid">Complete</option>
              <option value="invalid">Incomplete</option>
            </select>
          </div>
          <div className="pte-question-list" aria-label="Lista întrebărilor">
            {visibleCount === 0 && <div className="pte-q-filter-empty"><p>Nu există întrebări care corespund filtrelor.</p><button type="button" className="pte-btn pte-btn-light" onClick={()=>{setSearch("");setStatusFilter("all");}}>Resetează filtrele</button></div>}

            {questions.map((question, index) => {
              if (
                !String(question.text || "")
                  .toLowerCase()
                  .includes(search.trim().toLowerCase()) ||
                (statusFilter !== "all" && isQuestionValid(question) !== (statusFilter === "valid"))
              )
                return null;
              const type = getType(question, questionType);
              const menuKey = question.id ?? index;

              return (
                <div
                  key={menuKey}
                  className={`pte-question-list-item ${
                    selectedIndex === index ? "is-selected" : ""
                  }`}
                  draggable
                  onDragStart={() => setDraggedQuestion(index)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();

                    if (draggedQuestion !== null) {
                      reorderQuestion(draggedQuestion, index);
                    }

                    setDraggedQuestion(null);
                  }}
                  onDragEnd={() => setDraggedQuestion(null)}
                >
                  <GripVertical
                    size={17}
                    className="pte-drag-icon"
                    aria-label="Trage pentru reordonare"
                  />

                  <button
                    type="button"
                    className="pte-question-select"
                    onClick={() => setSelectedQuestionId(question.id)}
                  >
                    <span className="pte-question-number">{index + 1}</span>

                    <span className="pte-question-list-text">
                      {question.text?.trim() || "Întrebare fără text"}
                      {question.bankSource && <small className="pte-bank-origin">Din bancă</small>}
                    </span>

                    <span className="pte-question-type-badge">{typeLabel(type)}</span>

                    <span className="pte-question-points">{question.points ?? 1} pct</span>

                    {isQuestionValid(question) ? (
                      <CheckCircle2 className="pte-valid-icon" size={19} />
                    ) : (
                      <AlertCircle className="pte-invalid-icon" size={19} />
                    )}
                  </button>

                  <div className="pte-question-menu-wrap">
                    <button
                      type="button"
                      className="pte-icon-button pte-question-menu-trigger"
                      aria-label={`Acțiuni pentru întrebarea ${index + 1}`}
                      aria-expanded={menuId === menuKey}
                      onClick={() => setMenuId(menuId === menuKey ? null : menuKey)}
                    >
                      <MoreHorizontal size={19} />
                    </button>

                    {menuId === menuKey && (
                      <div className="pte-question-menu">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedQuestionId(question.id);
                            setMenuId(null);
                          }}
                        >
                          <Pencil size={15} />
                          Editează
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            duplicateQuestion(index);
                            setMenuId(null);
                          }}
                        >
                          <Copy size={15} />
                          Duplică
                        </button>

                        <button
                          type="button"
                          disabled={savingBank || !isQuestionValid(question)}
                          onClick={() => {
                            setMenuId(null);
                            void saveToBank(question);
                          }}
                        >
                          <Database size={15} /> Salvează în bancă
                        </button>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => {
                            reorderQuestion(index, index - 1);
                            setMenuId(null);
                          }}
                        >
                          <ArrowUp size={15} /> Mută în sus
                        </button>
                        <button
                          type="button"
                          disabled={index === total - 1}
                          onClick={() => {
                            reorderQuestion(index, index + 1);
                            setMenuId(null);
                          }}
                        >
                          <ArrowDown size={15} /> Mută în jos
                        </button>
                        <button
                          type="button"
                          className="is-danger"
                          onClick={() => {
                            removeQuestion(index);
                            setMenuId(null);
                          }}
                        >
                          <Trash2 size={15} />
                          Șterge
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <details className="pte-question-stats pte-q-distribution">
            <summary><BarChart3 size={19}/> Distribuția întrebărilor <span>{distribution.length} tipuri</span></summary>
            <div className="pte-q-bars">{distribution.map(([key,label]) => <div key={key} className="pte-q-bar-row"><div><span>{label}</span><strong>{counts[key]} ({Math.round(counts[key]/total*100)}%)</strong></div><progress max={total} value={counts[key]} aria-label={label}/></div>)}</div>
          </details>
        </div>

        <div className="pte-question-editor">
          {!selectedQuestion ? (
            <div className="pte-q-editor-empty"><Pencil size={28}/><h3>Selectează o întrebare</h3><p>Alege o întrebare din listă pentru a o edita.</p></div>
          ) : (
            <>
              <div className="pte-question-editor-head">
                <h3>
                  <Pencil size={23} />
                  Editează întrebarea
                </h3>

                <div>
                  <span>
                    Întrebarea {selectedIndex + 1} din {total}
                  </span>

                  <button
                    type="button"
                    className="pte-icon-button"
                    disabled={selectedIndex === 0}
                    onClick={() => setSelectedQuestionId(questions[selectedIndex - 1].id)}
                    aria-label="Întrebarea anterioară"
                  >
                    <ChevronLeft size={18} />
                  </button>

                  <button
                    type="button"
                    className="pte-icon-button"
                    disabled={selectedIndex === total - 1}
                    onClick={() => setSelectedQuestionId(questions[selectedIndex + 1].id)}
                    aria-label="Întrebarea următoare"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>

              <div className="pte-q-editor-step"><span>1</span><div><h4>Enunțul întrebării</h4><p>Scrie cerința. Dacă este necesar, atașează imagini pentru identificare sau comparație.</p></div></div>
              <Field label="Textul întrebării" required>
                <textarea
                  rows={2}
                  value={selectedQuestion.text || ""}
                  onChange={(event) =>
                    updateQuestion(selectedIndex, {
                      text: event.target.value,
                    })
                  }
                  placeholder="Ex.: Care dintre imaginile de mai jos prezintă un filigran?"
                />
              </Field>

              <MediaPicker key={selectedQuestion.id} ids={selectedQuestion.mediaIds || []} max={currentType==="hotspot"?1:6} label={currentType==="hotspot"?"Imagine pentru Hotspot":"Adaugă imagini la enunț (opțional)"} forceOpen={currentType==="hotspot"} onChange={mediaIds=>updateQuestion(selectedIndex,q=>({mediaIds,...(currentType==="hotspot"&&q.mediaIds?.[0]!==mediaIds[0]?{interactiveConfig:{...(q.interactiveConfig||defaultConfig("HOTSPOT")),zones:[]}}:{})}))}/>
              <div className="pte-q-editor-step"><span>2</span><div><h4>Tipul răspunsului și punctajul</h4><p>Alege cum răspunde participantul și câte puncte valorează întrebarea.</p></div></div>
              <div className="pte-fields two pte-q-scoring">
                <Field label="Tipul răspunsului">
                  <select value={currentType} onChange={(event) => {
                    if(!isInteractive(currentType) && event.target.value === "truefalse" && displayedAnswers.some(a=>a.mediaId || a.text?.trim()) && !window.confirm("Variantele actuale vor fi înlocuite cu Adevărat și Fals. Continui?")) return;
                    changeType(event.target.value);
                  }}>
                    <optgroup label="Întrebări obiective">
                      <option value="single">Un singur răspuns corect</option>
                      <option value="multiple">Mai multe răspunsuri corecte</option>
                      <option value="truefalse">Adevărat sau fals</option>
                    </optgroup>
                    <optgroup label="Întrebări practice și vizuale">
                      <option value="hotspot">Hotspot — selectare zonă</option>
                      <option value="matching">Asociere elemente</option>
                      <option value="case_study">Studiu de caz</option>
                    </optgroup>
                    <optgroup label="Răspunsuri scrise">
                      <option value="short_text">Răspuns scurt</option>
                      <option value="free_text">Răspuns liber</option>
                    </optgroup>
                    {['ordering', 'drag_drop', 'scenario'].includes(currentType) && (
                      <optgroup label="Tip anterior — compatibilitate">
                        <option value={currentType}>{currentType === 'ordering' ? 'Ordonare elemente' : typeLabels[currentType.toUpperCase()]}</option>
                      </optgroup>
                    )}
                  </select>
                </Field>

                <Field label="Punctaj" required>
                  <input
                    type="number"
                    min="0.1"
                    max="1000"
                    step="0.5"
                    value={selectedQuestion.points ?? 1}
                    onChange={(event) =>
                      updateQuestion(selectedIndex, {
                        points: event.target.value,
                      })
                    }
                  />
                </Field>
              </div>

              <div className="pte-q-editor-step"><span>3</span><div><h4>Configurarea răspunsurilor</h4><p>{isInteractive(currentType)?"Completează configurația specifică tipului ales.":currentType === "ordering" ? "Aranjează elementele în ordinea corectă." : currentType === "multiple" ? "Bifează toate variantele corecte. Poți folosi text, imagini sau ambele." : "Selectează varianta corectă folosind cercul din stânga."}</p></div></div>
              {isInteractive(currentType)?<InteractiveEditor key={`${selectedQuestion.id}-${currentType}`} question={selectedQuestion} onChange={patch=>updateQuestion(selectedIndex,patch)}/>:<div className="pte-answer-editor">
                <h4>
                  {currentType === "truefalse"
                    ? "Selectează răspunsul corect"
                    : currentType === "ordering" ? "Elemente în ordinea corectă (sus–jos)" : "Variante de răspuns"}{" "}
                  <b>*</b>
                </h4>

                {currentType !== "truefalse" && <p className="pte-q-answer-help">Poți adăuga text, o imagine sau ambele la fiecare variantă.</p>}
                {displayedAnswers.map((answer, index) => (
                  <div
                    key={index}
                    className={`pte-answer-option ${answer.correct ? "is-correct" : ""}`}
                  >
                    <span
                      className="pte-answer-grip"
                      draggable={currentType !== "truefalse"}
                      onDragStart={(event) => {
                        if (currentType === "truefalse") {
                          event.preventDefault();
                          return;
                        }

                        event.stopPropagation();
                        setDraggedAnswer(index);
                      }}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();

                        if (draggedAnswer !== null) {
                          reorderAnswers(draggedAnswer, index);
                        }

                        setDraggedAnswer(null);
                      }}
                      onDragEnd={() => setDraggedAnswer(null)}
                      title={
                        currentType === "truefalse" ? "Ordine fixă" : "Trage pentru reordonare"
                      }
                    >
                      <GripVertical size={16} className="pte-drag-icon" />
                    </span>

                    {currentType === "ordering" ? <span>{index+1}.</span> : <input
                      type={currentType === "multiple" ? "checkbox" : "radio"}
                      name={`correct-${selectedQuestion.id ?? selectedIndex}`}
                      checked={!!answer.correct}
                      onChange={() => selectCorrect(index)}
                      aria-label={`Răspuns corect: ${answer.text || `varianta ${index + 1}`}`}
                    />}

                    <div className="bt-answer-content">
                    <label className="bt-answer-caption">Varianta {index + 1}</label>
                    <input
                      aria-label={`Textul variantei ${index + 1}`}
                      className="pte-answer-text"
                      value={answer.text || ""}
                      readOnly={currentType === "truefalse"}
                      onChange={(event) => updateAnswerText(index, event.target.value)}
                      placeholder={`Varianta ${index + 1}`}
                    />

                    {currentType !== "truefalse" && <MediaPicker key={`${selectedQuestion.id}-${index}`} ids={answer.mediaId?[answer.mediaId]:[]} label="Adaugă imagine la răspuns (opțional)" onChange={ids=>updateQuestion(selectedIndex,q=>({answers:q.answers.map((a,i)=>i===index?{...a,mediaId:ids[0]||null,text:a.text || (ids.length?`Varianta ${index+1}`:"")}:a)}))}/>}
                    </div>
                    {currentType === "ordering" ? <div><button type="button" disabled={index===0} onClick={()=>reorderAnswers(index,index-1)} aria-label="Mută în sus">↑</button><button type="button" disabled={index===displayedAnswers.length-1} onClick={()=>reorderAnswers(index,index+1)} aria-label="Mută în jos">↓</button></div> : answer.correct && <span className="pte-correct-label">Răspuns corect</span>}

                    {currentType !== "truefalse" && (
                      <button
                        type="button"
                        className="pte-icon-button pte-danger-icon"
                        disabled={displayedAnswers.length <= 2}
                        aria-label={`Șterge varianta ${index + 1}`}
                        onClick={() => removeAnswer(index)}
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </div>
                ))}

                {currentType !== "truefalse" && (
                  <button
                    type="button"
                    className="pte-add-answer"
                    disabled={displayedAnswers.length >= 12}
                    onClick={addAnswer}
                  >
                    <Plus size={18} />
                    Adaugă variantă de răspuns
                  </button>
                )}
              </div>}

              <div className="pte-q-editor-step"><span>4</span><div><h4>Explicație și referință</h4><p>Opțional, justifică răspunsul și indică sursa sau temeiul juridic.</p></div></div>
              <div className="pte-explanation">
                <button
                  type="button"
                  className="pte-explanation-toggle"
                  onClick={() => setShowExplanation((value) => !value)}
                >
                  <HelpCircle size={18} />
                  Explicație (opțional)
                  <ChevronRight size={18} className={showExplanation ? "is-open" : ""} />
                </button>

                {showExplanation && (
                  <textarea
                    rows={2}
                    value={selectedQuestion.explanation || ""}
                    onChange={(event) =>
                      updateQuestion(selectedIndex, {
                        explanation: event.target.value,
                      })
                    }
                    placeholder="Explică răspunsul corect..."
                  />
                )}
              </div>

              <Field label="Referință juridică (opțional)">
                <input
                  maxLength={1000}
                  value={selectedQuestion.legalReference || ""}
                  placeholder="Act normativ, articol, alineat"
                  onChange={(e) =>
                    updateQuestion(selectedIndex, { legalReference: e.target.value })
                  }
                />
              </Field>
              <div className="pte-question-editor-footer">
                <button
                  type="button"
                  className="pte-btn pte-btn-light"
                  disabled={savingBank || !isQuestionValid(selectedQuestion)}
                  onClick={() => saveToBank(selectedQuestion)}
                >
                  <Save size={17} /> {savingBank ? "Se salvează..." : "Salvează în bancă"}
                </button>
                <button
                  type="button"
                  className="pte-btn pte-btn-light"
                  onClick={() => duplicateQuestion(selectedIndex)}
                >
                  <Copy size={17} />
                  Duplică întrebarea
                </button>

                <button
                  type="button"
                  className="pte-btn pte-btn-danger"
                  onClick={() => removeQuestion(selectedIndex)}
                >
                  <Trash2 size={17} />
                  Șterge întrebarea
                </button>
              </div>
            </>
          )}
        </div>
      </div>}
    </section>
  );
}
