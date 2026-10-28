import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {RESOURCE_PRIORITIES,getResourceGovernorState,isHeavyWorkAllowed,releaseHeavyWorkload,requestHeavyWorkload} from './resource-governor.mjs';

export const REPORT_ROOT = 'Z:\\AIOS\\03_CORPUS\\03_RAPPORTS_DOCUMENTAIRES';
export const REPORT_QUEUE_ROOT = 'Z:\\AIOS\\03_CORPUS\\02_FILE_ANALYSE';
const INTAKE_ROOT = 'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER';
const PYTHON = 'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';
const WORKER = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\scripts\\document-report-worker.py';
const RAG_WORKER = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\scripts\\upsert-library-rag.py';
const GROBID_BACKFILL_WORKER = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\scripts\\backfill-grobid-reports.py';
const REPORT_ENHANCER = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\scripts\\enhance-document-report.py';
const LIVE_RAG_MANIFEST = 'Z:\\AIOS\\07_MEMOIRE\\RAG\\live-library-index.manifest.json';
const RUNNING = new Set();
const RAG_RUNNING = new Set();
const ENHANCEMENT_RUNNING = new Set();
const ENHANCEMENT_ATTEMPTED = new Set();
const ACTIVE_CHILDREN = new Map();
const MAX_CONCURRENCY = 1;
const HEAVY_COOLDOWN_MS = Math.max(30_000, Number(process.env.AIOS_DOCUMENT_COOLDOWN_MS || 120_000));
const AUTO_REPORT_INTERVAL_MS = Math.max(180_000, Number(process.env.AIOS_DOCUMENT_REPORT_INTERVAL_MS || 300_000));
const AUTO_RAG_INTERVAL_MS = Math.max(240_000, Number(process.env.AIOS_DOCUMENT_RAG_INTERVAL_MS || 420_000));
let heavyJob = null;
let heavyCooldownUntil = 0;
let timer = null;
let ragTimer = null;
let grobidTimer = null;
let enhancementTimer = null;
let nextHeavyTimer = null;

function walkMetadata(root, output = []) {
  if (!fs.existsSync(root)) return output;
  for (const entry of fs.readdirSync(root, {withFileTypes:true})) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) walkMetadata(full, output);
    else if (entry.isFile() && entry.name.endsWith('.meta.json')) output.push(full);
  }
  return output;
}

function sourceFor(metaPath, metadata) {
  return path.resolve(metadata.source_path || metaPath.slice(0, -10));
}

function isDue(metaPath) {
  try {
    const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const source = sourceFor(metaPath, metadata);
    if (!fs.existsSync(source)) return false;
    if (metadata.report_processing === 'RUNNING') {
      if (!RUNNING.has(metaPath)) return true;
      const started = new Date(metadata.processing_started_at || metadata.received_at || 0).getTime();
      return Date.now() - started > 20 * 60 * 1000;
    }
    if (metadata.report_processing === 'ERROR' && new Date(metadata.report_next_retry_at || 0).getTime() > Date.now()) return false;
    if (metadata.report_processing !== 'COMPLETE') return true;
    if (metadata.report_schema_version !== '4.0') return true;
    return fs.statSync(source).mtimeMs > new Date(metadata.processed_at || 0).getTime();
  } catch {
    return false;
  }
}

function profileCooldownMs(){const profile=getResourceGovernorState().profile;if(profile==='PERFORMANCE')return 30_000;if(profile==='ECO')return Math.max(180_000,HEAVY_COOLDOWN_MS);return HEAVY_COOLDOWN_MS}
function heavyAvailable(kind) { return isHeavyWorkAllowed() && !heavyJob && Date.now() >= heavyCooldownUntil; }
function scheduleNextHeavy(){if(nextHeavyTimer)clearTimeout(nextHeavyTimer);const delay=Math.max(1000,heavyCooldownUntil-Date.now()+750);nextHeavyTimer=setTimeout(()=>{nextHeavyTimer=null;if(!isHeavyWorkAllowed()||heavyJob)return;const reports=queuePendingReports({limit:1});if(!reports.launched)queuePendingRagIndexes({limit:1})},delay);nextHeavyTimer.unref()}
function releaseHeavy(kind, metaPath) {
  if (heavyJob?.kind === kind && heavyJob?.metaPath === metaPath) heavyJob = null;
  heavyCooldownUntil = Date.now() + profileCooldownMs();
  scheduleNextHeavy();
}

