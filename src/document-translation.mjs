import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import {RESOURCE_PRIORITIES,getResourceGovernorState,isHeavyWorkAllowed,registerPreemptedWorkloads,releaseHeavyWorkload,renewHeavyWorkload,requestHeavyWorkload,shouldYieldHeavyWorkload} from './resource-governor.mjs';
import { promisify } from 'node:util';
import { createPassageTranslator, looksFrench } from './passage-translation.mjs';
import { libraryIdForPath, resolveLibraryFile } from './portal-data.mjs';

const execFileAsync = promisify(execFile);

export const TRANSLATION_ROOT = process.env.AIOS_TRANSLATION_ROOT || 'Z:\\AIOS\\03_CORPUS\\04_TRADUCTIONS_AUTOMATIQUES';
const STATE_ROOT = path.join(TRANSLATION_ROOT, '.states');
const AUTO_QUEUE_FILE = path.join(TRANSLATION_ROOT, '.automatic-queue.json');
const AUTO_INTERVAL_MS = Math.max(300_000, Number(process.env.AIOS_TRANSLATION_AUTO_INTERVAL_MS || 900_000));
const AUTO_INITIAL_DELAY_MS = Math.max(10_000, Number(process.env.AIOS_TRANSLATION_AUTO_INITIAL_DELAY_MS || 10_000));
const AUTO_CHAIN_DELAY_MS = Math.max(5_000, Number(process.env.AIOS_TRANSLATION_AUTO_CHAIN_DELAY_MS || 10_000));
const AUTO_STALE_RUNNING_MS = Math.max(10 * 60_000, Number(process.env.AIOS_TRANSLATION_STALE_RUNNING_MS || 30 * 60_000));
let automaticWorker = null;
let automaticTimer = null;
let automaticContinuationTimer = null;

// La traduction integrale extrait le texte directement depuis le document
// source, independamment de l'index RAG (live-library-index.jsonl). Deux
// pipelines different par nature : le RAG retient des passages pour la
// recherche par similarite et peut etre partiel ou date ; une traduction
// qui en depend herite silencieusement de ce manque. Extraire a la demande
// garantit que la couverture de la traduction correspond au document reel,
// a la seule limite pres, assumee et signalee : une page scannee sans
// couche de texte (image pure, sans OCR) ne produit aucun texte ici, comme
// nulle part ailleurs dans AIOS.
const PYTHON = process.env.AIOS_PYTHON_EXE || 'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';
const EXTRACTOR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'scripts', 'extract-document-text.py');
const SUPPORTED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);
const CHUNK_MAX_CHARS = 1200;

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

function libraryItems(value) {
  if (Array.isArray(value)) return value;
  return Array.isArray(value?.files) ? value.files : [];
}

function parseJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function readAutomaticQueue() {
  try {
    const value = parseJsonFile(AUTO_QUEUE_FILE);
    return {...value, version:1, items:Array.isArray(value.items) ? value.items : []};
  } catch {
    return {version:1, updated_at:null, items:[]};
  }
}

function writeAutomaticQueue(queue) {
  queue.updated_at = new Date().toISOString();
  atomicJson(AUTO_QUEUE_FILE, queue);
  return queue;
}

export function recoverAutomaticTranslationQueue(options = {}) {
  const queue = readAutomaticQueue();
  const nowMs = Date.now();
  let recovered = 0;
  let retried = 0;
  for (const item of queue.items) {
    const startedMs = new Date(item.started_at || item.updated_at || 0).getTime();
    if (item.status === 'RUNNING' && !automaticWorker && (!Number.isFinite(startedMs) || nowMs - startedMs >= AUTO_STALE_RUNNING_MS)) {
      item.status = 'RETRY';
      item.error = 'Traduction interrompue détectée puis replacée automatiquement en file.';
      item.next_retry_at = new Date().toISOString();
      item.updated_at = item.next_retry_at;
      delete item.started_at;
      recovered += 1;
    } else if (options.retryFailed === true && item.status === 'FAILED') {
      item.status = 'RETRY';
      item.attempts = Math.min(Number(item.attempts || 0), 2);
      item.next_retry_at = new Date().toISOString();
      item.updated_at = item.next_retry_at;
      retried += 1;
    }
  }
  if (recovered || retried) writeAutomaticQueue(queue);
  return {recovered, retried, status:automaticQueueSummary(queue)};
}

