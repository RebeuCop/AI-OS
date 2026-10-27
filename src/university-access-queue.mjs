import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE = 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\university-access-queue.json';
const ALLOWED_STATUS = new Set(['TO_RETRIEVE','OPENED','DOWNLOADED','STREAM_ONLY','SKIPPED']);

function clean(value, limit = 4000) {
  return String(value ?? '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return {version: 1, updated_at: '', items: {}}; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

function isoOrEmpty(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function importance(file) {
  const usefulness = Number.isFinite(Number(file.usefulness_percent)) ? Number(file.usefulness_percent) : 0;
  const priority = file.priority === 'high' ? 25 : file.priority === 'medium' ? 12 : 0;
  const hypotheses = Math.min(4, Array.isArray(file.linked_hypotheses) ? file.linked_hypotheses.length : 0) * 4;
  return Math.max(0, Math.min(100, Math.round(usefulness * .7 + priority + hypotheses)));
}

function catalogueUrl(file) {
  const query = clean(file.doi || file.name || file.title, 500);
  const base = 'https://primo.parisnanterre.fr/primo-explore/search';
  const params = new URLSearchParams({query: `any,contains,${query}`, tab: 'default_tab', search_scope: 'default_scope', vid: 'SCD', lang: 'fr_FR', sortby: 'rank'});
  return `${base}?${params}`;
}

function candidate(file) {
  return Boolean(file && file.virtual_reference && file.access_status === 'university_required' && file.reference_id);
}

export function createUniversityAccessQueue({libraryProvider, statePath = process.env.AIOS_UNIVERSITY_QUEUE_STATE || DEFAULT_STATE} = {}) {
  if (typeof libraryProvider !== 'function') throw new Error('libraryProvider requis');

  function state() {
    const current = readJson(statePath);
    current.version = 1;
    current.items = current.items && typeof current.items === 'object' ? current.items : {};
    return current;
  }

  function list() {
    const saved = state();
    const now = Date.now();
    const items = libraryProvider().files.filter(candidate).map(file => {
      const id = String(file.reference_id);
      const personal = saved.items[id] || {};
      const remindAt = isoOrEmpty(personal.remind_at);
      return {
        id,
        reference_id: id,
        library_id: file.id,
        title: clean(file.name || file.title, 700),
        authors: Array.isArray(file.authors) ? file.authors.map(item => clean(item, 240)).filter(Boolean).slice(0, 20) : [],
        year: clean(file.year, 8),
        doi: clean(file.doi, 300),
        source_url: clean(file.external_url || file.pdf_url, 2400),
        catalogue_url: catalogueUrl(file),
        priority: ['high','medium','low'].includes(file.priority) ? file.priority : 'medium',
        usefulness_percent: Number.isFinite(Number(file.usefulness_percent)) ? Number(file.usefulness_percent) : null,
        queue_score: importance(file),
        thesis_interest: clean(file.thesis_interest, 3000),
        linked_hypotheses: Array.isArray(file.linked_hypotheses) ? file.linked_hypotheses.slice(0, 4) : [],
        linked_concepts: Array.isArray(file.linked_concepts) ? file.linked_concepts.slice(0, 20) : [],
        status: ALLOWED_STATUS.has(personal.status) ? personal.status : 'TO_RETRIEVE',
        remind_at: remindAt,
        reminder_due: Boolean(remindAt && Date.parse(remindAt) <= now),
        note: clean(personal.note, 2000),
        first_seen_at: personal.first_seen_at || new Date().toISOString(),
        last_opened_at: personal.last_opened_at || '',
        updated_at: personal.updated_at || ''
      };
    });
    items.sort((a, b) => {
      if (a.reminder_due !== b.reminder_due) return a.reminder_due ? -1 : 1;
      if (a.status === 'SKIPPED' !== (b.status === 'SKIPPED')) return a.status === 'SKIPPED' ? 1 : -1;
      return b.queue_score - a.queue_score || a.title.localeCompare(b.title, 'fr');
    });
    let changed = false;
    for (const item of items) {
      if (saved.items[item.id]) continue;
      saved.items[item.id] = {status: 'TO_RETRIEVE', remind_at: '', note: '', first_seen_at: item.first_seen_at, updated_at: item.first_seen_at};
      changed = true;
    }
    if (changed) { saved.updated_at = new Date().toISOString(); writeJson(statePath, saved); }
    const active = items.filter(item => item.status !== 'SKIPPED');
    return {
      success: true,
      generated_at: new Date().toISOString(),
      catalogue_home: 'https://primo.parisnanterre.fr/primo-explore/search?lang=fr_FR&sortby=rank&vid=SCD',
      privacy: 'AIOS ne conserve aucun identifiant ni mot de passe universitaire.',
      summary: {
        total: items.length,
        pending: active.filter(item => ['TO_RETRIEVE','OPENED','DOWNLOADED'].includes(item.status)).length,
        due: active.filter(item => item.reminder_due).length,
        high_priority: active.filter(item => item.priority === 'high').length,
        stream_only: active.filter(item => item.status === 'STREAM_ONLY').length,
        skipped: items.filter(item => item.status === 'SKIPPED').length
      },
      items
    };
  }

  function update(input = {}) {
    const id = clean(input.id || input.reference_id, 500);
    if (!id) throw new Error('référence absente');
    const available = libraryProvider().files.some(file => candidate(file) && String(file.reference_id) === id);
    if (!available) throw new Error('référence universitaire introuvable ou déjà rattachée');
    const saved = state();
    const before = saved.items[id] || {first_seen_at: new Date().toISOString()};
    const status = input.status === undefined ? before.status || 'TO_RETRIEVE' : clean(input.status, 40).toUpperCase();
    if (!ALLOWED_STATUS.has(status)) throw new Error('statut invalide');
    const remindAt = input.remind_at === undefined ? before.remind_at || '' : isoOrEmpty(input.remind_at);
    if (input.remind_at && !remindAt) throw new Error('date de rappel invalide');
    saved.items[id] = {
      ...before,
      status,
      remind_at: remindAt,
      note: input.note === undefined ? before.note || '' : clean(input.note, 2000),
      last_opened_at: input.opened === true ? new Date().toISOString() : before.last_opened_at || '',
      updated_at: new Date().toISOString()
    };
    saved.updated_at = new Date().toISOString();
    writeJson(statePath, saved);
    return {success: true, item: list().items.find(item => item.id === id)};
  }

  return {list, update, statePath};
}

