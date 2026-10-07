import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.AIOS_PILOTAGE_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL';
const ARTICLES = path.join(ROOT, 'articles.json');
const TASKS = path.join(ROOT, 'tasks.json');
const ARTICLE_STATUSES = new Set(['a_lire','en_cours','lu','retenu','ecarte']);
const ACCESS_STATUSES = new Set(['open_access','metadata_only','university_required']);
const PRIORITIES = new Set(['high','medium','low']);
const TASK_STATUSES = new Set(['a_faire','en_cours','termine','archive']);
const PHASES = new Set(['lecture','cadre_theorique','methodologie','terrain','analyse','redaction','administratif','autre']);

function ensure() {
  fs.mkdirSync(ROOT, {recursive: true});
  for (const file of [ARTICLES, TASKS]) if (!fs.existsSync(file)) atomicWrite(file, []);
}

function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

function readArray(file) {
  ensure();
  try { const value = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(value) ? value : []; }
  catch { return []; }
}

function text(value, limit = 500) { return String(value || '').trim().slice(0, limit); }
function normalizeDoi(value) { return text(value, 300).toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '').replace(/^doi:\s*/, ''); }
function normalizeUrl(value) { try { const u = new URL(text(value, 1200)); u.hash = ''; return u.toString(); } catch { return ''; } }
function keyOf(value) {
  const doi = normalizeDoi(value.doi);
  if (doi) return `doi:${doi}`;
  const url = normalizeUrl(value.url);
  if (url) return `url:${url.toLowerCase()}`;
  return `title:${text(value.title, 500).toLowerCase().replace(/\s+/g, ' ')}`;
}
export function articleKeyFor(value) { return keyOf(value || {}); }
function id(prefix, key) { return `${prefix}-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 14)}`; }

function cleanArticle(input, source = 'manual') {
  const title = text(input.title, 600);
  const doi = normalizeDoi(input.doi);
  const url = normalizeUrl(input.url || (doi ? `https://doi.org/${doi}` : ''));
  if (!title && !doi && !url) throw new Error('titre, DOI ou URL obligatoire');
  const key = keyOf({title, doi, url});
  const status = ARTICLE_STATUSES.has(input.reading_status) ? input.reading_status : 'a_lire';
  const accessStatus = ACCESS_STATUSES.has(input.access_status) ? input.access_status : (input.paywalled || input.access_required ? 'university_required' : 'metadata_only');
  const articlePriority = PRIORITIES.has(input.priority) ? input.priority : 'medium';
  const pdfUrl = normalizeUrl(input.pdf_url || input.full_text_url || input.open_access_url);
  const yearValue = text(input.year, 8);
  return {
    id: id('article', key), key, title: title || doi || url,
    authors: Array.isArray(input.authors) ? input.authors.map(v => text(v, 180)).filter(Boolean).slice(0, 20) : [],
    year: /^\d{4}$/.test(yearValue) ? Number(yearValue) : null,
    published_at: text(input.published_at, 30) || null,
    doi: doi || null, url: url || null,
    source_type: text(input.source_type, 80) || 'article_candidate',
    source_origin: text(input.source_origin, 120) || source,
    evidence_status: ['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED'].includes(input.evidence_status) ? input.evidence_status : 'UNVERIFIED',
    thesis_interest: text(input.thesis_interest, 1500),
    summary: text(input.public_summary || input.summary, 2500),
    tags: Array.isArray(input.tags) ? [...new Set(input.tags.map(v => text(v, 80)).filter(Boolean))].slice(0, 20) : [],
    linked_hypotheses: Array.isArray(input.linked_hypotheses) ? [...new Set(input.linked_hypotheses.map(v => text(v,10).toUpperCase()).filter(v => /^H[1-4]$/.test(v)))].slice(0,4) : [],
    linked_concepts: Array.isArray(input.linked_concepts) ? [...new Set(input.linked_concepts.map(v => text(v,100)).filter(Boolean))].slice(0,20) : [],
    priority: articlePriority, access_status: accessStatus, pdf_url: pdfUrl || null, license: text(input.license,200) || null,
    reading_status: status,
    personal_notes: text(input.personal_notes, 6000),
    full_text: {downloaded: false, path: null, library_id: null, status: accessStatus, note: accessStatus === 'university_required' ? 'Accès universitaire requis ; aucun contournement automatique.' : 'Métadonnées enregistrées ; PDF libre recherché par la veille.'},
    added_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    read_at: status === 'lu' ? new Date().toISOString() : null,
    human_validation_required: true
  };
}