function automaticQueueSummary(queue = readAutomaticQueue()) {
  const counts = {};
  for (const item of queue.items) counts[item.status] = Number(counts[item.status] || 0) + 1;
  return {
    enabled:process.env.AIOS_TRANSLATION_AUTO !== '0', running:Boolean(automaticWorker),
    total:queue.items.length, pending:Number(counts.PENDING || 0) + Number(counts.RETRY || 0),
    translated:Number(counts.TRANSLATED || 0) + Number(counts.ALREADY_TRANSLATED || 0),
    french:Number(counts.SKIPPED_FRENCH || 0), failed:Number(counts.FAILED || 0),
    current:queue.items.find(item => item.status === 'RUNNING') || null,
    counts, updated_at:queue.updated_at, interval_minutes:Math.round(AUTO_INTERVAL_MS / 60000),
    policy:'LOCAL_SEQUENTIAL_HIGH_PRIORITY'
  };
}

export function enqueueDocumentTranslation(libraryId, options = {}) {
  const id = String(libraryId || '').trim();
  if (!id) throw new Error('identifiant de bibliothèque absent');
  const source = resolveLibraryFile(id);
  if (isDerivedDocument(source)) return {queued:false, reason:'document_derive'};
  const extension = path.extname(source.name).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(extension)) return {queued:false, reason:'format_non_pris_en_charge'};
  const digest = sha256File(source.fullPath);
  const status = getDocumentTranslationStatus(id);
  if (status.status === 'COMPLETE') return {queued:false, reason:'deja_traduit', translation_library_id:status.translation_library_id};
  const queue = readAutomaticQueue();
  const existing = queue.items.find(item => item.source_sha256 === digest);
  if (existing) {
    if (['FAILED','RETRY'].includes(existing.status) && options.retry === true) {
      existing.status = 'PENDING'; existing.attempts = Math.min(Number(existing.attempts || 0), 2); existing.next_retry_at = null; existing.updated_at = new Date().toISOString();
      writeAutomaticQueue(queue);
    }
    return {queued:false, reason:'deja_en_file', item:existing};
  }
  const item = {library_id:id,source_sha256:digest,name:source.name,status:'PENDING',origin:String(options.origin || 'library').slice(0,80),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),attempts:0};
  queue.items.push(item); writeAutomaticQueue(queue);
  return {queued:true,item};
}

export function seedAutomaticTranslationQueue(listLibraryFn, options = {}) {
  const values = libraryItems(typeof listLibraryFn === 'function' ? listLibraryFn() : listLibraryFn);
  let queued = 0, ignored = 0;
  for (const item of values) {
    if (item.virtual_reference || item.translation_of_sha256 || item.document_role !== 'source') { ignored += 1; continue; }
    try { const result=enqueueDocumentTranslation(item.id,{origin:options.origin || 'automatic_inventory',retry:options.retryFailed === true}); if(result.queued)queued += 1; else ignored += 1; }
    catch { ignored += 1; }
  }
  return {queued,ignored,status:automaticQueueSummary()};
}

export function getAutomaticTranslationStatus() { recoverAutomaticTranslationQueue(); return automaticQueueSummary(); }

export function listAutomaticTranslationQueue() {
  recoverAutomaticTranslationQueue();
  const queue=readAutomaticQueue(),governor=getResourceGovernorState(),overrides=governor.scheduler?.priority_overrides||{};
  return queue.items.filter(item=>['PENDING','RETRY','RUNNING'].includes(item.status)).map(item=>{const resource_id=`translation:${item.source_sha256}`,override=overrides[resource_id];return {id:resource_id,domain_id:item.library_id,type:'translation',label:item.name,status:item.status,priority:Number(override?.priority||RESOURCE_PRIORITIES.TRANSLATION),manual:Boolean(override),created_at:item.created_at,updated_at:item.updated_at,attempts:Number(item.attempts||0),error:item.error||null}}).sort((a,b)=>b.priority-a.priority||String(a.created_at).localeCompare(String(b.created_at)));
}