function launch(metaPath) {
  if (RUNNING.has(metaPath) || RUNNING.size >= MAX_CONCURRENCY || !heavyAvailable('report')) return false;
  try {
    const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const orphanLock = metaPath + '.report.lock';
    if (metadata.report_processing === 'RUNNING' && fs.existsSync(orphanLock)) fs.unlinkSync(orphanLock);
  } catch {}

  const workloadId=`document-report:${metaPath}`,lease=requestHeavyWorkload({id:workloadId,type:'document_report',label:path.basename(metaPath),priority:RESOURCE_PRIORITIES.DOCUMENT_REPORT,checkpoint:false});
  if(!lease.granted)return false;
  RUNNING.add(metaPath);
  heavyJob = {kind:'report', metaPath, startedAt:new Date().toISOString()};
  const child = spawn(PYTHON, [WORKER, metaPath], {windowsHide:true, stdio:'ignore'});
  ACTIVE_CHILDREN.set(metaPath,{child,kind:'report'});
  const release = () => {
    ACTIVE_CHILDREN.delete(metaPath);
    RUNNING.delete(metaPath);
    releaseHeavyWorkload(workloadId);
    releaseHeavy('report', metaPath);
    // La minuterie périodique lance le prochain document après refroidissement.
  };
  child.once('error', release);
  child.once('close', code => { release(); if (code === 0) setTimeout(() => queuePendingRagIndexes({limit:1}), 500).unref(); });
  return true;
}

function ragDue(metaPath) {
  try {
    const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const source = sourceFor(metaPath, metadata);
    if (metadata.report_processing !== 'COMPLETE' || !fs.existsSync(source)) return false;
    const modifiedAfterAttempt = fs.statSync(source).mtimeMs > new Date(metadata.rag_indexed_at || 0).getTime();
    if (metadata.rag_index_status === 'SKIPPED') return modifiedAfterAttempt;
    if (metadata.rag_index_status === 'ERROR' && !modifiedAfterAttempt && new Date(metadata.rag_next_retry_at || 0).getTime() > Date.now()) return false;
    if (metadata.rag_index_status !== 'COMPLETE' || metadata.rag_document_sha256 !== metadata.sha256 || metadata.rag_index_version !== 2) return true;
    return modifiedAfterAttempt;
  } catch { return false; }
}

function launchRag(metaPath) {
  if (RAG_RUNNING.has(metaPath) || RAG_RUNNING.size >= MAX_CONCURRENCY || !heavyAvailable('rag')) return false;
  const workloadId=`document-rag:${metaPath}`,lease=requestHeavyWorkload({id:workloadId,type:'document_rag',label:path.basename(metaPath),priority:RESOURCE_PRIORITIES.DOCUMENT_RAG,checkpoint:false});
  if(!lease.granted)return false;
  RAG_RUNNING.add(metaPath);
  heavyJob = {kind:'rag', metaPath, startedAt:new Date().toISOString()};
  const child = spawn(PYTHON, [RAG_WORKER, metaPath], {windowsHide:true, stdio:'ignore'});
  ACTIVE_CHILDREN.set(metaPath,{child,kind:'rag'});
  const release = () => { ACTIVE_CHILDREN.delete(metaPath); RAG_RUNNING.delete(metaPath); releaseHeavyWorkload(workloadId); releaseHeavy('rag', metaPath); /* reprise par la minuterie périodique */ };
  child.once('error', release); child.once('close', release); return true;
}

