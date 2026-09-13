import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const LONG_TERM_MEMORY_PROJECTS = Object.freeze(['these', 'enseignement', 'anglais', 'personnel']);

function safeProject(value) {
  const project = String(value || '').trim().toLowerCase();
  if (!LONG_TERM_MEMORY_PROJECTS.includes(project)) throw new Error('cerveau mémoire invalide');
  return project;
}

function cleanText(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length < 3) throw new Error('souvenir trop court');
  if (text.length > 800) throw new Error('souvenir trop long (800 caractères maximum)');
  return text;
}

function requiresHumanConfirmation(value) {
  if (value !== true) throw new Error('confirmation humaine explicite requise');
}

function normalized(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function containsSensitiveResearchData(value) {
  const text = normalized(value);
  if (/\b(donnees brutes|verbatim brut|consentement signe|formulaire de consentement)\b/.test(text)) return true;
  const person = '(participant|enquete|enseignant interroge|eleve|parent interroge)';
  const identifier = '(nom|prenom|adresse|telephone|mail|email|contact|identite)';
  return new RegExp(`${person}.{0,60}${identifier}|${identifier}.{0,60}${person}`).test(text);
}

function emptyState(project) {
  return {version: 1, project, updated_at: null, items: [], trash: []};
}

function publicItem(item) {
  return {
    id: item.id,
    text: item.text,
    project: item.project,
    created_at: item.created_at,
    updated_at: item.updated_at,
    deleted_at: item.deleted_at || null,
    restored_at: item.restored_at || null,
    origin: item.origin || 'manual',
    explicit: true,
    probative: false,
    evidence_status: 'UNVERIFIED'
  };
}

export function createLongTermMemory({root, maxItems = 80, contextCharacters = 5000} = {}) {
  if (!root) throw new Error('long-term memory root is required');

  function fileFor(projectValue) {
    return path.join(root, safeProject(projectValue), 'memory.json');
  }

  function read(projectValue) {
    const project = safeProject(projectValue);
    try {
      const parsed = JSON.parse(fs.readFileSync(fileFor(project), 'utf8').replace(/^\uFEFF/, ''));
      return {
        ...emptyState(project),
        ...parsed,
        project,
        items: Array.isArray(parsed.items) ? parsed.items : [],
        trash: Array.isArray(parsed.trash) ? parsed.trash : []
      };
    } catch {
      return emptyState(project);
    }
  }

  function write(projectValue, state) {
    const project = safeProject(projectValue);
    const file = fileFor(project);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const next = {...state, version: 1, project, updated_at: new Date().toISOString()};
    const temporary = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(next, null, 2), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(temporary, file);
    return next;
  }

  function list(projectValue, {includeTrash = false} = {}) {
    const state = read(projectValue);
    return {
      success: true,
      project: state.project,
      isolation: 'strict_project',
      policy: 'explicit_only',
      items: state.items.map(publicItem),
      trash: includeTrash ? state.trash.map(publicItem) : [],
      count: state.items.length,
      trash_count: state.trash.length,
      max_items: maxItems,
      updated_at: state.updated_at
    };
  }

  function remember({project: projectValue, text: rawText, human_confirmation: confirmation, origin = 'manual'} = {}) {
    requiresHumanConfirmation(confirmation);
    const project = safeProject(projectValue);
    const text = cleanText(rawText);
    if (containsSensitiveResearchData(text)) throw new Error('donnée de terrain identifiable ou consentement refusé');
    const state = read(project);
    const duplicate = state.items.find(item => normalized(item.text) === normalized(text));
    if (duplicate) return {success: true, duplicate: true, item: publicItem(duplicate)};
    if (state.items.length >= maxItems) throw new Error(`limite de ${maxItems} souvenirs atteinte`);
    const now = new Date().toISOString();
    const item = {
      id: `mem-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      project,
      text,
      origin: String(origin || 'manual').slice(0, 40),
      created_at: now,
      updated_at: now
    };
    state.items.unshift(item);
    write(project, state);
    return {success: true, duplicate: false, item: publicItem(item)};
  }

  function update({project: projectValue, id, text: rawText, human_confirmation: confirmation} = {}) {
    requiresHumanConfirmation(confirmation);
    const project = safeProject(projectValue);
    const text = cleanText(rawText);
    if (containsSensitiveResearchData(text)) throw new Error('donnée de terrain identifiable ou consentement refusé');
    const state = read(project);
    const item = state.items.find(candidate => candidate.id === String(id || ''));
    if (!item) throw new Error('souvenir introuvable dans ce cerveau');
    item.text = text;
    item.updated_at = new Date().toISOString();
    write(project, state);
    return {success: true, item: publicItem(item)};
  }

  function forget({project: projectValue, id, all = false, confirmation} = {}) {
    const project = safeProject(projectValue);
    const state = read(project);
    const now = new Date().toISOString();
    if (all === true) {
      if (String(confirmation || '').trim().toUpperCase() !== 'CONFIRMER') throw new Error('confirmation CONFIRMER requise');
      const removed = state.items.map(item => ({...item, deleted_at: now}));
      state.trash.unshift(...removed);
      state.items = [];
      write(project, state);
      return {success: true, removed: removed.length, recoverable: true};
    }
    const index = state.items.findIndex(candidate => candidate.id === String(id || ''));
    if (index < 0) throw new Error('souvenir introuvable dans ce cerveau');
    const [item] = state.items.splice(index, 1);
    const deleted = {...item, deleted_at: now};
    state.trash.unshift(deleted);
    write(project, state);
    return {success: true, removed: 1, recoverable: true, item: publicItem(deleted)};
  }

  function restore({project: projectValue, id} = {}) {
    const project = safeProject(projectValue);
    const state = read(project);
    if (state.items.length >= maxItems) throw new Error(`limite de ${maxItems} souvenirs atteinte`);
    const index = state.trash.findIndex(candidate => candidate.id === String(id || ''));
    if (index < 0) throw new Error('souvenir supprimé introuvable dans ce cerveau');
    const [item] = state.trash.splice(index, 1);
    const restored = {...item, deleted_at: null, restored_at: new Date().toISOString(), updated_at: new Date().toISOString()};
    state.items.unshift(restored);
    write(project, state);
    return {success: true, item: publicItem(restored)};
  }

  function context(projectValue) {
    const state = read(projectValue);
    if (!state.items.length) return '';
    const heading = 'Souvenirs durables explicitement validés par Elyes (contexte privé non probatoire, jamais une source ni une preuve) :\n';
    let remaining = Math.max(0, contextCharacters - heading.length);
    const lines = [];
    for (const item of state.items) {
      const line = `- [${item.id}] ${item.text}`;
      if (line.length > remaining) break;
      lines.push(line);
      remaining -= line.length + 1;
    }
    return lines.length ? heading + lines.join('\n') : '';
  }

  return {list, remember, update, forget, restore, context, fileFor};
}