function scheduleAutomaticTranslationContinuation(options = {}) {
  if (automaticContinuationTimer || process.env.AIOS_TRANSLATION_AUTO === '0') return;
  automaticContinuationTimer = setTimeout(async () => {
    automaticContinuationTimer = null;
    try {
      const outcome = await processAutomaticTranslationQueue(options);
      if (!outcome?.launched && ['resources_busy','game_mode'].includes(outcome?.reason) && automaticQueueSummary().pending > 0) scheduleAutomaticTranslationContinuation(options);
    } catch { scheduleAutomaticTranslationContinuation(options); }
  }, AUTO_CHAIN_DELAY_MS);
  automaticContinuationTimer.unref?.();
}

export async function processAutomaticTranslationQueue(options = {}) {
  if (automaticWorker) return automaticWorker;
  if (process.env.AIOS_TRANSLATION_AUTO === '0') return {launched:false,reason:'disabled',status:automaticQueueSummary()};
  if (!isHeavyWorkAllowed()) return {launched:false,reason:'game_mode',status:automaticQueueSummary()};
  if (typeof options.canRun === 'function' && !options.canRun()) return {launched:false,reason:'resources_busy',status:automaticQueueSummary()};
  recoverAutomaticTranslationQueue();
  const queue = readAutomaticQueue(); const nowMs = Date.now();
  const overrides=getResourceGovernorState().scheduler?.priority_overrides||{};
  const item = queue.items.filter(value => ['PENDING','RETRY'].includes(value.status) && (!value.next_retry_at || new Date(value.next_retry_at).getTime() <= nowMs)).sort((a,b)=>Number(overrides[`translation:${b.source_sha256}`]?.priority||RESOURCE_PRIORITIES.TRANSLATION)-Number(overrides[`translation:${a.source_sha256}`]?.priority||RESOURCE_PRIORITIES.TRANSLATION)||String(a.created_at).localeCompare(String(b.created_at)))[0];
  if (!item) return {launched:false,reason:'empty',status:automaticQueueSummary(queue)};
  item.status='RUNNING'; item.started_at=new Date().toISOString(); item.updated_at=item.started_at; writeAutomaticQueue(queue);
  automaticWorker = (async () => {
    try {
      const outcome = await translateLibraryDocument(item.library_id,{timeoutMs:Number(options.timeoutMs || 240000)});
      item.status = outcome.reused ? 'ALREADY_TRANSLATED' : 'TRANSLATED';
      item.translation_library_id = outcome.translation?.translation_library_id || '';
      item.finished_at = new Date().toISOString(); delete item.error; delete item.next_retry_at;
    } catch (error) {
      if (/déjà être en français/.test(String(error.message || ''))) {
        item.status='SKIPPED_FRENCH'; item.finished_at=new Date().toISOString(); delete item.error;
      } else if (/GAME_MODE_PAUSE/.test(String(error.message || ''))) {
        item.status='RETRY'; item.error='Traduction mise en pause par le Mode Jeu.'; item.next_retry_at=new Date().toISOString();
      } else if (/RESOURCE_(?:QUEUE_WAIT|PREEMPTED)/.test(String(error.message || ''))) {
        item.status='RETRY'; item.error='Traduction replacée dans la file : une rédaction ou une charge prioritaire utilise le GPU.'; item.next_retry_at=new Date().toISOString();
        registerPreemptedWorkloads([{type:'translation_queue',id:item.library_id,reason:'WRITING_PRIORITY'}]);
      } else {
        item.attempts=Number(item.attempts || 0)+1; item.error=String(error.message || error).slice(0,1000);
        item.status=item.attempts >= 3 ? 'FAILED' : 'RETRY';
        item.next_retry_at=item.status==='RETRY' ? new Date(Date.now()+6*60*60*1000).toISOString() : null;
      }
    } finally {
      item.updated_at=new Date().toISOString(); writeAutomaticQueue(queue); automaticWorker=null;
      if (automaticQueueSummary(queue).pending > 0) scheduleAutomaticTranslationContinuation(options);
    }
    return {launched:true,item,status:automaticQueueSummary(queue)};
  })();
  return automaticWorker;
}

