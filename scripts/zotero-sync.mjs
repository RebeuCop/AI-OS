import {syncZotero,zoteroIdentity} from '../src/zotero-sync.mjs';
import {libraryIdForPath,listLibrary,resolveLibraryFile,upsertLibraryReferences} from '../src/portal-data.mjs';
import {listZoteroReadingNotes} from '../src/zotero-reading-notes.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {queuePendingRagIndexes,queuePendingReports} from '../src/document-reports.mjs';
const statusPath=process.env.AIOS_ZOTERO_STATUS_PATH||'Z:\\AIOS\\07_MEMOIRE\\ZOTERO_SYNC\\status.json';
function save(value){fs.mkdirSync(path.dirname(statusPath),{recursive:true});const temporary=`${statusPath}.${process.pid}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');fs.renameSync(temporary,statusPath);}
function safeResolve(id){try{return resolveLibraryFile(id).fullPath}catch{return ''}}
function outboundCatalog(){
 const registryPath='Z:\\AIOS\\03_CORPUS\\05_REFERENCES_A_ACQUERIR.json',registry=JSON.parse(fs.readFileSync(registryPath,'utf8').replace(/^\uFEFF/,'')),library=listLibrary({limit:3000}).files,byId=new Map(library.map(file=>[file.id,file]));
 return (registry.references||[]).filter(reference=>reference.local_path&&fs.existsSync(reference.local_path)).map(reference=>{const source=byId.get(libraryIdForPath(reference.local_path));return {identity:zoteroIdentity(reference),reference,section:source?.section||reference.library_section||'thesis_corpus',source_path:reference.local_path,translation_paths:(source?.linked_translations||[]).map(link=>safeResolve(link.id)).filter(Boolean),report_paths:(source?.linked_reports||[]).map(link=>safeResolve(link.id)).filter(Boolean)};});
}
try{const derivativeCatalog=outboundCatalog(),readingNotes=listZoteroReadingNotes().notes||[],result=await syncZotero({derivativeCatalog,readingNotes});result.import_result=result.imported.length?upsertLibraryReferences(result.imported,{origin:'zotero'}):{success:true,added:0,updated:0,ignored:0};delete result.imported;
  if(result.assets?.documents?.length){const registryPath='Z:\\AIOS\\03_CORPUS\\05_REFERENCES_A_ACQUERIR.json',registry=JSON.parse(fs.readFileSync(registryPath,'utf8').replace(/^\uFEFF/,''));const normalize=v=>String(v||'').trim().toLocaleLowerCase('fr');const linked=[];for(const document of result.assets.documents){const reference=(registry.references||[]).find(item=>(document.doi&&normalize(item.doi)===normalize(document.doi))||normalize(item.title)===normalize(document.title));if(reference)linked.push({...reference,local_path:document.path,download_status:'available',download_note:'PDF privé synchronisé depuis Zotero.'});}if(linked.length)result.link_result=upsertLibraryReferences(linked,{origin:'zotero'});}
  result.analysis_queue=queuePendingReports({limit:2});result.rag_queue=queuePendingRagIndexes({limit:1});result.completed_at=new Date().toISOString();save(result);console.log(JSON.stringify(result,null,2));}catch(error){const failure={success:false,error:error.message,failed_at:new Date().toISOString()};save(failure);console.error(`Synchronisation Zotero impossible : ${error.message}`);process.exitCode=1;}