function launchGrobidBackfill() {
  if (!heavyAvailable('grobid')) return false;
  const key='grobid-backfill';
  const workloadId='document-grobid:backfill',lease=requestHeavyWorkload({id:workloadId,type:'document_grobid',label:'Extraction GROBID',priority:RESOURCE_PRIORITIES.DOCUMENT_RAG,checkpoint:false});
  if(!lease.granted)return false;
  heavyJob={kind:'grobid',metaPath:key,startedAt:new Date().toISOString()};
  const child=spawn(PYTHON,[GROBID_BACKFILL_WORKER,'--limit','1','--cooldown','0'],{windowsHide:true,stdio:'ignore'});
  ACTIVE_CHILDREN.set(key,{child,kind:'grobid'});
  const release=()=>{ACTIVE_CHILDREN.delete(key);releaseHeavyWorkload(workloadId);releaseHeavy('grobid',key)};
  child.once('error',release);child.once('close',release);return true;
}

export function requestDocumentReport(sourcePath) {
  const source = path.resolve(String(sourcePath || ''));
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error('document introuvable');
  const metadataFiles = [...walkMetadata(INTAKE_ROOT), ...walkMetadata(REPORT_QUEUE_ROOT)];
  let metaPath = metadataFiles.find(candidate => {
    try { return sourceFor(candidate, JSON.parse(fs.readFileSync(candidate, 'utf8'))) === source; }
    catch { return false; }
  });
  if (!metaPath) {
    fs.mkdirSync(REPORT_QUEUE_ROOT, {recursive:true});
    const digest = (awaitHash => awaitHash)(path.basename(source).replace(/[^A-Za-z0-9._-]+/g, '-'));
    metaPath = path.join(REPORT_QUEUE_ROOT, 'manual-' + digest.slice(0, 80) + '-' + Buffer.from(source).toString('base64url').slice(0, 18) + '.meta.json');
    fs.writeFileSync(metaPath, JSON.stringify({source_path:source, received_at:new Date().toISOString(), project:'these', source_type:'library_document', document_role:'source', status:'UNVERIFIED'}, null, 2), 'utf8');
  }
  const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  if (metadata.report_processing === 'RUNNING') return {queued:false, running:true, metaPath};
  metadata.report_processing = 'QUEUED';
  metadata.report_requested_at = new Date().toISOString();
  metadata.report_request_source = 'library_button';
  delete metadata.report_error; delete metadata.report_next_retry_at; delete metadata.processing_started_at;
  const temporary = metaPath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(metadata, null, 2) + '\n', 'utf8'); fs.renameSync(temporary, metaPath);
  return {queued:true, running:false, metaPath};
}

export function queuePendingReports({limit=MAX_CONCURRENCY} = {}) {
  const capacity = Math.max(0, Math.min(limit, MAX_CONCURRENCY - RUNNING.size));
  let launched = 0;
  const governor=getResourceGovernorState(),scheduler=governor.scheduler||{},overrides=scheduler.priority_overrides||{};
  // Ne pas relancer immédiatement un rapport à faible priorité lorsqu'une
  // traduction, un podcast ou une rédaction attend déjà le GPU. Sans cette
  // barrière, le minuteur des rapports pouvait reprendre la ressource entre
  // deux tentatives du travail prioritaire et l'affamer indéfiniment.
  const higherPriorityWaiting=(scheduler.queue||[]).some(item=>item.type!=='document_report'&&Number(item.priority||0)>RESOURCE_PRIORITIES.DOCUMENT_REPORT);
  if(!RUNNING.size&&higherPriorityWaiting)return {launched:0,running:0,pending:[...walkMetadata(INTAKE_ROOT), ...walkMetadata(REPORT_QUEUE_ROOT)].filter(isDue).length,waiting:true,waiting_reason:'HIGHER_PRIORITY_WORK'};
  const metadata = [...walkMetadata(INTAKE_ROOT), ...walkMetadata(REPORT_QUEUE_ROOT)].sort((a,b)=>Number(overrides[`document-report:${b}`]?.priority||RESOURCE_PRIORITIES.DOCUMENT_REPORT)-Number(overrides[`document-report:${a}`]?.priority||RESOURCE_PRIORITIES.DOCUMENT_REPORT));
  for (const metaPath of metadata) {
    if (launched >= capacity) break;
    if (isDue(metaPath) && launch(metaPath)) launched += 1;
  }
  return {launched, running:RUNNING.size, pending:metadata.filter(isDue).length};
}