export function getPilotageState() {
  const priorityRank = {high:0,medium:1,low:2};
  const readingRank = {en_cours:0,a_lire:1,retenu:2,lu:3,ecarte:4};
  const articles = readArray(ARTICLES).sort((a,b) =>
    (readingRank[a.reading_status] ?? 9) - (readingRank[b.reading_status] ?? 9) ||
    (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1) ||
    String(b.added_at).localeCompare(String(a.added_at)));
  const tasks = readArray(TASKS).sort((a,b) => String(a.due_at || '9999').localeCompare(String(b.due_at || '9999')));
  return {
    articles, tasks,
    counts: {
      articles: articles.length,
      a_lire: articles.filter(a => a.reading_status === 'a_lire').length,
      lus: articles.filter(a => ['lu','retenu'].includes(a.reading_status)).length,
      tasks_open: tasks.filter(t => ['a_faire','en_cours'].includes(t.status)).length
    },
    calendar: {provider: 'Google Calendar', account: 'benkhalifa.elyes.doctorat@gmail.com', calendar_id: 'benkhalifa.elyes.doctorat@gmail.com', connected_via: 'Codex connector', automatic_write: false, confirmation_required: true},
    policy: {metadata_for_every_relevant_watch_item: true, automatic_fulltext_download: 'open_access_direct_pdf_only', paywall_bypass: false, human_validation_required: true}
  };
}

export function addArticles(input, source = 'manual') {
  const incoming = Array.isArray(input) ? input : [input];
  if (!incoming.length || incoming.length > 100) throw new Error('liste d articles invalide');
  const articles = readArray(ARTICLES); const byKey = new Map(articles.map(a => [a.key, a]));
  let added = 0, duplicates = 0, updated = 0;
  for (const raw of incoming) {
    const candidate = cleanArticle(raw, source);
    if (byKey.has(candidate.key)) {
      const current = byKey.get(candidate.key); const index = articles.findIndex(article => article.id === current.id);
      const priorityRank = {high:0,medium:1,low:2};
      const accessRank = {open_access:0,university_required:1,metadata_only:2};
      articles[index] = {
        ...current,
        title: candidate.title || current.title, authors: candidate.authors.length ? candidate.authors : current.authors,
        year: candidate.year || current.year, published_at: candidate.published_at || current.published_at,
        doi: candidate.doi || current.doi, url: candidate.url || current.url, source_type: candidate.source_type || current.source_type,
        evidence_status: candidate.evidence_status === 'UNVERIFIED' ? current.evidence_status : candidate.evidence_status,
        thesis_interest: candidate.thesis_interest || current.thesis_interest, summary: candidate.summary || current.summary,
        tags: [...new Set([...(current.tags || []),...candidate.tags])].slice(0,20),
        linked_hypotheses: candidate.linked_hypotheses.length ? candidate.linked_hypotheses : (current.linked_hypotheses || []),
        linked_concepts: candidate.linked_concepts.length ? candidate.linked_concepts : (current.linked_concepts || []),
        priority: (priorityRank[candidate.priority] ?? 1) < (priorityRank[current.priority] ?? 1) ? candidate.priority : (current.priority || candidate.priority),
        access_status: (accessRank[candidate.access_status] ?? 2) < (accessRank[current.access_status] ?? 2) ? candidate.access_status : (current.access_status || candidate.access_status),
        pdf_url: candidate.pdf_url || current.pdf_url, license: candidate.license || current.license,
        updated_at: new Date().toISOString()
      };
      byKey.set(candidate.key,articles[index]); duplicates++; updated++; continue;
    }
    articles.push(candidate); byKey.set(candidate.key, candidate); added++;
  }
  atomicWrite(ARTICLES, articles);
  return {success: true, added, updated, duplicates, total: articles.length};
}

