import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {retrievePassages, ragContext} from './provenance-rag.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(HERE, 'agent-worker.mjs');
const DEFAULT_TASK_ROOT = 'Z:\\AIOS\\07_MEMOIRE\\TASKS';

function taskId() {
  return `TASK-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;
}

function selectRoles(text) {
  const normalized = text.toLowerCase();
  if (/(r[eé]vis|m[eé]moris|retenir|rappel actif|flashcard|quiz|interroge[- ]?moi|fais[- ]?moi r[eé]viser|aide[- ]?moi [aà] retenir|avec mes mots|teach[- ]?back|explique.*concept|comprendre.*hypoth[eè]se|hypoth[eè]se.*comprendre)/.test(normalized)) return ['doctoral_learning', 'source_verification'];
  const roles = ['academic_research', 'adversarial_research', 'source_verification'];
  if (/(citation|bibliograph|doi|auteur|référence|reference)/.test(normalized)) roles.push('bibliography');
  if (/(méthod|method|entretien|questionnaire|terrain|échantillon|echantillon)/.test(normalized)) roles.push('methodology');
  if (/(r[eé]dig|r[eé][eé]cri|reformul|[eé]criture|paragraphe|chapitre|transition|style|humanis)/.test(normalized)) roles.push('academic_writing');
  if (/(relecture|relis|corrig|critique.*texte|coh[eé]rence.*texte)/.test(normalized)) roles.push('thesis_review');
  return roles;
}

function appendEvent(root, project, event) {
  const month = new Date().toISOString().slice(0, 7);
  const directory = path.join(root, project, month);
  fs.mkdirSync(directory, {recursive: true});
  fs.appendFileSync(path.join(directory, 'events.jsonl'), `${JSON.stringify(event)}\n`, 'utf8');
}

function saveEnvelope(root, envelope) {
  const directory = path.join(root, 'ENVELOPES');
  fs.mkdirSync(directory, {recursive: true});
  fs.writeFileSync(path.join(directory, `${envelope.task_id}.json`), JSON.stringify(envelope, null, 2), 'utf8');
}

function runWorker(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER], {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
    const out = []; const err = [];
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`délai dépassé pour ${payload.role}`)); }, Number(payload.timeout_ms || 180000) + 5000);
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => err.push(chunk));
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(Buffer.concat(err).toString('utf8') || `worker ${payload.role} code ${code}`));
      try { resolve(JSON.parse(Buffer.concat(out).toString('utf8'))); }
      catch { reject(new Error(`sortie JSON invalide pour ${payload.role}`)); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

export async function orchestrateThesisTask({prompt, endpoint, model, timeout_ms = 180000, knowledge = '', taskRoot = process.env.AIOS_TASK_ROOT || DEFAULT_TASK_ROOT, dryRun = process.env.AIOS_ORCHESTRATOR_DRY_RUN === '1'}) {
  const started_at = new Date().toISOString();
  const envelope = {task_id: taskId(), project: 'these', request: String(prompt).slice(0, 7000), started_at, status: 'RUNNING', roles: selectRoles(prompt), reports: [], evidence_status: 'UNVERIFIED', provenance: [], warnings: ['Un consensus de modèles ne constitue jamais une preuve.', 'Un passage RAG pertinent reste UNVERIFIED jusqu’à une vérification documentaire distincte.']};
  appendEvent(taskRoot, 'these', {type: 'TASK_CREATED', task_id: envelope.task_id, at: started_at, roles: envelope.roles});
  saveEnvelope(taskRoot, envelope);
  let retrieval = null;
  if (!dryRun) {
    try {
      retrieval = await retrievePassages(envelope.request, {endpoint, limit: 5});
      envelope.retrieval = retrieval;
      appendEvent(taskRoot, 'these', {type: 'RAG_RETRIEVED', task_id: envelope.task_id, at: new Date().toISOString(), chunks: retrieval.results.map(item => item.chunk_id), method: retrieval.method, status: 'UNVERIFIED'});
      saveEnvelope(taskRoot, envelope);
    } catch (error) {
      envelope.warnings.push(`RAG indisponible : ${error.message}`);
    }
  }
  const basePrompt = `${envelope.request}\n\nContexte de travail non probatoire :\n${String(knowledge || '').slice(0, 12000)}${retrieval ? ragContext(retrieval) : ''}`;
  for (const role of envelope.roles) {
    try {
      const report = await runWorker({role, prompt: basePrompt, endpoint, model, timeout_ms, dry_run: dryRun});
      envelope.reports.push(report);
      appendEvent(taskRoot, 'these', {type: 'ROLE_COMPLETED', task_id: envelope.task_id, role, at: new Date().toISOString(), status: report.status});
    } catch (error) {
      const report = {role, status: 'UNVERIFIED', content: `Processus indisponible : ${error.message}`, sources: [], missing: ['Rapport absent.']};
      envelope.reports.push(report);
      appendEvent(taskRoot, 'these', {type: 'ROLE_FAILED', task_id: envelope.task_id, role, at: new Date().toISOString(), error: error.message});
    }
  }
  const director = await runWorker({role: 'thesis_director', prompt: envelope.request, reports: envelope.reports, endpoint, model, timeout_ms, dry_run: dryRun});
  envelope.status = 'COMPLETED';
  envelope.completed_at = new Date().toISOString();
  envelope.director = director;
  saveEnvelope(taskRoot, envelope);
  appendEvent(taskRoot, 'these', {type: 'TASK_COMPLETED', task_id: envelope.task_id, at: envelope.completed_at, evidence_status: envelope.evidence_status});
  const footer = `\n\n— Directeur AIOS · ${envelope.task_id}\nAgents consultés : ${envelope.roles.join(', ')}\nStatut probatoire : UNVERIFIED — aucune source n’est déclarée VERIFIED sans passage identifiable contrôlé.`;
  return {answer: director.content + footer, envelope};
}
