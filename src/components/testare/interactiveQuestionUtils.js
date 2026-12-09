const TYPES = ['HOTSPOT','MATCHING','DRAG_DROP','SHORT_TEXT','FREE_TEXT','CASE_STUDY','SCENARIO'];
const advanced = type => TYPES.includes(type);
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (x,max=2000) => typeof x === 'string' && x.trim().length>0 && x.length<=max;
const key = x => typeof x==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(x);
const unit = x => typeof x==='number' && Number.isFinite(x) && x>=0 && x<=1;
const point = p => obj(p)&&unit(p.x)&&unit(p.y);
const media = x => x==null || (typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x));
const unique = a => new Set(a).size===a.length;
const polygonArea = vs => Math.abs(vs.reduce((s,p,i)=>{const n=vs[(i+1)%vs.length];return s+p.x*n.y-n.x*p.y;},0))/2;
const zoneOK=z=>obj(z)&&(z.shape==='rect' ? [z.x1,z.y1,z.x2,z.y2].every(unit)&&z.x2-z.x1>=.005&&z.y2-z.y1>=.005 : z.shape==='circle' ? [z.cx,z.cy,z.rx,z.ry].every(unit)&&z.rx>=.005&&z.ry>=.005&&z.cx-z.rx>=-1e-9&&z.cx+z.rx<=1+1e-9&&z.cy-z.ry>=-1e-9&&z.cy+z.ry<=1+1e-9 : z.shape==='polygon'&&Array.isArray(z.vertices)&&z.vertices.length>=3&&z.vertices.length<=24&&z.vertices.every(point)&&polygonArea(z.vertices)>=.000025);
function normalizeText(s,c){let v=s.normalize('NFC').trim();if(c.normalizeSpaces!==false)v=v.replace(/\s+/gu,' ');if(!c.caseSensitive)v=v.toLocaleLowerCase('ro');return v;}
function normalizeConfig(type,c,mediaIds=[]){
 if(!obj(c)) throw new Error('Configurație interactivă lipsă.');
 const partial=c.partial===true;
 if(type==='HOTSPOT'){
  if(mediaIds.length!==1||!Array.isArray(c.zones)||c.zones.length<1||c.zones.length>10||!c.zones.every(zoneOK)||!unit(c.tolerance??0)||(c.tolerance??0)>.03)throw new Error('Hotspot: selectează exact o imagine, zone valide și toleranță 0–3%.');
  const zones=c.zones.map(z=>z.shape==='rect'?{shape:z.shape,x1:z.x1,y1:z.y1,x2:z.x2,y2:z.y2}:z.shape==='circle'?{shape:z.shape,cx:z.cx,cy:z.cy,rx:z.rx,ry:z.ry}:{shape:z.shape,vertices:z.vertices.map(p=>({x:p.x,y:p.y}))});
  return {zones,tolerance:c.tolerance??0,partial};
 }
 if(type==='MATCHING'||type==='DRAG_DROP'){
  if(!Array.isArray(c.pairs)||c.pairs.length<2||c.pairs.length>10||!c.pairs.every(p=>obj(p)&&key(p.leftId)&&key(p.rightId)&&media(p.leftMedia)&&media(p.rightMedia)&&(text(p.left,500)||p.leftMedia)&&(text(p.right,500)||p.rightMedia)&&typeof(p.left??'')==='string'&&typeof(p.right??'')==='string'&&(p.left??'').length<=500&&(p.right??'').length<=500)||!unique(c.pairs.flatMap(p=>[p.leftId,p.rightId])))throw new Error('Asociere: completează între 2 și 10 perechi distincte.');
  const pairs=c.pairs.map(p=>({leftId:p.leftId,rightId:p.rightId,left:(p.left??'').trim(),right:(p.right??'').trim(),leftMedia:p.leftMedia??null,rightMedia:p.rightMedia??null}));
  if(!unique(pairs.map(p=>JSON.stringify([p.left.toLocaleLowerCase('ro'),p.leftMedia])))||!unique(pairs.map(p=>JSON.stringify([p.right.toLocaleLowerCase('ro'),p.rightMedia]))))throw new Error('Asociere: elementele din fiecare coloană trebuie să fie distincte.');
  return {pairs,partial};
 }
 if(type==='SHORT_TEXT'){
  if(!Array.isArray(c.accepted)||c.accepted.length<1||c.accepted.length>20||!c.accepted.every(x=>text(x,500)))throw new Error('Adaugă între 1 și 20 răspunsuri acceptate (max. 500 caractere).');
  return {accepted:c.accepted.map(x=>x.trim()),caseSensitive:c.caseSensitive===true,normalizeSpaces:c.normalizeSpaces!==false};
 }
 if(type==='FREE_TEXT'){
  if(!text(c.rubric,4000))throw new Error('Completează criteriile de evaluare manuală.');
  return {rubric:c.rubric.trim()};
 }
 if(type==='CASE_STUDY'||type==='SCENARIO'){
  if(!text(c.context,8000)||!Array.isArray(c.nodes)||c.nodes.length<2||c.nodes.length>12||!c.nodes.every(n=>obj(n)&&key(n.id)&&text(n.prompt,2000)&&Array.isArray(n.choices)&&n.choices.length>=2&&n.choices.length<=8&&n.choices.every(o=>obj(o)&&key(o.id)&&text(o.text,1000))&&unique(n.choices.map(o=>o.id))&&unique(n.choices.map(o=>o.text.trim().toLocaleLowerCase('ro')))&&n.choices.some(o=>o.id===n.correctId))||!unique(c.nodes.map(n=>n.id)))throw new Error('Completează contextul și 2–12 etape, fiecare cu 2–8 variante distincte și o variantă corectă.');
  const nodes=c.nodes.map((n,i)=>({id:n.id,prompt:n.prompt.trim(),correctId:n.correctId,choices:n.choices.map(o=>({id:o.id,text:o.text.trim(),next:type==='CASE_STUDY'?(c.nodes[i+1]?.id??null):(o.next??null)}))}));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  if(nodes.some(n=>n.choices.some(o=>o.next!==null&&!byId.has(o.next))))throw new Error('Destinație de etapă invalidă.');
  const seen=new Set(), depths=new Map();
  function depth(id,stack=new Set()){
   if(id===null)return 0;
   if(stack.has(id))throw new Error('Scenariul nu poate conține cicluri.');
   seen.add(id);if(depths.has(id))return depths.get(id);
   const nextStack=new Set([...stack,id]);
   const d=byId.get(id).choices.map(o=>depth(o.next,nextStack));
   if(!d.every(x=>x===d[0]))throw new Error('Toate traseele trebuie să conțină același număr de etape.');
   depths.set(id,1+d[0]);return 1+d[0];
  }
  const steps=depth(nodes[0].id);if(seen.size!==nodes.length)throw new Error('Există etape inaccesibile în scenariu.');
  return {context:c.context.trim(),nodes,startId:nodes[0].id,steps,partial};
 }
 throw new Error('Tip interactiv necunoscut.');
}
const mediaRefs=(type,c)=>['MATCHING','DRAG_DROP'].includes(type)?(c?.pairs||[]).flatMap(p=>[p.leftMedia,p.rightMedia]).filter(Boolean):[];
const publicMediaRefs=(type,c)=>['MATCHING','DRAG_DROP'].includes(type)?[...(c?.left||[]),...(c?.right||[])].map(p=>p.mediaId).filter(Boolean):[];
const sortById=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id));
function publicConfig(type,c){
 if(!advanced(type)||!c)return null;
 switch(type){
 case 'HOTSPOT':return {maxSelections:c.zones.length};
 case 'MATCHING':case 'DRAG_DROP':return {left:sortById(c.pairs.map(p=>({id:p.leftId,text:p.left,mediaId:p.leftMedia}))),right:sortById(c.pairs.map(p=>({id:p.rightId,text:p.right,mediaId:p.rightMedia})))};
 case 'SHORT_TEXT':return {maxLength:500};
 case 'FREE_TEXT':return {maxLength:8000};
 case 'CASE_STUDY':case 'SCENARIO':return {context:c.context,startId:c.startId,steps:c.steps,nodes:sortById(c.nodes.map(n=>({id:n.id,prompt:n.prompt,choices:sortById(n.choices.map(o=>({id:o.id,text:o.text,next:o.next})))})))};
 }
}