export function applyArticleAcquisitions(input) {
  const results=Array.isArray(input) ? input : []; const articles=readArray(ARTICLES); let updated=0;
  const byKey=new Map(articles.map((article,index)=>[article.key,index]));
  for (const result of results) {
    const index=byKey.get(text(result.key,120)); if (index === undefined) continue;
    const current=articles[index];
    articles[index]={
      ...current,
      access_status: ACCESS_STATUSES.has(result.access_status) ? result.access_status : current.access_status,
      pdf_url: normalizeUrl(result.pdf_url) || current.pdf_url,
      priority: PRIORITIES.has(result.priority) ? result.priority : current.priority,
      full_text:{
        downloaded:result.downloaded === true,
        path:result.downloaded ? text(result.path,1800) : null,
        library_id:result.downloaded ? text(result.library_id,1800) : null,
        status:text(result.download_status,80) || current.full_text?.status || 'metadata_only',
        sha256:text(result.sha256,100) || null,
        note:text(result.download_note,1200) || current.full_text?.note || ''
      },
      updated_at:new Date().toISOString()
    };
    updated += 1;
  }
  atomicWrite(ARTICLES,articles); return {success:true,updated,total:articles.length};
}

export function updateArticle(input) {
  const articles = readArray(ARTICLES); const index = articles.findIndex(a => a.id === text(input.id, 100));
  if (index < 0) throw new Error('article introuvable');
  const current = articles[index];
  if (input.reading_status && !ARTICLE_STATUSES.has(input.reading_status)) throw new Error('statut de lecture invalide');
  const nextStatus = input.reading_status || current.reading_status;
  articles[index] = {
    ...current,
    reading_status: nextStatus,
    personal_notes: input.personal_notes === undefined ? current.personal_notes : text(input.personal_notes, 6000),
    tags: input.tags === undefined ? current.tags : [...new Set((Array.isArray(input.tags) ? input.tags : []).map(v => text(v,80)).filter(Boolean))].slice(0,20),
    updated_at: new Date().toISOString(),
    read_at: ['lu','retenu'].includes(nextStatus) ? (current.read_at || new Date().toISOString()) : null
  };
  atomicWrite(ARTICLES, articles); return articles[index];
}

function cleanTask(input) {
  const title = text(input.title, 500); if (!title) throw new Error('titre de tâche obligatoire');
  const phase = PHASES.has(input.phase) ? input.phase : 'autre';
  const due = text(input.due_at, 40);
  return {
    id: `task-${crypto.randomUUID()}`, title, description: text(input.description, 3000), phase,
    status: TASK_STATUSES.has(input.status) ? input.status : 'a_faire',
    priority: ['basse','normale','haute'].includes(input.priority) ? input.priority : 'normale',
    start_at: text(input.start_at,40) || null, due_at: due || null,
    calendar: {state: due ? 'draft_local' : 'not_requested', event_id: null, human_confirmation_required: true},
    created_at: new Date().toISOString(), updated_at: new Date().toISOString()
  };
}

export function createTask(input) { const tasks = readArray(TASKS); const task = cleanTask(input); tasks.push(task); atomicWrite(TASKS, tasks); return task; }
export function updateTask(input) {
  const tasks = readArray(TASKS); const index = tasks.findIndex(t => t.id === text(input.id,100)); if (index < 0) throw new Error('tâche introuvable');
  const current = tasks[index];
  if (input.status && !TASK_STATUSES.has(input.status)) throw new Error('statut de tâche invalide');
  tasks[index] = {...current,
    title: input.title === undefined ? current.title : text(input.title,500),
    description: input.description === undefined ? current.description : text(input.description,3000),
    phase: input.phase === undefined ? current.phase : (PHASES.has(input.phase) ? input.phase : current.phase),
    status: input.status || current.status,
    priority: input.priority || current.priority,
    start_at: input.start_at === undefined ? current.start_at : (text(input.start_at,40) || null),
    due_at: input.due_at === undefined ? current.due_at : (text(input.due_at,40) || null),
    updated_at: new Date().toISOString()
  };
  if (input.due_at !== undefined && tasks[index].due_at !== current.due_at) {
    const hasGoogleEvent = Boolean(current.calendar?.event_id);
    tasks[index].calendar = {...current.calendar,
      state: hasGoogleEvent ? 'change_pending' : (tasks[index].due_at ? 'draft_local' : 'not_requested'),
      human_confirmation_required: true
    };
  }
  if (input.calendar_request === true) {
    if (!tasks[index].due_at) throw new Error('date obligatoire avant proposition Google');
    tasks[index].calendar = {...tasks[index].calendar, state: 'proposed', human_confirmation_required: true};
  }
  atomicWrite(TASKS, tasks); return tasks[index];
}

export const PILOTAGE_FILES = {ROOT, ARTICLES, TASKS};