export function startAutomaticTranslationWatcher(listLibraryFn, options = {}) {
  if (automaticTimer || process.env.AIOS_TRANSLATION_AUTO === '0') return automaticTimer;
  let inventorySeeded = false;
  const run = async () => {
    try {
      if (!inventorySeeded) {
        seedAutomaticTranslationQueue(listLibraryFn,{origin:'automatic_inventory'});
        inventorySeeded = true;
      }
      await processAutomaticTranslationQueue(options);
    } catch { /* une erreur de traduction ne doit jamais arrêter AIOS */ }
  };
  const initial = setTimeout(run, AUTO_INITIAL_DELAY_MS); initial.unref?.();
  automaticTimer = setInterval(run, AUTO_INTERVAL_MS); automaticTimer.unref?.();
  return automaticTimer;
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

function safeStem(name) {
  return path.basename(name, path.extname(name)).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-+/g, '-').slice(0, 120) || 'document';
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);
}

// Découpe le texte d'une page en segments traduisibles, sans chevauchement :
// contrairement a l'indexation RAG (pensee pour la recherche), la
// traduction doit couvrir chaque caractere du texte extrait une seule fois,
// dans l'ordre, pour ne rien dupliquer ni omettre a la jointure.
function splitIntoChunks(text, maximum = CHUNK_MAX_CHARS) {
  const value = String(text || '').trim();
  if (!value) return [];
  if (value.length <= maximum) return [value];
  const sentences = value.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [value];
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && (current.length + sentence.length) > maximum) {
      chunks.push(current.trim());
      current = '';
    }
    if (sentence.length > maximum) {
      // Phrase elle-meme trop longue (rare) : coupe brute pour ne pas
      // depasser la limite du traducteur, plutot que de la perdre.
      for (let offset = 0; offset < sentence.length; offset += maximum) {
        chunks.push(sentence.slice(offset, offset + maximum).trim());
      }
      continue;
    }
    current += sentence;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

async function extractPages(sourcePath) {
  const { stdout } = await execFileAsync(PYTHON, [EXTRACTOR, sourcePath], {
    windowsHide: true,
    maxBuffer: 1024 * 1024 * 64,
    timeout: Math.max(120000, Number(process.env.AIOS_DOCLING_TIMEOUT_SECONDS || 900000) + 30000),
    killSignal: 'SIGKILL',
  });
  const result = JSON.parse(stdout);
  if (!result.success) throw new Error('extraction du document impossible');
  return result;
}

function buildChunks(extraction) {
  const chunks = [];
  for (const page of extraction.pages) {
    const segments = splitIntoChunks(page.text);
    segments.forEach((segment, fragment) => {
      chunks.push({ id: `p${page.page ?? 0}-f${fragment}`, page: page.page ?? 0, fragment, text: segment });
    });
  }
  return chunks;
}