export function listDocumentAnalysisQueue({limit=200}={}) {
  const governor=getResourceGovernorState(),overrides=governor.scheduler?.priority_overrides||{},activeId=governor.scheduler?.active?.id;
  return [...walkMetadata(INTAKE_ROOT),...walkMetadata(REPORT_QUEUE_ROOT)].flatMap(metaPath=>{try{const metadata=JSON.parse(fs.readFileSync(metaPath,'utf8'));if(metadata.document_role==='working_document'||(!isDue(metaPath)&&metadata.report_processing!=='RUNNING'))return [];const source=sourceFor(metaPath,metadata),id=`document-report:${metaPath}`,override=overrides[id];return [{id,type:'document_report',label:path.basename(source),status:activeId===id?'RUNNING':metadata.report_processing==='RUNNING'?'RUNNING':metadata.report_processing==='ERROR'?'RETRY':'PENDING',priority:Number(override?.priority||RESOURCE_PRIORITIES.DOCUMENT_REPORT),manual:Boolean(override),created_at:metadata.report_requested_at||metadata.received_at||null,updated_at:metadata.processed_at||metadata.processing_started_at||null,error:metadata.report_error||null}]}catch{return []}}).sort((a,b)=>b.priority-a.priority||String(a.created_at).localeCompare(String(b.created_at))).slice(0,Math.max(1,Math.min(Number(limit)||200,500)));
}

export function queuePendingRagIndexes({limit=MAX_CONCURRENCY} = {}) {
  const capacity = Math.max(0, Math.min(limit, MAX_CONCURRENCY - RAG_RUNNING.size));
  let launched = 0;
  const metadata = [...walkMetadata(INTAKE_ROOT), ...walkMetadata(REPORT_QUEUE_ROOT)]
    .filter(ragDue)
    .sort((left,right) => { try { return fs.statSync(sourceFor(right,JSON.parse(fs.readFileSync(right,'utf8')))).mtimeMs - fs.statSync(sourceFor(left,JSON.parse(fs.readFileSync(left,'utf8')))).mtimeMs; } catch { return 0; } });
  for (const metaPath of metadata) {
    if (launched >= capacity) break;
    if (launchRag(metaPath)) launched += 1;
  }
  return {launched, running:RAG_RUNNING.size, pending:metadata.length};
}

export function getLibraryRagStatus() {
  const metadata = [...walkMetadata(INTAKE_ROOT), ...walkMetadata(REPORT_QUEUE_ROOT)];
  const values = metadata.flatMap(file => { try { return [JSON.parse(fs.readFileSync(file,'utf8'))]; } catch { return []; } });
  let manifest = null; try { manifest = JSON.parse(fs.readFileSync(LIVE_RAG_MANIFEST,'utf8')); } catch {}
  return {
    status:RAG_RUNNING.size ? 'INDEXING' : values.some(item => item.rag_index_status === 'ERROR') ? 'DEGRADED' : 'READY',
    running:RAG_RUNNING.size, pending:metadata.filter(ragDue).length,
    complete:values.filter(item => item.rag_index_status === 'COMPLETE').length,
    skipped:values.filter(item => item.rag_index_status === 'SKIPPED').length,
    errors:values.filter(item => item.rag_index_status === 'ERROR').length,
    manifest,
    scheduler:{mode:'STABILITY_FIRST', heavy_job:heavyJob, cooldown_seconds:Math.max(0,Math.ceil((heavyCooldownUntil-Date.now())/1000)), report_interval_seconds:Math.round(AUTO_REPORT_INTERVAL_MS/1000), rag_interval_seconds:Math.round(AUTO_RAG_INTERVAL_MS/1000)}
  };
}

