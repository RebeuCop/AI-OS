import {syncZotero} from '../src/zotero-sync.mjs';
import {upsertLibraryReferences} from '../src/portal-data.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {queuePendingRagIndexes,queuePendingReports} from '../src/document-reports.mjs';
const statusPath=process.env.AIOS_ZOTERO_STATUS_PATH||'Z:\\AIOS\\07_MEMOIRE\\ZOTERO_SYNC\\status.json';
function save(value){fs.mkdirSync(path.dirname(statusPath),{recursive:true});const temporary=`${statusPath}.${process.pid}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');fs.renameSync(temporary,statusPath);}
try{const result=await syncZotero();result.import_result=result.imported.length?upsertLibraryReferences(result.imported,{origin:'zotero'}):{success:true,added:0,updated:0,ignored:0};delete result.imported;
  if(result.assets?.documents?.length){const registryPath='Z:\\AIOS\\03_CORPUS\\05_REFERENCES_A_ACQUERIR.json',registry=JSON.parse(fs.readFileSync(registryPath,'utf8').replace(/^\uFEFF/,''));const normalize=v=>String(v||'').trim().toLocaleLowerCase('fr');const linked=[];for(const document of result.assets.documents){const reference=(registry.references||[]).find(item=>(document.doi&&normalize(item.doi)===normalize(document.doi))||normalize(item.title)===normalize(document.title));if(reference)linked.push({...reference,local_path:document.path,download_status:'available',download_note:'PDF privé synchronisé depuis Zotero.'});}if(linked.length)result.link_result=upsertLibraryReferences(linked,{origin:'zotero'});}
  result.analysis_queue=queuePendingReports({limit:2});result.rag_queue=queuePendingRagIndexes({limit:1});result.completed_at=new Date().toISOString();save(result);console.log(JSON.stringify(result,null,2));}catch(error){const failure={success:false,error:error.message,failed_at:new Date().toISOString()};save(failure);console.error(`Synchronisation Zotero impossible : ${error.message}`);process.exitCode=1;}