function normalizedNumbers(value){return String(value||'').match(/\b\d+(?:[.,]\d+)?\b/g)||[];}
export function assessTranslationReliability(state){
  const chunks=Array.isArray(state?.chunks)?state.chunks:[],total=chunks.length||1;
  const translated=chunks.filter(chunk=>String(chunk.translation||'').trim()).length;
  const completedRatio=Math.min(1,Number(state?.completed||0)/total),nonEmptyRatio=translated/total;
  const pageCount=Math.max(1,Number(state?.page_count||0)),missingPages=Array.isArray(state?.pages_without_text)?state.pages_without_text.length:0;
  const pageCoverage=Math.max(0,Math.min(1,(pageCount-missingPages)/pageCount));
  const translationText=chunks.map(chunk=>chunk.translation||'').join(' '),frenchDetected=translationText.length>=80&&looksFrench(translationText.slice(0,20000));
  let sourceNumbers=0,retainedNumbers=0,identical=0,ambiguities=0;
  for(const chunk of chunks){const original=String(chunk.text||'').trim(),translatedText=String(chunk.translation||'').trim(),numbers=normalizedNumbers(original),translatedNumberSet=new Set(normalizedNumbers(translatedText));sourceNumbers+=numbers.length;retainedNumbers+=numbers.filter(value=>translatedNumberSet.has(value)).length;if(original&&translatedText&&original.toLocaleLowerCase()===translatedText.toLocaleLowerCase())identical+=1;ambiguities+=Array.isArray(chunk.ambiguities)?chunk.ambiguities.length:0;}
  const numberRetention=sourceNumbers?retainedNumbers/sourceNumbers:1,identicalRatio=identical/total,ambiguityDensity=Math.min(1,ambiguities/total);
  const raw=30*pageCoverage+25*completedRatio+15*nonEmptyRatio+15*(frenchDetected?1:0)+10*numberRetention+5*(1-ambiguityDensity)-20*identicalRatio;
  const score=Math.max(0,Math.min(100,Math.round(raw))),status=score>=85?'HIGH':score>=70?'MEDIUM':score>=50?'LOW':'INSUFFICIENT';
  return{score,status,method:'DETERMINISTIC_V1',checked_at:new Date().toISOString(),human_validated:false,checks:{page_coverage:Number(pageCoverage.toFixed(3)),chunk_completion:Number(completedRatio.toFixed(3)),non_empty_translation:Number(nonEmptyRatio.toFixed(3)),french_detected:frenchDetected,number_retention:Number(numberRetention.toFixed(3)),identical_chunk_ratio:Number(identicalRatio.toFixed(3)),ambiguity_density:Number(ambiguityDensity.toFixed(3))}};
}
export function auditExistingTranslations(){
  fs.mkdirSync(STATE_ROOT,{recursive:true});const results=[];
  for(const entry of fs.readdirSync(STATE_ROOT,{withFileTypes:true})){if(!entry.isFile()||!entry.name.endsWith('.json'))continue;const statePath=path.join(STATE_ROOT,entry.name);try{const state=parseJsonFile(statePath);if(state.status!=='COMPLETE'||!state.output_path||!fs.existsSync(state.output_path)){results.push({state:entry.name,status:'SKIPPED'});continue;}const reliability=assessTranslationReliability(state);state.translation_reliability=reliability;atomicJson(statePath,state);const metaPath=`${state.output_path}.meta.json`;let metadata={};try{metadata=parseJsonFile(metaPath);}catch{}Object.assign(metadata,{translation_quality_score:reliability.score,translation_quality_status:reliability.status,translation_quality_method:reliability.method,translation_quality_checks:reliability.checks,translation_quality_checked_at:reliability.checked_at,translation_human_validated:false,human_review_required:true,citable:false});atomicJson(metaPath,metadata);results.push({state:entry.name,status:'AUDITED',score:reliability.score,reliability:reliability.status});}catch(error){results.push({state:entry.name,status:'ERROR',error:String(error.message||error)});}}
  return{success:results.every(item=>item.status!=='ERROR'),audited:results.filter(item=>item.status==='AUDITED').length,errors:results.filter(item=>item.status==='ERROR').length,results};
}
function renderHtml(state) {
  const pages = new Map();
  for (const chunk of state.chunks) {
    const key = chunk.page || 0;
    if (!pages.has(key)) pages.set(key, []);
    pages.get(key).push(chunk);
  }
  const content = [...pages.entries()].map(([page, chunks]) => `
    <section id="page-${page}">
      <h2>Page originale ${page || 'non repérée'}</h2>
      ${chunks.map(chunk => chunk.untranslated ? `<p data-chunk="${escapeHtml(chunk.id)}" class="non-traduit">[Passage non traduit automatiquement : consulter l’original, page ${escapeHtml(chunk.page || 'non repérée')}.]</p>` : `<p data-chunk="${escapeHtml(chunk.id)}">${escapeHtml(chunk.translation || '')}</p>`).join('\n')}
    </section>`).join('\n');
  const ambiguities = state.chunks.flatMap(chunk => (chunk.ambiguities || []).map(item => ({ ...item, page: chunk.page }))).slice(0, 200);
  const coverageNotice = state.pages_without_text?.length
    ? `<aside class="notice"><strong>Couverture partielle.</strong> ${state.pages_without_text.length} page(s) du document original n'ont produit aucun texte extractible (probablement des pages scannées sans reconnaissance de caractères) et ne figurent donc pas ci-dessous : ${escapeHtml(state.pages_without_text.join(', '))}.</aside>`
    : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(state.title_fr)}</title><style>body{font-family:Georgia,serif;max-width:900px;margin:0 auto;padding:32px;line-height:1.65;color:#18202b;background:#fbfaf7}header{border-bottom:2px solid #9e7b45;margin-bottom:32px}h1,h2{font-family:system-ui,sans-serif}h2{margin-top:38px;color:#38506b}p{text-align:justify}.notice{background:#fff3cd;border-left:5px solid #c99624;padding:16px;margin-bottom:24px}.meta{color:#52606d}a{color:#175ea8}@media(max-width:650px){body{padding:18px}}</style></head><body><header><p class="meta">AIOS · traduction automatique contrôlée · ${escapeHtml(state.model)}</p><h1>${escapeHtml(state.title_fr)}</h1><p>${escapeHtml(state.source_name)}</p></header><aside class="notice"><strong>Aide de lecture non citable.</strong> Cette traduction automatique ne remplace pas le document original. Toute citation, page et référence doit être vérifiée dans la source originale.</aside>${coverageNotice}${content}${ambiguities.length ? `<section><h2>Choix terminologiques à contrôler</h2><ul>${ambiguities.map(item => `<li>Page ${item.page}: <strong>${escapeHtml(item.term)}</strong> — ${escapeHtml(item.reason)}</li>`).join('')}</ul></section>` : ''}</body></html>`;
}