export function getDocumentAnalysisStatus() {
  const files=[...walkMetadata(INTAKE_ROOT),...walkMetadata(REPORT_QUEUE_ROOT)],items=files.flatMap(file=>{try{return [{file,metadata:JSON.parse(fs.readFileSync(file,'utf8'))}]}catch{return []}}),reports=items.filter(item=>item.metadata.document_role!=='working_document');
  const complete=reports.filter(item=>item.metadata.report_processing==='COMPLETE').length,running=reports.filter(item=>item.metadata.report_processing==='RUNNING').length,errors=reports.filter(item=>item.metadata.report_processing==='ERROR').length,pending=reports.filter(item=>isDue(item.file)).length;
  // Cette route suit uniquement la creation des rapports documentaires. Le verrou lourd est aussi partage par RAG, GROBID et enrichissement.
  const reportJob=heavyJob?.kind==='report'?heavyJob:null;
  const activeItem=reportJob?.metaPath?items.find(item=>item.file===reportJob.metaPath):null,metadata=activeItem?.metadata||{},source=activeItem?sourceFor(activeItem.file,metadata):null,total=complete+pending+running+errors;
  const reportRunning=Boolean(reportJob)||running>0;
  return {generated_at:new Date().toISOString(),status:reportRunning?'RUNNING':pending?'WAITING':errors?'DEGRADED':'COMPLETE',complete,pending,running,errors,total,overall_percent:total?Math.round(complete/total*100):100,current:reportJob?{kind:reportJob.kind,document_name:source?path.basename(source):reportJob.kind,stage:metadata.report_progress_stage||'REPORT',stage_label:metadata.report_progress_label||'Traitement documentaire en cours',percent:Number(metadata.report_progress_percent||3),started_at:metadata.processing_started_at||reportJob.startedAt}:null,cooldown_seconds:Math.max(0,Math.ceil((heavyCooldownUntil-Date.now())/1000)),profile:getResourceGovernorState().profile};
}

export function pauseDocumentWorkers(reason='GAME_MODE') {
  const paused=[];
  for(const [key,entry] of ACTIVE_CHILDREN){try{if(entry.kind==='enhancement'){entry.child.kill();paused.push({type:'document_enhancement',id:key,reason});continue}if(key!=='grobid-backfill'&&fs.existsSync(key)){const metadata=JSON.parse(fs.readFileSync(key,'utf8'));if(entry.kind==='report'){metadata.report_processing='QUEUED';metadata.report_paused_reason=reason;delete metadata.processing_started_at}else{metadata.rag_index_status='QUEUED';metadata.rag_paused_reason=reason}const temporary=`${key}.${process.pid}.tmp`;fs.writeFileSync(temporary,JSON.stringify(metadata,null,2)+'\n','utf8');fs.renameSync(temporary,key)}entry.child.kill();paused.push({type:`document_${entry.kind}`,id:key,reason})}catch{}}
  return {paused};
}


function walkReportJson(root=REPORT_ROOT,output=[]) {
  if(!fs.existsSync(root))return output;
  for(const entry of fs.readdirSync(root,{withFileTypes:true})){
    const full=path.join(root,entry.name);
    if(entry.isDirectory())walkReportJson(full,output);
    else if(entry.isFile()&&entry.name.endsWith('.json'))output.push(full);
  }
  return output;
}

function reportEnhancementDue(file) {
  try {
    const report=JSON.parse(fs.readFileSync(file,'utf8')),passages=Array.isArray(report.evidence_passages)?report.evidence_passages:[];
    if(!passages.length)return false;
    const coverage=report.passage_translation||{},source=String(report.source?.path||''),isPdf=path.extname(source).toLowerCase()==='.pdf';
    const translationsMissing=coverage.status!=='COMPLETE'||Number(coverage.translated_or_french||0)<passages.length;
    const frenchSummary=String(report.bilingual_content?.fr?.summary||''),englishSummary=String(report.bilingual_content?.en?.summary||'');
    const bilingualMissing=report.translation_status!=='COMPLETE'||!frenchSummary||!englishSummary||frenchSummary.trim().toLocaleLowerCase()===englishSummary.trim().toLocaleLowerCase();
    const pdfMissing=isPdf&&(!report.annotated_pdf?.path||!fs.existsSync(report.annotated_pdf.path));
    return translationsMissing||bilingualMissing||pdfMissing;
  } catch { return false; }
}