export {TYPES,advanced,normalizeConfig,publicConfig};
export const typeLabels = {HOTSPOT:"Hotspot — selectare zonă",MATCHING:"Asociere elemente",DRAG_DROP:"Drag & Drop — asociere în zone",SHORT_TEXT:"Răspuns scurt",FREE_TEXT:"Răspuns liber",CASE_STUDY:"Studiu de caz",SCENARIO:"Scenariu interactiv"};
export const isInteractive = t=>typeof t==="string"&&advanced(t.toUpperCase());
export const interactiveLabel = t=>typeLabels[String(t).toUpperCase()]||"Întrebare interactivă";
export const freshId=()=>globalThis.crypto?.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
const freshChoice=()=>({id:freshId(),text:"",next:null});
export const freshNode=()=>{const choices=[freshChoice(),freshChoice()];return {id:freshId(),prompt:"",choices,correctId:choices[0].id};};
export const freshPair=()=>({leftId:freshId(),rightId:freshId(),left:"",right:"",leftMedia:null,rightMedia:null});
export function defaultConfig(type){switch(String(type).toUpperCase()){case "HOTSPOT":return {zones:[],tolerance:0,partial:false};case "MATCHING":case "DRAG_DROP":return {pairs:[freshPair(),freshPair()],partial:false};case "SHORT_TEXT":return {accepted:[""],caseSensitive:false,normalizeSpaces:true};case "FREE_TEXT":return {rubric:""};case "CASE_STUDY":case "SCENARIO":{const first=freshNode(),second=freshNode();first.choices=first.choices.map(o=>({...o,next:second.id}));return {context:"",nodes:[first,second],partial:true};}default:return null;}}
export function configError(q){try{normalizeConfig(String(q.type).toUpperCase(),q.interactiveConfig,q.mediaIds||[]);return "";}catch(e){return e.message;}}