export function getDocumentTranslationStatus(libraryId) {
  const source = resolveLibraryFile(libraryId);
  const digest = sha256File(source.fullPath);
  const stateFile = path.join(STATE_ROOT, `${digest}.json`);
  if (!fs.existsSync(stateFile)) return { status: 'MISSING', source_sha256: digest };
  const state = parseJsonFile(stateFile);
  return { status: state.status, completed: state.completed, total: state.chunks?.length || 0, page_count: state.page_count || 0, pages_without_text: state.pages_without_text || [], extraction_engine: state.extraction_engine || 'legacy_unknown', extraction_quality: state.extraction_quality || null, source_sha256: digest, translation_library_id: state.translation_library_id || '', output_path: state.output_path || '', model: state.model || '', reliability:state.translation_reliability || null };
}

// Les rapports, PDF surlignés et traductions produits par AIOS sont des
// dérivés : les traduire doublonne une traduction de la source et fausse les
// compteurs (cas du 26/10 : un PDF surligné resté « en cours » cinq jours).
export function isDerivedDocument(source = {}) {
  const name = String(source.name || ''), full = String(source.fullPath || source.path || '').replace(/\//g, '\\');
  return /\.passages-surlignes\.pdf$/i.test(name) || /__fr_aios\.html$/i.test(name) ||
    /\\03_RAPPORTS_DOCUMENTAIRES\\|\\04_TRADUCTIONS_AUTOMATIQUES\\/i.test(full);
}

// Les tables des matières contiennent des points de conduite (« . . . . . ») ;
// le modèle local les répète sans fin et renvoie une réponse illisible, ce qui
// bloquait l'OCDE 2026 au segment 32 sur 972. On les réduit avant l'envoi
// uniquement ; le texte original du segment reste inchangé.
export function prepareTranslationText(text) {
  return String(text || '').replace(/(?:\s*\.){4,}\s*/g, ' … ').replace(/\s{2,}/g, ' ').trim();
}

// Échecs liés au contenu d'un segment (et non au moteur) : après trois
// tentatives, le segment est marqué non traduit au lieu de suspendre tout le
// document. Les pannes du moteur (HTTP, délai, arrêt) suspendent toujours.
const CONTENT_FAILURE = /illisible|traduction vide|sans le traduire/i;

export async function translateLibraryDocument(libraryId, options = {}) {
  if (!isHeavyWorkAllowed()) throw new Error('GAME_MODE_PAUSE');
  const source = resolveLibraryFile(libraryId);
  if (isDerivedDocument(source)) throw new Error('document dérivé (rapport, PDF surligné ou traduction) : seule la source originale est traduite');
  if (!SUPPORTED_EXTENSIONS.has(path.extname(source.name).toLowerCase())) throw new Error('la traduction intégrale est réservée aux formats pdf, docx, txt et md');
  const digest = sha256File(source.fullPath);
  const stateFile = path.join(STATE_ROOT, `${digest}.json`);
  fs.mkdirSync(TRANSLATION_ROOT, { recursive: true });
  fs.mkdirSync(STATE_ROOT, { recursive: true });
  let state;
  if (fs.existsSync(stateFile)) state = parseJsonFile(stateFile);
  else {
    const extraction = await extractPages(source.fullPath);
    const chunks = buildChunks(extraction);
    if (!chunks.length) throw new Error('aucun texte extractible de ce document (pages scannées sans OCR ?)');
    if (looksFrench(chunks.map(chunk => chunk.text).join(' ').slice(0, 10000))) throw new Error('ce document semble déjà être en français');
    const outputPath = path.join(TRANSLATION_ROOT, `${safeStem(source.name)}__fr_aios.html`);
    state = {
      version: 3, status: 'QUEUED', source_library_id: libraryId, source_path: source.fullPath, source_name: source.name,
      source_sha256: digest, title_fr: `${path.basename(source.name, path.extname(source.name))} — traduction française`,
      output_path: outputPath, completed: 0, model: '', created_at: new Date().toISOString(),
      page_count: extraction.page_count, pages_without_text: extraction.pages_without_text || [],
      extraction_engine: extraction.engine || 'legacy_unknown',
      extraction_quality: extraction.structure_stats || null,
      extraction_warnings: extraction.warnings || [],
      extraction_block_count: extraction.blocks?.length || 0,
      chunks,
    };
    atomicJson(stateFile, state);
  }
  if (state.status === 'COMPLETE' && fs.existsSync(state.output_path)) return { success: true, translation: state, reused: true };
  const workloadId=`translation:${digest}`,lease=requestHeavyWorkload({id:workloadId,type:'translation',label:source.name,priority:RESOURCE_PRIORITIES.TRANSLATION,checkpoint:true});
  if(!lease.granted)throw new Error('RESOURCE_QUEUE_WAIT');
  const translator = createPassageTranslator({ timeoutMs: Number(options.timeoutMs || 240000) });
  // Un second moteur évite qu'un document entier reste bloqué lorsque le
  // modèle principal répète ponctuellement le passage anglais. Le secours
  // n'est utilisé qu'après deux échecs du même segment, donc il ne multiplie
  // pas la charge GPU pendant le parcours normal.
  const fallbackTranslator = createPassageTranslator({
    model: process.env.AIOS_TRANSLATION_FALLBACK_MODEL || 'mistral-nemo:latest',
    timeoutMs: Number(options.timeoutMs || 240000),
  });
  state.status = 'RUNNING'; state.model = translator.config().model; state.started_at ||= new Date().toISOString(); delete state.error;
  atomicJson(stateFile, state);
  try {
    for (let index = Number(state.completed || 0); index < state.chunks.length; index += 1) {
      if (!isHeavyWorkAllowed()) throw new Error('GAME_MODE_PAUSE');
      const yieldState=shouldYieldHeavyWorkload(workloadId);if(yieldState.yield)throw new Error('RESOURCE_PREEMPTED');renewHeavyWorkload(workloadId);
      const chunk = state.chunks[index];
      let result;
      let lastError;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const selectedTranslator = attempt < 3 ? translator : fallbackTranslator;
          result = await selectedTranslator.translate({ text: prepareTranslationText(chunk.text), force: true });
          delete chunk.last_error;
          break;
        } catch (error) {
          lastError = error;
          chunk.last_error = error.message;
          chunk.attempts = Number(chunk.attempts || 0) + 1;
          state.updated_at = new Date().toISOString();
          atomicJson(stateFile, state);
          if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 2500));
        }
      }
      if (!result && CONTENT_FAILURE.test(String(lastError?.message || ''))) {
        chunk.translation = '';
        chunk.untranslated = true;
        chunk.ambiguities = [{ terme: 'passage non traduit', raison: `Trois tentatives, dont une avec le modèle de secours, ont échoué (${lastError.message}). Consulter le passage original, page ${chunk.page || 'non repérée'}.` }];
        state.completed = index + 1;
        state.untranslated_chunks = Number(state.untranslated_chunks || 0) + 1;
        state.updated_at = new Date().toISOString();
        atomicJson(stateFile, state);
        continue;
      }
      if (!result) throw lastError;
      chunk.translation = result.translation;
      chunk.ambiguities = result.ambiguities;
      chunk.model = result.model;
      chunk.translated_at = result.generated_at;
      state.completed = index + 1;
      state.updated_at = new Date().toISOString();
      atomicJson(stateFile, state);
    }
    const reliability=assessTranslationReliability({...state,status:'COMPLETE'});state.translation_reliability=reliability;
    fs.writeFileSync(state.output_path, renderHtml(state), 'utf8');
    const metadata = { document_role: 'working_document', document_type: 'traduction_automatique', status: 'PARTIAL', verification_level: 'MACHINE_TRANSLATION', language: 'fr', original_language: 'en', translation_status: 'COMPLETE', translation_of_library_id: libraryId, translation_of_sha256: digest, translation_model: state.model, source_path: source.fullPath, source_sha256: digest, generated_at: new Date().toISOString(), citable: false, human_review_required: true, pages_without_text: state.pages_without_text || [], extraction_engine: state.extraction_engine || 'legacy_unknown', extraction_quality: state.extraction_quality || null,translation_quality_score:reliability.score,translation_quality_status:reliability.status,translation_quality_method:reliability.method,translation_quality_checks:reliability.checks,translation_quality_checked_at:reliability.checked_at,translation_human_validated:false };
    atomicJson(`${state.output_path}.meta.json`, metadata);
    state.status = 'COMPLETE'; state.finished_at = new Date().toISOString(); state.translation_library_id = libraryIdForPath(state.output_path); state.output_sha256 = sha256File(state.output_path);
    atomicJson(stateFile, state);
    return { success: true, translation: state, reused: false };
  } catch (error) {
    state.status = 'PAUSED_ERROR'; state.error = error.message; state.updated_at = new Date().toISOString(); atomicJson(stateFile, state);
    throw error;
  } finally {
    releaseHeavyWorkload(workloadId);
  }
}