function launchReportEnhancement(file) {
  if(ENHANCEMENT_RUNNING.has(file)||!heavyAvailable('enhancement'))return false;
  const workloadId=`report-enhancement:${file}`,lease=requestHeavyWorkload({id:workloadId,type:'translation',label:path.basename(file),priority:RESOURCE_PRIORITIES.TRANSLATION,checkpoint:true});
  if(!lease.granted)return false;
  ENHANCEMENT_RUNNING.add(file);ENHANCEMENT_ATTEMPTED.add(file);heavyJob={kind:'enhancement',metaPath:file,startedAt:new Date().toISOString()};
  const child=spawn(PYTHON,[REPORT_ENHANCER,file],{windowsHide:true,stdio:'ignore'});ACTIVE_CHILDREN.set(file,{child,kind:'enhancement'});
  const release=()=>{ACTIVE_CHILDREN.delete(file);ENHANCEMENT_RUNNING.delete(file);releaseHeavyWorkload(workloadId);releaseHeavy('enhancement',file);setTimeout(()=>queuePendingReportEnhancements({limit:1}),HEAVY_COOLDOWN_MS+5_000).unref()};
  child.once('error',release);child.once('close',release);return true;
}

export function listReportEnhancementQueue({limit=200}={}) {
  const governor=getResourceGovernorState(),scheduler=governor.scheduler||{},overrides=scheduler.priority_overrides||{},activeId=scheduler.active?.id;
  return walkReportJson().filter(reportEnhancementDue).map(file=>{try{const report=JSON.parse(fs.readFileSync(file,'utf8')),id=`report-enhancement:`,override=overrides[id];return {id,type:'report_enhancement',label:report.source?.name||path.basename(file),status:activeId===id||ENHANCEMENT_RUNNING.has(file)?'RUNNING':'PENDING',priority:Number(override?.priority||RESOURCE_PRIORITIES.TRANSLATION),manual:Boolean(override),created_at:report.generated_at||null,updated_at:report.updated_at||null,error:null}}catch{return null}}).filter(Boolean).sort((a,b)=>b.priority-a.priority||String(a.created_at||'').localeCompare(String(b.created_at||''))).slice(0,Math.max(1,Math.min(Number(limit)||200,500)));
}

export function queuePendingReportEnhancements({limit=1}={}) {
  const scheduler=getResourceGovernorState().scheduler||{},overrides=scheduler.priority_overrides||{};
  const files=walkReportJson().filter(file=>reportEnhancementDue(file)&&!ENHANCEMENT_ATTEMPTED.has(file)).sort((a,b)=>Number(overrides[`report-enhancement:`]?.priority||RESOURCE_PRIORITIES.TRANSLATION)-Number(overrides[`report-enhancement:`]?.priority||RESOURCE_PRIORITIES.TRANSLATION));
  if(!files.length)return {launched:0,running:ENHANCEMENT_RUNNING.size,pending:0};
  if(scheduler.active||ENHANCEMENT_RUNNING.size||!heavyAvailable('enhancement'))return {launched:0,running:ENHANCEMENT_RUNNING.size,pending:files.length,waiting:true};
  const launched=launchReportEnhancement(files[0])?1:0;
  return {launched,running:ENHANCEMENT_RUNNING.size,pending:files.length,waiting:launched===0};
}

export function requestReportEnhancement(id) {
  const file=safeReportPath(id);
  if(!fs.existsSync(file))throw new Error('rapport introuvable');
  ENHANCEMENT_ATTEMPTED.delete(file);
  if(!reportEnhancementDue(file))return {queued:false,complete:true};
  return {queued:true,complete:false,started:launchReportEnhancement(file)};
}

