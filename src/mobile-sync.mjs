import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_ROOT = process.env.AIOS_MOBILE_SYNC_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\MOBILE_SYNC';
const ALLOWED_KINDS = new Set(['document', 'podcast']);

function clean(value, limit = 500) {
  return String(value ?? '').trim().slice(0, limit);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

function safeFilename(value, fallback) {
  const result = clean(value, 180)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return result || fallback;
}

function documentCatalog(libraryProvider) {
  const state = libraryProvider({limit: 5000});
  return (state.files || [])
    .filter(item => !item.virtual_reference)
    .map(item => ({
      key: `document:${item.id}`,
      kind: 'document',
      id: item.id,
      title: clean(item.name, 400) || 'Document',
      filename: safeFilename(item.name, 'document'),
      size: Number(item.size || 0),
      status: clean(item.status, 40) || 'UNVERIFIED',
      section: clean(item.section_label || item.section, 160),
      modified_at: clean(item.modified_at, 80),
      resources: [
        {
          kind: 'document',
          path: '/voice-api/library/file',
          query: {id: item.id, download: 1},
          filename: safeFilename(item.name, 'document')
        }
      ]
    }));
}

function podcastCatalog(podcastProvider) {
  const state = podcastProvider();
  return (state.episodes || [])
    .filter(item => item.status === 'completed')
    .map(item => {
      const title = clean(item.title, 400) || 'Podcast AIOS';
      return {
        key: `podcast:${item.id}`,
        kind: 'podcast',
        id: item.id,
        title,
        filename: safeFilename(`${title}.mp3`, 'podcast.mp3'),
        size: Number(item.audio_size || 0),
        status: clean(item.evidence_status, 40) || 'UNVERIFIED',
        section: 'Thesis Podcast',
        modified_at: clean(item.updated_at || item.created_at, 80),
        duration_seconds: Number(item.actual_duration_seconds || 0),
        resources: [
          {
            kind: 'podcast',
            path: '/voice-api/podcasts/file',
            query: {id: item.id, kind: 'audio', download: 1},
            filename: safeFilename(`${title}.mp3`, 'podcast.mp3')
          },
          {
            kind: 'transcript',
            path: '/voice-api/podcasts/file',
            query: {id: item.id, kind: 'transcript', download: 1},
            filename: safeFilename(`${title} - transcription.md`, 'transcription.md')
          }
        ]
      };
    });
}

export function createMobileSyncManager({
  root = DEFAULT_ROOT,
  libraryProvider,
  podcastProvider
} = {}) {
  if (typeof libraryProvider !== 'function') throw new Error('bibliothèque absente');
  if (typeof podcastProvider !== 'function') throw new Error('podcasts absents');
  const file = path.join(root, 'selection.json');

  function catalog({query = '', limit = 1000} = {}) {
    const needle = clean(query, 200).toLocaleLowerCase('fr');
    const safeLimit = Math.max(1, Math.min(Number(limit) || 1000, 5000));
    const items = [...documentCatalog(libraryProvider), ...podcastCatalog(podcastProvider)]
      .filter(item => !needle || `${item.title} ${item.section} ${item.status}`.toLocaleLowerCase('fr').includes(needle))
      .sort((a, b) => String(b.modified_at).localeCompare(String(a.modified_at)))
      .slice(0, safeLimit);
    return {generated_at: new Date().toISOString(), items};
  }

  function state() {
    const stored = readJson(file, {version: 1, selected: []});
    const live = new Map(catalog({limit: 5000}).items.map(item => [item.key, item]));
    const items = (Array.isArray(stored.selected) ? stored.selected : [])
      .map(item => live.get(clean(item.key, 900)))
      .filter(Boolean);
    const missing = Math.max(0, (stored.selected || []).length - items.length);
    return {
      version: 1,
      generated_at: new Date().toISOString(),
      updated_at: stored.updated_at || null,
      items,
      counts: {
        total: items.length,
        documents: items.filter(item => item.kind === 'document').length,
        podcasts: items.filter(item => item.kind === 'podcast').length,
        missing
      },
      policy: {
        explicit_download_only: true,
        originals_unchanged: true,
        secrets_in_manifest: false,
        private_tailnet_only: true
      }
    };
  }

  function update(input = {}) {
    if (input.human_confirmation !== true) throw new Error('confirmation humaine absente');
    const action = clean(input.action, 20);
    const kind = clean(input.kind, 30);
    const id = clean(input.id, 900);
    if (!['add', 'remove'].includes(action)) throw new Error('action invalide');
    if (!ALLOWED_KINDS.has(kind) || !id) throw new Error('ressource invalide');
    const key = `${kind}:${id}`;
    const live = new Map(catalog({limit: 5000}).items.map(item => [item.key, item]));
    if (action === 'add' && !live.has(key)) throw new Error('ressource introuvable ou non téléchargeable');
    const stored = readJson(file, {version: 1, selected: []});
    const selected = new Map((stored.selected || []).map(item => [clean(item.key, 900), item]));
    if (action === 'add') selected.set(key, {key, added_at: new Date().toISOString()});
    else selected.delete(key);
    atomicJson(file, {
      version: 1,
      updated_at: new Date().toISOString(),
      selected: [...selected.values()]
    });
    return {success: true, ...state()};
  }

  return {catalog, state, update};
}