// Traduit tous les documents de bibliotheque juges en anglais et pas encore
// traduits (ou dont la traduction precedente a echoue). Sequentiel par
// construction : createPassageTranslator sollicite le meme modele Ollama
// que tout le reste d'AIOS, et OLLAMA_MAX_LOADED_MODELS=1 interdit le
// parallelisme reel de toute facon.
export async function translateAllEnglishDocuments(listLibraryFn, options = {}) {
  const { onItem, ...translateOptions } = options;
  // Le lot manuel ne doit parcourir que les sources scientifiques originales.
  // Les rapports, PDF surlignes, traductions et documents de travail sont des
  // derives : les re-traduire fausserait les compteurs et gaspillerait du calcul.
  const items = libraryItems(listLibraryFn()).filter(item =>
    !item.virtual_reference &&
    !item.translation_of_sha256 &&
    item.document_role === 'source' &&
    item.asset_kind === 'scientific_source'
  );
  const results = [];
  for (const item of items) {
    const extension = path.extname(item.name || item.title || '').toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(extension)) continue;
    if (item.translation_of_sha256) continue; // c'est déjà une traduction, pas un original
    try {
      const status = getDocumentTranslationStatus(item.id);
      if (status.status === 'COMPLETE') { const entry = { id: item.id, name: item.name, status: 'DEJA_TRADUIT' }; results.push(entry); if (onItem) onItem(entry); continue; }
    } catch { /* pas encore de statut, on continue */ }
    try {
      const outcome = await translateLibraryDocument(item.id, translateOptions);
      const entry = { id: item.id, name: item.name, status: outcome.reused ? 'DEJA_TRADUIT' : 'TRADUIT', pages_without_text: outcome.translation?.pages_without_text || [] };
      results.push(entry);
      if (onItem) onItem(entry);
    } catch (error) {
      const entry = /déjà être en français/.test(error.message)
        ? { id: item.id, name: item.name, status: 'DEJA_FRANCAIS' }
        : { id: item.id, name: item.name, status: 'ECHEC', error: error.message };
      results.push(entry);
      if (onItem) onItem(entry);
    }
  }
  return results;
}