export function startDocumentReportWatcher() {
  if (timer) return timer;
  setTimeout(() => queuePendingReports({limit:1}), 2_000).unref();
  setTimeout(() => queuePendingRagIndexes({limit:1}), 150_000).unref();
  setTimeout(() => launchGrobidBackfill(), 240_000).unref();
  setTimeout(() => queuePendingReportEnhancements({limit:1}), 300_000).unref();
  timer = setInterval(() => queuePendingReports({limit:1}), AUTO_REPORT_INTERVAL_MS);
  ragTimer = setInterval(() => queuePendingRagIndexes({limit:1}), AUTO_RAG_INTERVAL_MS);
  grobidTimer = setInterval(() => launchGrobidBackfill(), Math.max(600_000, Number(process.env.AIOS_GROBID_BACKFILL_INTERVAL_MS || 900_000)));
  enhancementTimer = setInterval(() => queuePendingReportEnhancements({limit:1}), Math.max(300_000, Number(process.env.AIOS_REPORT_ENHANCEMENT_INTERVAL_MS || 600_000)));
  timer.unref();
  ragTimer.unref();
  grobidTimer.unref();
  enhancementTimer.unref();
  return timer;
}

function safeReportPath(id, root=REPORT_ROOT) {
  let relative;
  try {
    relative = Buffer.from(String(id || ''), 'base64url').toString('utf8');
  } catch {
    throw new Error('identifiant de rapport invalide');
  }
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, relative);
  const relation = path.relative(resolvedRoot, target);
  if (!relation || relation.startsWith('..') || path.isAbsolute(relation) || !target.endsWith('.json')) {
    throw new Error('chemin de rapport invalide');
  }
  return target;
}

export function reportIdForJson(jsonPath, root=REPORT_ROOT) {
  const relation = path.relative(path.resolve(root), path.resolve(jsonPath));
  if (!relation || relation.startsWith('..') || path.isAbsolute(relation)) return '';
  return Buffer.from(relation, 'utf8').toString('base64url');
}

function learningPackForReport(report) {
  if (report.learning_pack?.quick_lesson) return report.learning_pack;
  const relevance=report.thesis_relevance||{}, passages=Array.isArray(report.evidence_passages)?report.evidence_passages:[];
  const concepts=(relevance.concepts||[]).map(String).filter(Boolean).slice(0,8), methodology=(relevance.methodology||[]).map(String).filter(Boolean).slice(0,6);
  const cards=passages.slice(0,10).map((item,index)=>({id:`card-${index+1}`,question:'Quel passage exact du document faut-il pouvoir restituer ou expliquer pour ce point ?',answer:String(item.quote||''),page:item.page??null,locator:item.page?`page ${item.page}`:'emplacement non paginé',passage_id:item.id||'',answer_status:item.verification_level||'VERIFIED_ROBOT',pedagogical_status:'INFERENCE',relevance:item.relevance||'Pertinence à examiner.'}));
  const questions=concepts.map(concept=>({question:`Comment le document mobilise-t-il « ${concept} » et quelle définition exacte faut-il retrouver dans la source ?`,status:'INFERENCE',expected_action:'Répondre avec un passage et sa page ; sinon signaler que la définition reste à localiser.'}));
  for(const link of (relevance.hypothesis_links||[]).slice(0,3))questions.push({question:`En quoi ce document peut-il soutenir, nuancer ou contredire ${link.hypothesis||'une hypothèse'} ?`,status:'INFERENCE',expected_action:'Distinguer le passage source, votre interprétation et un contre-exemple possible.'});
  if(methodology.length)questions.push({question:'Que peut-on reprendre de la méthode de ce document, et quelles limites empêchent un transfert direct à votre terrain ?',status:'INFERENCE',expected_action:'Comparer le terrain, la population, les matériaux et la méthode d’analyse.'});
  return {schema_version:'1.0',report_id:report.report_id||'',source_name:report.source?.name||'',status:'INFERENCE_PEDAGOGIQUE',warning:'Aide à apprendre : ne remplace ni la lecture du document, ni la validation humaine, ni la vérification des citations.',quick_lesson:{summary:report.summary?.text||'Résumé indisponible.',concepts,methodology,possible_thesis_uses:(relevance.thesis_uses||[]).map(String).filter(Boolean).slice(0,6)},reading_path:['Lire d’abord le résumé du rapport, puis vérifier dans le document les passages marqués par une page.','Formuler avec vos mots l’argument central sans regarder la réponse, puis comparer avec les passages exacts.','Distinguer explicitement SOURCE, INTERPRÉTATION et HYPOTHÈSE avant toute réutilisation dans la thèse.','Après lecture humaine, valider uniquement les passages réellement contrôlés dans l’atelier de preuves.'],evidence_flashcards:cards,doctoral_questions:questions.slice(0,10),teach_back:{prompt:'Expliquez ce document en trois minutes comme à un collègue : objet, argument, méthode, apport pour la thèse et limite principale.',self_check:['Ai-je distingué ce que dit l’auteur de ce que j’en déduis ?','Ai-je donné au moins une page ou un passage exact ?','Ai-je formulé une limite ou une objection ?','Ai-je expliqué l’usage possible sans prétendre que l’hypothèse est démontrée ?']}};
}

