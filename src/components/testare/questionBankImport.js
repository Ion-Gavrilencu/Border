import { bankPayload, validBankPayload } from './questionBankUtils';
import { isInteractive, configError, normalizeConfig } from './interactiveQuestionUtils';

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE = 3 * 1024 * 1024;
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const requireValue = (ok, message) => { if (!ok) throw new Error(message); };

// Resolve portable images to temporary UUIDs, then validate before any uploads.
export function prepareBankImport(source) {
  requireValue(typeof source === 'string' && new Blob([source]).size <= MAX_IMPORT_BYTES, 'Limita importului este 20 MB.');
  let root;
  try { root = JSON.parse(source.replace(/^\uFEFF/, '')); } catch { throw new Error('JSON invalid. Copiază numai conținutul JSON, fără marcajele Markdown.'); }
  const items = Array.isArray(root) ? root : root?.items;
  requireValue(Array.isArray(items) && items.length >= 1 && items.length <= 100, 'Sunt necesare 1–100 întrebări.');
  requireValue(Array.isArray(root) || (object(root) && root.schemaVersion === 1 && object(root.media)), 'Pachet JSON necunoscut. Folosește schemaVersion: 1, media și items.');
  const library = Array.isArray(root) ? {} : root.media;
  const images = new Map(), errors = [], valid = [];
  const resolve = ref => {
    requireValue(typeof ref === 'string', 'Referință imagine invalidă.');
    const data = Object.hasOwn(library, ref) ? library[ref] : ref;
    requireValue(typeof data === 'string', 'Imagine lipsă din pachet.');
    const existing = images.get(data);
    if (existing) return existing.id;
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
    requireValue(match && match[2].length % 4 === 0, 'Imagine Base64 invalidă sau format neacceptat.');
    const binary = atob(match[2]);
    requireValue(binary.length > 0 && binary.length <= MAX_IMAGE, 'Imaginea depășește 3 MB sau este goală.');
    requireValue(images.size < 200, 'Maximum 200 imagini distincte per import.');
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    const format = match[1];
    const validHeader = format === 'jpeg' ? bytes[0]===255 && bytes[1]===216 && bytes.at(-2)===255 && bytes.at(-1)===217 : format === 'png' ? [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v) : String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP';
    requireValue(validHeader, 'Conținutul imaginii nu corespunde formatului declarat.');
    const id = globalThis.crypto.randomUUID();
    images.set(data, {id, blob: new Blob([bytes], {type:`image/${format}`}), name:`border-${images.size+1}.${format === 'jpeg' ? 'jpg' : format}`});
    return id;
  };
  const mediaId = value => { requireValue(uuid(value), 'Identificator mediaId invalid.'); return value; };
  items.forEach((item,index) => {
    try {
      requireValue(object(item) && typeof item.category === 'string' && object(item.question), 'Categoria sau obiectul question lipsește.');
      const q = structuredClone(item.question);
      requireValue(typeof q.type === 'string' && typeof q.text === 'string' && typeof q.points === 'number', 'Tipul, textul sau punctajul este invalid.');
      q.type = q.type.toLowerCase();
      requireValue([q.explanation,q.legalReference].every(v=>v==null||typeof v==='string'), 'Explicația sau referința trebuie să fie text.');
      requireValue(Array.isArray(q.answers) && (q.mediaIds==null||Array.isArray(q.mediaIds)) && (q.importMedia==null||Array.isArray(q.importMedia)), 'Liste de răspunsuri sau imagini invalide.');
      q.mediaIds = [...(q.mediaIds||[]).map(mediaId), ...(q.importMedia||[]).map(resolve)];
      requireValue(q.mediaIds.length <= 6, 'Maximum 6 imagini în enunț.');
      delete q.importMedia;
      q.answers = q.answers.map(a => {
        requireValue(object(a) && typeof a.text==='string' && typeof a.correct==='boolean', 'Variantă de răspuns invalidă.');
        requireValue(!(a.mediaId && a.importMedia), 'Folosește mediaId sau importMedia, nu ambele.');
        return {text:a.text, correct:a.correct, mediaId:a.importMedia!=null?resolve(a.importMedia):a.mediaId!=null?mediaId(a.mediaId):null};
      });
      requireValue(q.type!=='truefalse'||q.answers.every(a=>!a.mediaId), 'Adevărat/Fals nu acceptă imagini în variante.');
      if (isInteractive(q.type)) {
        requireValue(q.answers.length===0, 'Tipurile interactive necesită answers: [].');
        if (['matching','drag_drop'].includes(q.type) && Array.isArray(q.interactiveConfig?.pairs)) {
          q.interactiveConfig.pairs = q.interactiveConfig.pairs.map(p => {
            requireValue(object(p), 'Pereche invalidă.');
            for (const side of ['left','right']) {
              const key = `${side}Media`, portable = `${side}ImportMedia`;
              requireValue(!(p[key]&&p[portable]), 'Referințe media contradictorii.');
              if (p[portable]!=null) p[key]=resolve(p[portable]);
              delete p[portable];
            }
            return p;
          });
        }
        const error = configError(q); requireValue(!error,error);
        q.interactiveConfig=normalizeConfig(q.type.toUpperCase(),q.interactiveConfig,q.mediaIds);
      }
      const payload = bankPayload(q,item.category);
      requireValue(validBankPayload(payload), 'Categorie, punctaj, enunț sau răspunsuri invalide.');
      valid.push({index:index+1, ...payload});
    } catch (e) { errors.push({index:index+1,message:e.message}); }
  });
  const used = new Set(valid.flatMap(({question:q})=>[...q.mediaIds,...q.answers.map(a=>a.mediaId),...(q.interactiveConfig?.pairs||[]).flatMap(p=>[p.leftMedia,p.rightMedia])]));
  return {total:items.length, valid, errors, images:[...images.values()].filter(x=>used.has(x.id))};
}

export async function uploadBankImport(plan, api, onProgress=()=>{}) {
  const mapping = new Map();
  for (const image of plan.images) {
    onProgress(mapping.size,plan.images.length);
    const body = new FormData(); body.append('file',image.blob,image.name);
    const {data} = await api.post('/testare/media',body);
    requireValue(uuid(data?.id), 'Serverul nu a returnat un identificator media valid.');
    mapping.set(image.id,data.id);
  }
  onProgress(mapping.size,plan.images.length);
  const remap = id => mapping.get(id) || id;
  return plan.valid.map(({category,question})=>{
    const q=structuredClone(question);
    q.mediaIds=q.mediaIds.map(remap);
    q.answers=q.answers.map(a=>({...a,mediaId:remap(a.mediaId)}));
    if(q.interactiveConfig?.pairs) q.interactiveConfig.pairs=q.interactiveConfig.pairs.map(p=>({...p,leftMedia:remap(p.leftMedia),rightMedia:remap(p.rightMedia)}));
    return {category,question:q};
  });
}
