import React,{useEffect,useRef,useState} from 'react';
import {Crosshair,Plus,Trash2,Undo2,ZoomIn,ZoomOut,ImageOff,Link2,Check,ArrowRight,Move,Save} from 'lucide-react';
import api from '../../services/api';
import {MediaPicker,MediaImage} from './TestMedia';
import {defaultConfig,freshPair,freshNode,freshId,normalizeConfig,publicConfig,interactiveLabel,configError} from './interactiveQuestionUtils';
import './InteractiveQuestion.css';
const bound=n=>Math.max(0,Math.min(1,n));
const Btn=({children,...props})=><button type="button" className="bi-button" {...props}>{children}</button>;
const Field=({label,children})=><label className="bi-field"><span>{label}</span>{children}</label>;
const CheckBox=({checked,onChange,children})=><label className="bi-check"><input type="checkbox" checked={!!checked} onChange={e=>onChange(e.target.checked)}/>{children}</label>;
const canonicalType=q=>String(q.question_type||q.type).toUpperCase();
function Canvas({id,attemptId,points=[],zones=[],draft=[],onPoint,disabled=false}){
 const [url,setUrl]=useState(''),[error,setError]=useState(false),[zoom,setZoom]=useState(1),[loaded,setLoaded]=useState(false),[pos,setPos]=useState({x:.5,y:.5});
 const image=useRef(null);
 useEffect(()=>{let live=true,objectUrl;const abort=new AbortController();setUrl('');setLoaded(false);setError(false);setZoom(1);if(id)api.get(`/testare/media/${encodeURIComponent(id)}`,{params:attemptId?{attemptId}:undefined,responseType:'blob',signal:abort.signal}).then(r=>{if(live){objectUrl=URL.createObjectURL(r.data);setUrl(objectUrl);}}).catch(()=>{if(live)setError(true);});return()=>{live=false;abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};},[id,attemptId]);
 const choose=e=>{if(disabled||!onPoint||!loaded||!image.current)return;const r=image.current.getBoundingClientRect();if(!r.width||!r.height)return;onPoint({x:bound((e.clientX-r.left)/r.width),y:bound((e.clientY-r.top)/r.height)});};
 if(!id)return <div className="bi-empty"><ImageOff size={24}/> Alege o imagine pentru Hotspot.</div>;
 if(error)return <p role="alert" className="bi-error">Imaginea nu a putut fi deschisă.</p>;
 if(!url)return <p role="status">Se încarcă imaginea…</p>;
 return <div className="bi-canvas">
  <div className="bi-toolbar"><Btn aria-label="Micșorează imaginea" disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.5))}><ZoomOut size={16}/></Btn><Btn onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</Btn><Btn aria-label="Mărește imaginea" disabled={zoom>=4} onClick={()=>setZoom(z=>Math.min(4,z+.5))}><ZoomIn size={16}/></Btn></div>
  <div className="bi-image-scroll"><div className={`bi-image-area ${onPoint&&!disabled?'bi-clickable':''}`} style={{width:`${zoom*100}%`}} onClick={choose}>
   <img ref={image} src={url} alt="Imagine de examinat" draggable={false} onLoad={()=>setLoaded(true)} onError={()=>setError(true)}/>
   {loaded&&<svg className="bi-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
    {zones.map((z,i)=>z.shape==='rect'?<rect key={i} x={z.x1*1000} y={z.y1*1000} width={(z.x2-z.x1)*1000} height={(z.y2-z.y1)*1000}/>:z.shape==='circle'?<ellipse key={i} cx={z.cx*1000} cy={z.cy*1000} rx={z.rx*1000} ry={z.ry*1000}/>:<polygon key={i} points={z.vertices.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')}/>)}
    {draft.length>1&&<polyline className="bi-draft-line" points={draft.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')}/>}
   </svg>}
   {loaded&&[...points,...draft].map((p,i)=><span key={i} className={`bi-marker ${i>=points.length?'bi-marker-draft':''}`} style={{left:`${p.x*100}%`,top:`${p.y*100}%`}}>{i+1}</span>)}
  </div></div>
  {onPoint&&!disabled&&loaded&&<details className="bi-coordinate"><summary>Selecție prin coordonate (alternativă la apăsarea imaginii)</summary><Field label={`Orizontal: ${Math.round(pos.x*100)}%`}><input type="range" min="0" max="100" value={Math.round(pos.x*100)} onChange={e=>setPos(p=>({...p,x:Number(e.target.value)/100}))}/></Field><Field label={`Vertical: ${Math.round(pos.y*100)}%`}><input type="range" min="0" max="100" value={Math.round(pos.y*100)} onChange={e=>setPos(p=>({...p,y:Number(e.target.value)/100}))}/></Field><Btn onClick={()=>onPoint(pos)}><Crosshair size={16}/> Marchează punctul</Btn></details>}
 </div>;
}
function HotspotEditor({config,onChange,id}){
 const [shape,setShape]=useState('rect'),[draft,setDraft]=useState([]),[message,setMessage]=useState('');
 const zones=config.zones||[];
 useEffect(()=>{setDraft([]);setMessage('');},[id,shape]);
 const add=z=>{if(zones.length>=10)return;onChange({...config,zones:[...zones,z]});setDraft([]);setMessage('');};
 const click=p=>{if(zones.length>=10)return;if(shape==='polygon'){if(draft.length<24)setDraft(v=>[...v,p]);return;}if(!draft.length){setDraft([p]);return;}const a=draft[0],x1=Math.min(a.x,p.x),y1=Math.min(a.y,p.y),x2=Math.max(a.x,p.x),y2=Math.max(a.y,p.y);if(x2-x1<.01||y2-y1<.01){setMessage('Zona este prea mică. Alege un al doilea punct mai îndepărtat.');return;}add(shape==='rect'?{shape,x1,y1,x2,y2}:{shape,cx:(x1+x2)/2,cy:(y1+y2)/2,rx:(x2-x1)/2,ry:(y2-y1)/2});};
 const completePolygon=()=>{try{normalizeConfig('HOTSPOT',{...config,zones:[...zones,{shape:'polygon',vertices:draft}]},[id]);add({shape:'polygon',vertices:draft});}catch(e){setMessage(e.message);}};
 return <div className="bi-stack"><div className="bi-toolbar" role="group" aria-label="Forma zonei">{[['rect','Dreptunghi'],['circle','Cerc / elipsă'],['polygon','Poligon']].map(([k,t])=><Btn key={k} aria-pressed={shape===k} onClick={()=>setShape(k)}>{t}</Btn>)}</div><p className="bi-help">{shape==='polygon'?'Apasă pe contur pentru a adăuga vârfuri (minimum 3), apoi finalizează poligonul.':'Apasă pe două colțuri opuse ale zonei pe care dorești să o marchezi.'}</p>
 <Canvas id={id} zones={zones} draft={draft} onPoint={click} disabled={zones.length>=10}/>
 <div className="bi-toolbar">{shape==='polygon'&&<Btn disabled={draft.length<3} onClick={completePolygon}><Check size={16}/> Finalizează poligonul</Btn>}<Btn disabled={!draft.length} onClick={()=>setDraft(v=>v.slice(0,-1))}><Undo2 size={16}/> Înapoi un punct</Btn><Btn disabled={!draft.length} onClick={()=>setDraft([])}>Anulează desenul</Btn></div>{message&&<p role="alert" className="bi-error">{message}</p>}
 <div className="bi-zone-list">{zones.map((z,i)=><div key={i} className="bi-item"><span>Zona {i+1} · {z.shape==='rect'?'Dreptunghi':z.shape==='circle'?'Cerc / elipsă':'Poligon'}</span><Btn aria-label={`Șterge zona ${i+1}`} onClick={()=>onChange({...config,zones:zones.filter((_,j)=>i!==j)})}><Trash2 size={15}/></Btn></div>)}</div>
 <Field label={`Toleranță: ${Math.round((config.tolerance||0)*1000)/10}% din dimensiunea imaginii`}><input type="range" min="0" max="0.03" step="0.005" value={config.tolerance||0} onChange={e=>onChange({...config,tolerance:Number(e.target.value)})}/></Field><small>{zones.length}/10 zone · Punctajul se calculează pe server.</small></div>;
}
function PairEditor({config,onChange}){
 const pairs=config.pairs||[];
 const update=(i,patch)=>onChange({...config,pairs:pairs.map((p,j)=>i===j?{...p,...patch}:p)});
 return <div className="bi-stack"><p className="bi-help">Construiește perechile corecte. Participantul va primi coloanele în ordini independente.</p>{pairs.map((p,i)=><div className="bi-subcard" key={p.leftId}><div className="bi-item"><strong>Perechea {i+1}</strong><Btn disabled={pairs.length<=2} onClick={()=>onChange({...config,pairs:pairs.filter((_,j)=>i!==j)})} aria-label={`Șterge perechea ${i+1}`}><Trash2 size={16}/></Btn></div><div className="bi-columns"><div><Field label="Element"><input maxLength={500} value={p.left||''} onChange={e=>update(i,{left:e.target.value})}/></Field><MediaPicker ids={p.leftMedia?[p.leftMedia]:[]} label="Imagine opțională" onChange={ids=>update(i,{leftMedia:ids[0]||null})}/></div><div><Field label="Corespondență / zonă"><input maxLength={500} value={p.right||''} onChange={e=>update(i,{right:e.target.value})}/></Field><MediaPicker ids={p.rightMedia?[p.rightMedia]:[]} label="Imagine opțională" onChange={ids=>update(i,{rightMedia:ids[0]||null})}/></div></div></div>)}<Btn disabled={pairs.length>=10} onClick={()=>onChange({...config,pairs:[...pairs,freshPair()]})}><Plus size={16}/> Adaugă pereche</Btn></div>;
}
function ScenarioEditor({type,config,onChange}){
 const nodes=config.nodes||[];
 const update=(id,patch)=>onChange({...config,nodes:nodes.map(n=>n.id===id?{...n,...patch}:n)});
 const changeChoice=(node,id,patch)=>update(node.id,{choices:node.choices.map(o=>o.id===id?{...o,...patch}:o)});
 const addNode=()=>{const n=freshNode();onChange({...config,nodes:[...nodes.map((old,i)=>type==='SCENARIO'&&i===nodes.length-1?{...old,choices:old.choices.map(o=>o.next===null?{...o,next:n.id}:o)}:old),n]});};
 const removeNode=id=>onChange({...config,nodes:nodes.filter(n=>n.id!==id).map(n=>({...n,choices:n.choices.map(o=>o.next===id?{...o,next:null}:o)}))});
 return <div className="bi-stack"><Field label="Contextul comun / situația profesională"><textarea rows={5} maxLength={8000} value={config.context||''} onChange={e=>onChange({...config,context:e.target.value})}/></Field><p className="bi-help">{type==='SCENARIO'?'Prima etapă este punctul de intrare. Fiecare răspuns poate duce la o altă etapă. Toate traseele trebuie să aibă aceeași lungime, fără cicluri și etape inaccesibile.':'Toate etapele sunt parcurse succesiv, pe baza aceluiași context. Fiecare întrebare are un răspuns corect.'}</p>{nodes.map((node,i)=><div className="bi-subcard" key={node.id}><div className="bi-item"><strong>Etapa {i+1}{i===0?' · Start':''}</strong><Btn disabled={nodes.length<=2||i===0} onClick={()=>removeNode(node.id)} aria-label={`Șterge etapa ${i+1}`}><Trash2 size={16}/></Btn></div><Field label="Întrebare / decizie"><textarea rows={2} maxLength={2000} value={node.prompt} onChange={e=>update(node.id,{prompt:e.target.value})}/></Field>{node.choices.map((o,j)=><div key={o.id} className="bi-subcard bi-choice-editor"><div className="bi-item"><label className="bi-check"><input type="radio" name={`bi-correct-${node.id}`} checked={node.correctId===o.id} onChange={()=>update(node.id,{correctId:o.id})}/> Corectă</label><Btn disabled={node.choices.length<=2} aria-label={`Șterge varianta ${j+1}`} onClick={()=>{const choices=node.choices.filter(c=>c.id!==o.id);update(node.id,{choices,correctId:node.correctId===o.id?choices[0].id:node.correctId});}}><Trash2 size={15}/></Btn></div><Field label={`Varianta ${j+1}`}><input maxLength={1000} value={o.text} onChange={e=>changeChoice(node,o.id,{text:e.target.value})}/></Field>{type==='SCENARIO'&&<Field label="Continuă la"><select value={o.next||''} onChange={e=>changeChoice(node,o.id,{next:e.target.value||null})}><option value="">Finalul scenariului</option>{nodes.filter(n=>n.id!==node.id&&n.id!==nodes[0].id).map(n=><option key={n.id} value={n.id}>Etapa {nodes.indexOf(n)+1}</option>)}</select></Field>}</div>)}<Btn disabled={node.choices.length>=8} onClick={()=>update(node.id,{choices:[...node.choices,{id:freshId(),text:'',next:node.choices[0]?.next??null}]})}><Plus size={16}/> Adaugă variantă</Btn></div>)}<Btn disabled={nodes.length>=12} onClick={addNode}><Plus size={16}/> Adaugă etapă</Btn></div>;
}
export function InteractiveEditor({question,onChange}){
 const type=canonicalType(question),config=question.interactiveConfig||defaultConfig(type);
 const set=c=>onChange({interactiveConfig:c});
 const error=configError({...question,interactiveConfig:config});
 return <section className="bi-panel"><header className="bi-panel-head"><Crosshair size={21}/><div><strong>{interactiveLabel(type)}</strong><small>Configurarea răspunsului și evaluării</small></div></header>
 {type==='HOTSPOT'&&<HotspotEditor id={(question.mediaIds||[])[0]} config={config} onChange={set}/>}
 {['MATCHING','DRAG_DROP'].includes(type)&&<PairEditor config={config} onChange={set}/>}
 {type==='SHORT_TEXT'&&<div className="bi-stack"><p className="bi-help">Introdu toate formulările acceptate. Evaluarea compară textul după regulile selectate, fără inteligență artificială.</p>{(config.accepted||[]).map((v,i)=><div className="bi-item" key={i}><input aria-label={`Răspuns acceptat ${i+1}`} maxLength={500} value={v} onChange={e=>set({...config,accepted:config.accepted.map((x,j)=>i===j?e.target.value:x)})}/><Btn disabled={config.accepted.length<=1} onClick={()=>set({...config,accepted:config.accepted.filter((_,j)=>i!==j)})} aria-label="Elimină răspunsul"><Trash2 size={16}/></Btn></div>)}<Btn disabled={config.accepted.length>=20} onClick={()=>set({...config,accepted:[...config.accepted,'']})}><Plus size={16}/> Adaugă formulare acceptată</Btn><CheckBox checked={config.caseSensitive} onChange={v=>set({...config,caseSensitive:v})}>Diferențiază majusculele și minusculele</CheckBox><CheckBox checked={config.normalizeSpaces!==false} onChange={v=>set({...config,normalizeSpaces:v})}>Normalizează spațiile</CheckBox></div>}
 {type==='FREE_TEXT'&&<div className="bi-stack"><Field label="Barem / criterii private de evaluare"><textarea rows={5} maxLength={4000} value={config.rubric||''} onChange={e=>set({...config,rubric:e.target.value})}/></Field><p className="bi-help">Lucrarea va rămâne în așteptarea evaluării manuale până când evaluatorul autorizat acordă punctajul și justificarea.</p></div>}
 {['CASE_STUDY','SCENARIO'].includes(type)&&<ScenarioEditor config={config} type={type} onChange={set}/>}
 {['HOTSPOT','MATCHING','DRAG_DROP','CASE_STUDY','SCENARIO'].includes(type)&&<CheckBox checked={config.partial} onChange={v=>set({...config,partial:v})}>Acordă punctaj parțial pentru elementele corecte</CheckBox>}
 <p role="status" className={error?'bi-error':'bi-valid'}>{error||'Configurație completă.'}</p></section>;
}
const ItemContent=({item,attemptId})=><div className="bi-item-content">{item?.text&&<span>{item.text}</span>}{item?.mediaId&&<MediaImage id={item.mediaId} attemptId={attemptId} zoomable={false}/>}</div>;
function PairAnswer({config,value,onChange,disabled,attemptId,dragDrop}){
 const [picked,setPicked]=useState(null),drag=useRef(null);
 const assigned=Array.isArray(value)?value:[];
 const assign=(l,r)=>{if(disabled||!onChange)return;const updated=assigned.filter(p=>p.leftId!==l&&(!r||p.rightId!==r));if(r)updated.push({leftId:l,rightId:r});onChange(updated.length?updated:null);setPicked(null);};
 const left=config.left||[],right=config.right||[];
 return <div className="bi-stack">{dragDrop?<><p className="bi-help">Trage elementele pe zone sau selectează un element și apasă zona. Poți folosi și listele de mai jos.</p><div className="bi-columns"><div className="bi-stack"><strong>Elemente</strong>{left.map(l=><button key={l.id} type="button" className="bi-target" draggable={!disabled} aria-pressed={picked===l.id} disabled={disabled} onDragStart={e=>{drag.current=l.id;e.dataTransfer.setData('text/plain',l.id);}} onDragEnd={()=>{drag.current=null;}} onClick={()=>setPicked(l.id)}><Move size={16}/><ItemContent item={l} attemptId={attemptId}/></button>)}</div><div className="bi-stack"><strong>Zone</strong>{right.map(r=><div key={r.id} className="bi-drop" onDragOver={e=>{if(!disabled)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(left.some(l=>l.id===drag.current))assign(drag.current,r.id);drag.current=null;}}><button type="button" className="bi-target" disabled={disabled||!picked} onClick={()=>assign(picked,r.id)}><ItemContent item={r} attemptId={attemptId}/></button>{assigned.filter(p=>p.rightId===r.id).map(p=><div className="bi-assigned" key={p.leftId}><ItemContent item={left.find(l=>l.id===p.leftId)} attemptId={attemptId}/></div>)}</div>)}</div></div></>:<p className="bi-help">Asociază fiecare element cu varianta corespunzătoare.</p>}
 <div className="bi-stack">{left.map((l,i)=>{const target=assigned.find(p=>p.leftId===l.id)?.rightId||'';return <div key={l.id} className="bi-match-row"><ItemContent item={l} attemptId={attemptId}/><label className="bi-field"><span>Corespondență {i+1}</span><select disabled={disabled} value={target} onChange={e=>assign(l.id,e.target.value)}><option value="">Neselectat</option>{right.map((r,j)=><option key={r.id} value={r.id}>{`${j+1}. ${r.text||"Imagine"}`}</option>)}</select></label>{target&&<ItemContent item={right.find(r=>r.id===target)} attemptId={attemptId}/>}</div>;})}</div>{right.some(r=>r.mediaId)&&<div className="bi-stack"><strong>Opțiuni vizuale</strong><div className="bi-columns">{right.map((r,j)=><div className="bi-subcard" key={r.id}><small>{`${j+1}. ${r.text||"Imagine"}`}</small><ItemContent item={r} attemptId={attemptId}/></div>)}</div></div>}<small>{assigned.length}/{left.length} asocieri</small></div>;
}
function PathAnswer({config,value,onChange,disabled}){
 const path=Array.isArray(value)?value:[],byId=new Map((config.nodes||[]).map(n=>[n.id,n]));
 let next=config.startId;for(const p of path){next=byId.get(p.nodeId)?.choices.find(o=>o.id===p.choiceId)?.next??null;}
 const reached=[...path.map(p=>p.nodeId),...(next?[next]:[])];
 return <div className="bi-stack"><div className="bi-context"><strong>Context</strong><p>{config.context}</p></div>{reached.map((id,i)=>{const n=byId.get(id);if(!n)return null;return <fieldset key={id} className="bi-subcard"><legend>Etapa {i+1} / {config.steps}</legend><p>{n.prompt}</p>{n.choices.map(o=><label key={o.id} className="bi-choice"><input type="radio" name={`bi-step-${id}`} disabled={disabled} checked={path[i]?.choiceId===o.id} onChange={()=>onChange([...path.slice(0,i),{nodeId:id,choiceId:o.id}])}/>{o.text}</label>)}</fieldset>;})}<small>{path.length}/{config.steps} etape completate. {path.length===config.steps?'Traseu complet.':'Alege o decizie pentru a continua.'}</small></div>;
}
function TextAnswer({type,value,onChange,disabled,onDirtyChange}){
 const [draft,setDraft]=useState(value||'');
 useEffect(()=>{onDirtyChange?.(draft!==(value||''));},[draft,value,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
 const max=type==='SHORT_TEXT'?500:8000;
 return <div className="bi-stack"><Field label="Răspunsul tău"><textarea rows={type==='FREE_TEXT'?7:3} value={draft} disabled={disabled} maxLength={max} onChange={e=>setDraft(e.target.value)} placeholder="Scrie răspunsul aici..."/></Field>{!disabled&&<div className="bi-item"><small>{draft.length}/{max} caractere {draft!==(value||'')?'· Modificări nesalvate':'· Răspuns salvat (dacă este completat)'}</small><Btn disabled={draft===(value||'')} onClick={()=>{const v=draft.trim()?draft:null;if(v===null)setDraft('');onChange(v);}}><Save size={16}/> Salvează răspunsul</Btn></div>}</div>;
}
export function InteractiveAnswer({question,value,onChange,disabled=false,attemptId,preview=false,onDirtyChange}){
 const type=canonicalType(question);let config=question.interactive_config||question.interactiveConfig;
 if(preview){try{config=publicConfig(type,normalizeConfig(type,config,question.mediaIds||[]));}catch(e){return <p className="bi-error">{e.message}</p>;}}
 if(!config)return <p role="alert" className="bi-error">Configurație indisponibilă.</p>;
 const set=onChange||(()=>{});
 if(type==='HOTSPOT'){
  const points=Array.isArray(value)?value:[],max=config.maxSelections||1;
  return <div className="bi-panel"><strong>Selectează {max===1?'zona cerută':`${max} zone`}</strong><Canvas id={(question.media_ids||question.mediaIds||[])[0]} attemptId={attemptId} points={points} disabled={disabled} onPoint={p=>{if(!disabled)set(max===1?[p]:points.length<max?[...points,p]:points);}}/><div className="bi-item"><small>{points.length}/{max} puncte selectate</small><div className="bi-toolbar"><Btn disabled={disabled||!points.length} onClick={()=>set(points.length>1?points.slice(0,-1):null)}><Undo2 size={16}/> Anulează ultimul</Btn><Btn disabled={disabled||!points.length} onClick={()=>set(null)}>Resetează</Btn></div></div></div>;
 }
 if(['MATCHING','DRAG_DROP'].includes(type))return <PairAnswer config={config} value={value} onChange={set} disabled={disabled} attemptId={attemptId} dragDrop={type==='DRAG_DROP'}/>;
 if(['SHORT_TEXT','FREE_TEXT'].includes(type))return <TextAnswer type={type} value={value} onChange={set} disabled={disabled} onDirtyChange={onDirtyChange}/>;
 return <PathAnswer config={config} value={value} onChange={set} disabled={disabled}/>;
}
export function InteractiveReview({question,attemptId,reveal=false}){
 const type=canonicalType(question),c=question.interactive_config||question.interactiveConfig||{},value=question.answer_data??null;
 const publicQuestion={...question,interactive_config:reveal?publicConfig(type,c):c};
 return <div className="bi-stack"><strong>{interactiveLabel(type)}</strong>{value===null?<small>Fără răspuns.</small>:type==='HOTSPOT'?<Canvas id={(question.media_ids||question.mediaIds||[])[0]} points={value} zones={reveal?c.zones||[]:[]} attemptId={attemptId} disabled/>:<InteractiveAnswer question={publicQuestion} value={value} attemptId={attemptId} disabled/>}
 {reveal&&<div className="bi-context"><strong>{type==='FREE_TEXT'?'Barem de evaluare':'Cheia de răspuns'}</strong>{type==='HOTSPOT'?value===null?<Canvas id={(question.media_ids||question.mediaIds||[])[0]} zones={c.zones||[]} attemptId={attemptId} disabled/>:<p>Zonele corecte sunt evidențiate cu verde.</p>:type==='SHORT_TEXT'?<ul>{(c.accepted||[]).map((x,i)=><li key={i}>{x}</li>)}</ul>:type==='FREE_TEXT'?<p>{c.rubric}</p>:['MATCHING','DRAG_DROP'].includes(type)?(c.pairs||[]).map(p=><div className="bi-match-row" key={p.leftId}><ItemContent item={{text:p.left,mediaId:p.leftMedia}} attemptId={attemptId}/><ArrowRight size={16}/><ItemContent item={{text:p.right,mediaId:p.rightMedia}} attemptId={attemptId}/></div>):(c.nodes||[]).map((n,i)=><p key={n.id}>{i+1}. {n.prompt} — {n.choices.find(o=>o.id===n.correctId)?.text}</p>)}{question.manual_feedback&&<p><strong>Justificare:</strong> {question.manual_feedback}</p>}{question.manual_evaluated_at&&<p><strong>Evaluat:</strong> {new Date(question.manual_evaluated_at).toLocaleString('ro-RO')}</p>}</div>}</div>;
}