export function getDocumentReport(id, root=REPORT_ROOT) {
  const file = safeReportPath(id, root);
  if (!fs.existsSync(file)) throw new Error('rapport introuvable');
  const report=JSON.parse(fs.readFileSync(file, 'utf8'));
  report.learning_pack=learningPackForReport(report);
  return report;
}



export function resolveAnnotatedReportPdf(id, root=REPORT_ROOT) {
  const reportFile=safeReportPath(id,root);
  if(!fs.existsSync(reportFile))throw new Error('rapport introuvable');
  const report=JSON.parse(fs.readFileSync(reportFile,'utf8'));
  const annotated=report.annotated_pdf||{};
  if(!annotated.path)throw new Error('copie PDF surlignée absente : relancez l’analyse du document');
  const resolvedRoot=path.resolve(root),target=path.resolve(String(annotated.path));
  const relation=path.relative(resolvedRoot,target);
  if(!relation||relation.startsWith('..')||path.isAbsolute(relation)||path.extname(target).toLowerCase()!=='.pdf'||!fs.existsSync(target))throw new Error('copie PDF surlignée invalide');
  return {path:target,name:path.basename(target),status:annotated.status||'PARTIAL'};
}

export function setHumanDocumentVerification(id, input={}) {
  if (input.human_confirmation !== true) throw new Error('confirmation humaine explicite requise');
  const file = safeReportPath(id);
  if (!fs.existsSync(file)) throw new Error('rapport introuvable');
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (report.robot_verification?.status !== 'VERIFIED_ROBOT') throw new Error('la vérification robot doit être complète avant validation humaine');
  const available = new Set((report.evidence_passages || []).map(item => item.id));
  const confirmed = [...new Set((Array.isArray(input.confirmed_passage_ids) ? input.confirmed_passage_ids : []).map(String))].filter(value => available.has(value));
  if (!confirmed.length) throw new Error('confirmez au moins un passage après lecture');
  report.human_verification = {status:'VERIFIED_HUMAN', verified_at:new Date().toISOString(), verified_by:'Elyes Ben Khalifa', confirmed_passage_ids:confirmed, note:String(input.note || '').trim().slice(0,1200)};
  report.verification_level = 'VERIFIED_HUMAN';
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(report,null,2)+'\n','utf8'); fs.renameSync(temporary,file);
  const source = path.resolve(report.source?.path || '');
  for (const candidate of [source + '.meta.json', ...walkMetadata(REPORT_QUEUE_ROOT)]) {
    try { const value=JSON.parse(fs.readFileSync(candidate,'utf8')); if(path.resolve(value.source_path || candidate.slice(0,-10))!==source) continue; value.verification_level='VERIFIED_HUMAN'; value.human_verified_at=report.human_verification.verified_at; fs.writeFileSync(candidate,JSON.stringify(value,null,2)+'\n','utf8'); break; } catch {}
  }
  return report;
}
