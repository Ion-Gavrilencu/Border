'use strict';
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
function validateAnswer(type,c,a){
 if(a===null)return true;
 if(type==='HOTSPOT')return Array.isArray(a)&&a.length>0&&a.length<=c.zones.length&&a.every(point)&&unique(a.map(p=>`${p.x}:${p.y}`));
 if(type==='MATCHING'||type==='DRAG_DROP')return Array.isArray(a)&&a.length>0&&a.length<=c.pairs.length&&a.every(p=>obj(p)&&c.pairs.some(x=>x.leftId===p.leftId)&&c.pairs.some(x=>x.rightId===p.rightId))&&unique(a.map(p=>p.leftId))&&unique(a.map(p=>p.rightId));
 if(type==='SHORT_TEXT'||type==='FREE_TEXT')return text(a,type==='SHORT_TEXT'?500:8000);
 if(type==='CASE_STUDY'||type==='SCENARIO'){
  if(!Array.isArray(a)||!a.length||a.length>c.steps)return false;
  let next=c.startId;
  for(const p of a){if(!obj(p)||p.nodeId!==next)return false;const n=c.nodes.find(x=>x.id===next);const choice=n?.choices.find(x=>x.id===p.choiceId);if(!choice)return false;next=choice.next;}
  return true;
 }
 return false;
}
function distanceToSegment(p,a,b){const dx=b.x-a.x,dy=b.y-a.y;const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
function contains(z,p,t=0){
 if(z.shape==='rect')return Math.hypot(Math.max(z.x1-p.x,0,p.x-z.x2),Math.max(z.y1-p.y,0,p.y-z.y2))<=t+1e-9;
 if(z.shape==='circle')return ((p.x-z.cx)/(z.rx+t))**2+((p.y-z.cy)/(z.ry+t))**2<=1+1e-9;
 let inside=false;const vs=z.vertices;
 for(let i=0,j=vs.length-1;i<vs.length;j=i++){
  const a=vs[i],b=vs[j];if(distanceToSegment(p,a,b)<=t+1e-9)return true;
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }return inside;
}
// Maximum one-to-one matching: a point can satisfy at most one zone.
function zoneHits(zones,points,t){const match=new Array(zones.length).fill(-1);function visit(i,seen){for(let j=0;j<zones.length;j++){if(seen.has(j)||!contains(zones[j],points[i],t))continue;seen.add(j);if(match[j]===-1||visit(match[j],seen)){match[j]=i;return true;}}return false;}let hits=0;for(let i=0;i<points.length;i++)if(visit(i,new Set()))hits++;return hits;}
function evaluate(type,c,a,points){
 if(a==null)return {good:false,points:0,pending:false};
 if(!validateAnswer(type,c,a))return {good:false,points:0,pending:false};
 if(type==='FREE_TEXT')return {good:null,points:null,pending:true};
 let hits=0,total=1;
 if(type==='HOTSPOT'){total=c.zones.length;hits=zoneHits(c.zones,a,c.tolerance);}
 else if(type==='MATCHING'||type==='DRAG_DROP'){total=c.pairs.length;hits=a.filter(p=>c.pairs.some(x=>x.leftId===p.leftId&&x.rightId===p.rightId)).length;}
 else if(type==='SHORT_TEXT')hits=Number(c.accepted.some(s=>normalizeText(s,c)===normalizeText(a,c)));
 else {total=c.steps;hits=a.filter(p=>c.nodes.some(n=>n.id===p.nodeId&&n.correctId===p.choiceId)).length;}
 return {good:hits===total,points:hits===total?Number(points):c.partial?Math.round(Number(points)*hits/total*100)/100:0,pending:false};
}
function canonicalAnswer(type,a){
 if(a===null||typeof a==='string')return a;
 if(type==='HOTSPOT')return a.map(({x,y})=>({x,y}));
 if(type==='MATCHING'||type==='DRAG_DROP')return a.map(({leftId,rightId})=>({leftId,rightId}));
 return a.map(({nodeId,choiceId})=>({nodeId,choiceId}));
}
module.exports={canonicalAnswer,TYPES,advanced,normalizeConfig,publicConfig,validateAnswer,evaluate,mediaRefs,publicMediaRefs,contains};
