import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

export const REPORT_ROOT = 'Z:\\AIOS\\03_CORPUS\\03_RAPPORTS_DOCUMENTAIRES';
export const REPORT_QUEUE_ROOT = 'Z:\\AIOS\\03_CORPUS\\02_FILE_ANALYSE';
const INTAKE_ROOT = 'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER';
const PYTHON = 'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';
const WORKER = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\scripts\\document-report-worker.py';
const RAG_WORKER = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\scripts\\upsert-library-rag.py';
const LIVE_RAG_MANIFEST = 'Z:\\AIOS\\07_MEMOIRE\\RAG\\live-library-index.manifest.json';
const RUNNING = new Set();
const RAG_RUNNING = new Set();
const MAX_CONCURRENCY = 1;
const HEAVY_COOLDOWN_MS = Math.max(30_000, Number(process.env.AIOS_DOCUMENT_COOLDOWN_MS || 120_000));
const AUTO_REPORT_INTERVAL_MS = Math.max(180_000, Number(process.env.AIOS_DOCUMENT_REPORT_INTERVAL_MS || 300_000));
const AUTO_RAG_INTERVAL_MS = Math.max(240_000, Number(process.env.AIOS_DOCUMENT_RAG_INTERVAL_MS || 420_000));
let heavyJob = null;
let heavyCooldownUntil = 0;
let timer = null;
let ragTimer = null;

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

function heavyAvailable(kind) { return !heavyJob && Date.now() >= heavyCooldownUntil; }
function releaseHeavy(kind, metaPath) {
  if (heavyJob?.kind === kind && heavyJob?.metaPath === metaPath) heavyJob = null;
  heavyCooldownUntil = Date.now() + HEAVY_COOLDOWN_MS;
}

function launch(metaPath) {
  if (RUNNING.has(metaPath) || RUNNING.size >= MAX_CONCURRENCY || !heavyAvailable('report')) return false;
  RUNNING.add(metaPath);
  heavyJob = {kind:'report', metaPath, startedAt:new Date().toISOString()};
  const child = spawn(PYTHON, [WORKER, metaPath], {windowsHide:true, stdio:'ignore'});
  const release = () => {
    RUNNING.delete(metaPath);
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
  RAG_RUNNING.add(metaPath);
  heavyJob = {kind:'rag', metaPath, startedAt:new Date().toISOString()};
  const child = spawn(PYTHON, [RAG_WORKER, metaPath], {windowsHide:true, stdio:'ignore'});
  const release = () => { RAG_RUNNING.delete(metaPath); releaseHeavy('rag', metaPath); /* reprise par la minuterie périodique */ };
  child.once('error', release); child.once('close', release); return true;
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
  const metadata = [...walkMetadata(INTAKE_ROOT), ...walkMetadata(REPORT_QUEUE_ROOT)];
  for (const metaPath of metadata) {
    if (launched >= capacity) break;
    if (isDue(metaPath) && launch(metaPath)) launched += 1;
  }
  return {launched, running:RUNNING.size, pending:metadata.filter(isDue).length};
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

export function startDocumentReportWatcher() {
  if (timer) return timer;
  setTimeout(() => queuePendingReports({limit:1}), 30_000).unref();
  setTimeout(() => queuePendingRagIndexes({limit:1}), 150_000).unref();
  timer = setInterval(() => queuePendingReports({limit:1}), AUTO_REPORT_INTERVAL_MS);
  ragTimer = setInterval(() => queuePendingRagIndexes({limit:1}), AUTO_RAG_INTERVAL_MS);
  timer.unref();
  ragTimer.unref();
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

export function getDocumentReport(id, root=REPORT_ROOT) {
  const file = safeReportPath(id, root);
  if (!fs.existsSync(file)) throw new Error('rapport introuvable');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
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
