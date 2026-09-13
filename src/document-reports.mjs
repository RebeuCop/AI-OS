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
    if (metadata.report_processing !== 'COMPLETE') return true;
    if (metadata.report_schema_version !== '3.0') return true;
    return fs.statSync(source).mtimeMs > new Date(metadata.processed_at || 0).getTime();
  } catch {
    return false;
  }
}

function launch(metaPath) {
  if (RUNNING.has(metaPath) || RUNNING.size >= MAX_CONCURRENCY) return false;
  RUNNING.add(metaPath);
  const child = spawn(PYTHON, [WORKER, metaPath], {windowsHide:true, stdio:'ignore'});
  const release = () => {
    RUNNING.delete(metaPath);
    setTimeout(() => queuePendingReports({limit:MAX_CONCURRENCY}), 700).unref();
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
  if (RAG_RUNNING.has(metaPath) || RAG_RUNNING.size >= MAX_CONCURRENCY) return false;
  RAG_RUNNING.add(metaPath);
  const child = spawn(PYTHON, [RAG_WORKER, metaPath], {windowsHide:true, stdio:'ignore'});
  const release = () => { RAG_RUNNING.delete(metaPath); setTimeout(() => queuePendingRagIndexes({limit:1}), 700).unref(); };
  child.once('error', release); child.once('close', release); return true;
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
    manifest
  };
}

export function startDocumentReportWatcher() {
  if (timer) return timer;
  setTimeout(() => queuePendingReports(), 1200).unref();
  setTimeout(() => queuePendingRagIndexes(), 3500).unref();
  timer = setInterval(() => queuePendingReports(), 60 * 1000);
  ragTimer = setInterval(() => queuePendingRagIndexes(), 20 * 1000);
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
