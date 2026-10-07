import fs from 'node:fs';
import path from 'node:path';
const roots=['Z:\\AIOS\\03_CORPUS\\00_A_CLASSER','Z:\\AIOS\\03_CORPUS\\02_FILE_ANALYSE'];
const sensitive=new Set(['donnees_brutes','donnees_anonymisees','consentements']);
function walk(root,out=[]){if(!fs.existsSync(root))return out;for(const entry of fs.readdirSync(root,{withFileTypes:true})){const full=path.join(root,entry.name);if(entry.isDirectory()){if(!sensitive.has(entry.name.toLowerCase()))walk(full,out)}else if(entry.isFile()&&entry.name.endsWith('.meta.json'))out.push(full)}return out}
let queued=0,missing=0,excluded=0,failed=0;const now=new Date().toISOString();
for(const metaPath of roots.flatMap(root=>walk(root))){try{const meta=JSON.parse(fs.readFileSync(metaPath,'utf8'));const source=path.resolve(meta.source_path||metaPath.slice(0,-10));const parts=source.toLowerCase().split(/[\\/]+/);if(parts.some(part=>sensitive.has(part))){excluded++;continue}if(!fs.existsSync(source)||!fs.statSync(source).isFile()){missing++;continue}meta.report_processing='QUEUED';meta.report_requested_at=now;meta.report_request_source='full_library_reanalysis';delete meta.report_error;delete meta.report_next_retry_at;delete meta.processing_started_at;const temp=metaPath+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(meta,null,2)+'\n','utf8');fs.renameSync(temp,metaPath);queued++}catch(error){failed++;}}
const result={success:failed===0,requested_at:now,queued,missing,excluded,failed,mode:'SEQUENTIAL_STABILITY_FIRST',concurrency:1};
const manifest='Z:\\AIOS\\07_MEMOIRE\\LOGS\\full-library-reanalysis.json';fs.mkdirSync(path.dirname(manifest),{recursive:true});fs.writeFileSync(manifest,JSON.stringify(result,null,2)+'\n','utf8');console.log(JSON.stringify(result));
