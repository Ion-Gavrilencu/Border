const express = require('express');
const multer = require('multer');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const { randomUUID } = require('node:crypto');
const pool = require('../config/database');
const authorize = require('../middleware/roleMiddleware');
const router = express.Router();
const run = fn => (req,res,next) => Promise.resolve(fn(req,res)).catch(next);
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const production = () => process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
const root = () => production() ? null : (process.env.TEST_MEDIA_DIR && path.isAbsolute(process.env.TEST_MEDIA_DIR) ? process.env.TEST_MEDIA_DIR : null);
const configured = () => production() ? !!process.env.BLOB_READ_WRITE_TOKEN : !!root();
const blobPath = id => `professional-test-media/${id}`;
const mime = b => b.length >= 12 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png' : b.length >= 4 && b[0]===255 && b[1]===216 && b[2]===255 && b[b.length-2]===255 && b[b.length-1]===217 ? 'image/jpeg' : b.length >= 16 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP' ? 'image/webp' : null;
const upload = multer({storage:multer.memoryStorage(),limits:{fileSize:3*1024*1024,files:1,parts:2}});
router.get('/',authorize('ADMIN','EDITOR'),run(async(req,res)=>{
 const page=Number(req.query.page??1); if(!Number.isSafeInteger(page)||page<1||page>100000)return res.status(400).json({message:'Pagină invalidă.'}); const r=await pool.query('SELECT id,mime,byte_size,created_at FROM professional_test_media ORDER BY created_at DESC,id DESC LIMIT 24 OFFSET $1',[(page-1)*24]); const count=await pool.query('SELECT count(*)::int AS total FROM professional_test_media'); res.json({items:r.rows,total:count.rows[0].total,page});
}));
router.post('/',authorize('ADMIN','EDITOR'),(req,res,next)=>{
 if(!configured()) return res.status(503).json({message:'Stocarea multimedia nu este configurată.'});
 upload.single('file')(req,res,e=>e?res.status(e.code==='LIMIT_FILE_SIZE'?413:400).json({message:'Fișier invalid sau prea mare (max. 3 MB).'}):next());
},run(async(req,res)=>{
 const b=req.file?.buffer, type=b && mime(b); if(!type) return res.status(415).json({message:'Sunt acceptate numai JPEG, PNG și WebP.'});
 // Full decoding, not merely checking filename or MIME. Keep original pixels and bytes.
 let sharp; try{sharp=require('sharp');}catch(e){if(e.code==='MODULE_NOT_FOUND')return res.status(503).json({message:'Instalează dependența sharp în backend pentru validarea imaginilor.'});throw e;}
 try{const img=sharp(b,{failOn:'warning',limitInputPixels:25000000});const meta=await img.metadata();if(!meta.width||!meta.height||meta.width*meta.height>25000000||(meta.pages||1)>1||!['jpeg','png','webp'].includes(meta.format)||type!==`image/${meta.format==='jpeg'?'jpeg':meta.format}`)return res.status(415).json({message:'Imagine invalidă, animată sau prea mare.'});await img.stats();}catch{return res.status(415).json({message:'Imagine coruptă sau format neacceptat.'});}
 const id=randomUUID();
 let cleanup;
 if(production()) {
   const {put,del}=require('@vercel/blob');
   const blob=await put(blobPath(id),b,{access:'private',contentType:type,addRandomSuffix:false,allowOverwrite:false});
   cleanup=()=>del(blob.pathname);
 } else {
   const dir=root(); await fs.mkdir(dir,{recursive:true}); const file=path.join(dir,id);
   await fs.writeFile(file,b,{flag:'wx',mode:0o600}); cleanup=()=>fs.unlink(file);
 }
 try { await pool.query('INSERT INTO professional_test_media(id,mime,byte_size,created_by) VALUES($1,$2,$3,$4)',[id,type,b.length,req.user.id]); }
 catch(e){await cleanup().catch(err=>console.error('TEST MEDIA CLEANUP FAILED',id,err.code||err.name));throw e;}
 res.status(201).json({id,mime:type,byte_size:b.length});
}));
router.get('/:id',run(async(req,res)=>{
 const id=req.params.id; if(!uuid(id)) return res.sendStatus(404);
 if(!configured()) return res.status(503).json({message:'Stocarea multimedia indisponibilă.'});
 // Biblioteca este comună rolurilor administrative. Participantul vede doar imaginile întrebărilor propriei încercări.
 if(!['ADMIN','EDITOR'].includes(req.user.role)){
 const attempt=String(req.query.attemptId||''); if(!/^[1-9]\d{0,18}$/.test(attempt) || BigInt(attempt)>9223372036854775807n) return res.sendStatus(404);
 if(!(await require('../controllers/professionalTestingController').canReadAttemptMedia(attempt,req.user.id,id)))return res.sendStatus(404);
 }
 const r=await pool.query('SELECT mime FROM professional_test_media WHERE id=$1',[id]); if(!r.rowCount) return res.sendStatus(404);
 if(production()) {
   let blob;
   try { blob=await require('@vercel/blob').get(blobPath(id),{access:'private'}); }
   catch(e){ if(Number(e.status||e.statusCode||e.response?.status)===404||e.name==='BlobNotFoundError'||['not_found','blob_not_found'].includes(e.code))return res.sendStatus(404); console.error('TEST MEDIA BLOB READ FAILED',e.code||e.name);return res.status(502).json({message:'Stocarea multimedia este indisponibilă.'}); }
   if(!blob?.stream)return res.sendStatus(404);
   res.set({'Content-Type':r.rows[0].mime,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'});
   await pipeline(Readable.fromWeb(blob.stream),res); return;
 }
 const b=await fs.readFile(path.join(root(),id)).catch(e=>{if(e.code==='ENOENT')return null;throw e;}); if(!b)return res.sendStatus(404);
 res.set({'Content-Type':r.rows[0].mime,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}).send(b);
}));
module.exports=router;
