import React,{useEffect,useState,useRef} from 'react';
import {ArrowLeft,RefreshCw,CheckCircle2} from 'lucide-react';
import api from '../../services/api';
import ProfessionalAttemptResult from './ProfessionalAttemptResult';
import './InteractiveQuestion.css';
import './ManagerAttemptReview.css';
const errorText=e=>e?.response?.data?.message||e?.message||'Operațiunea a eșuat.';
export default function ManagerAttemptDialog({attemptId,onClose,onGraded,origin}){
 const [data,setData]=useState(null),[grades,setGrades]=useState({}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const closeRef=useRef(null),lock=useRef(false);
 useEffect(()=>{const previous=document.activeElement;closeRef.current?.focus();return()=>previous?.focus?.();},[]);
 useEffect(()=>{const abort=new AbortController();let live=true;setData(null);setGrades({});setError('');api.get(`/testare/incercari/${encodeURIComponent(attemptId)}/revizuire-manager`,{signal:abort.signal}).then(r=>{if(live)setData(r.data);}).catch(e=>{if(live)setError(errorText(e));});return()=>{live=false;abort.abort();};},[attemptId,revision]);
 const questions=data?.questions||[],pending=questions.filter(q=>q.question_type==='FREE_TEXT'&&q.answer_data!=null&&!q.manual_evaluated_at&&data.attempt.manual_pending);
 const valid=pending.length>0&&pending.every(q=>{const g=grades[q.id];return g&&g.points!==''&&g.points!=null&&Number.isFinite(Number(g.points))&&Number(g.points)>=0&&Number(g.points)<=Number(q.points)&&g.feedback?.trim();});
 const set=(id,field,value)=>setGrades(old=>({...old,[id]:{points:'',feedback:'',...old[id],[field]:value}}));
 const submit=async()=>{if(!valid||busy||lock.current||!window.confirm('Confirmi punctajele și finalizezi oficial evaluarea? Rezultatul nu va putea fi modificat prin acest formular.'))return;lock.current=true;setBusy(true);setError('');try{await api.post(`/testare/incercari/${encodeURIComponent(attemptId)}/evaluare-manuala`,{grades:pending.map(q=>({question_id:q.id,points:Number(grades[q.id].points),feedback:grades[q.id].feedback}))});setRevision(n=>n+1);try{await onGraded?.();}catch{}}catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}};
 return <section className="bmr-page" aria-label="Rezultat administrativ">
 {error&&<p role="alert" className="bi-error">{error}</p>}
 {!data&&<><button ref={closeRef} type="button" className="bi-button" onClick={onClose}><ArrowLeft size={19}/> Înapoi la {origin==='reports'?'rezultate':'încercări'}</button>{!error?<p role="status">Se încarcă lucrarea…</p>:<button type="button" className="bi-button" onClick={()=>setRevision(n=>n+1)}><RefreshCw size={16}/> Reîncearcă</button>}</>}
 {data&&<ProfessionalAttemptResult review={data} attemptId={attemptId} administrative busy={busy} onBack={onClose} backLabel={origin==='reports'?'Înapoi la rezultate':'Înapoi la încercări'} renderManual={q=><div className="bi-subcard bmr-manual"><strong>Evaluare manuală</strong><label className="bi-field"><span>Punctaj (0–{q.points})</span><input type="number" min="0" max={q.points} step="0.01" value={grades[q.id]?.points??''} disabled={busy} onChange={e=>set(q.id,'points',e.target.value)}/></label><label className="bi-field"><span>Justificare obligatorie</span><textarea rows={3} maxLength={4000} value={grades[q.id]?.feedback??''} disabled={busy} onChange={e=>set(q.id,'feedback',e.target.value)}/></label></div>} manualFooter={pending.length>0&&<div className="st-review-bottom"><button type="button" className="st-primary" disabled={!valid||busy} onClick={submit}><CheckCircle2 size={18}/> {busy?'Se salvează…':'Finalizează evaluarea manuală'}</button></div>}/>}
 </section>;
}
