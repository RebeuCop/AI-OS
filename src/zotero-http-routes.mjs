import fs from 'node:fs';
import path from 'node:path';
import {libraryIdForPath} from './portal-data.mjs';
import {createZoteroReadingNote, listZoteroReadingNotes} from './zotero-reading-notes.mjs';

const DEFAULT_STATUS_PATH = 'Z:\\AIOS\\07_MEMOIRE\\ZOTERO_SYNC\\status.json';
const DEFAULT_ANNOTATIONS_PATH = 'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER\\ZOTERO\\zotero-annotations.json';
const DEFAULT_SYNC_REQUEST_PATH = 'Z:\\AIOS\\07_MEMOIRE\\ZOTERO_SYNC\\sync-request.json';

function readJsonFile(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function isRoute(urlPath, suffix) {
  return urlPath === '/api/zotero/' + suffix || urlPath === '/voice-api/zotero/' + suffix;
}

export function createZoteroHttpHandler({
  reply,
  readJson,
  statusPath = process.env.AIOS_ZOTERO_STATUS_PATH || DEFAULT_STATUS_PATH,
  annotationsPath = process.env.AIOS_ZOTERO_ANNOTATIONS_PATH || DEFAULT_ANNOTATIONS_PATH,
  syncRequestPath = process.env.AIOS_ZOTERO_SYNC_REQUEST_PATH || DEFAULT_SYNC_REQUEST_PATH,
  libraryId = libraryIdForPath,
  createReadingNote = createZoteroReadingNote,
  listReadingNotes = listZoteroReadingNotes
} = {}) {
  if (typeof reply !== 'function' || typeof readJson !== 'function') {
    throw new Error('reply et readJson sont requis pour les routes Zotero');
  }

  return async function handleZoteroHttpRoute({req, res, url}) {
    if (req.method === 'GET' && isRoute(url.pathname, 'status')) {
      try {
        const status = readJsonFile(statusPath, {success:false, error:'Aucune synchronisation enregistrée.'});
        const annotations = readJsonFile(annotationsPath, {annotations:[]});
        reply(res, 200, {
          ...status,
          sync_pending: fs.existsSync(syncRequestPath),
          annotation_count: Array.isArray(annotations.annotations) ? annotations.annotations.length : 0
        });
      } catch (error) {
        reply(res, 500, {success:false, error:'État Zotero indisponible (' + error.message + ')'});
      }
      return true;
    }

    if (req.method === 'GET' && isRoute(url.pathname, 'annotations')) {
      try {
        const manifest = readJsonFile(annotationsPath, {version:1, documents:[], annotations:[]});
        const documents = Array.isArray(manifest.documents) ? manifest.documents.map((item) => {
          const documentPath = item.path;
          const publicItem = {...item};
          delete publicItem.path;
          return {...publicItem, library_id: documentPath ? libraryId(documentPath) : ''};
        }) : [];
        reply(res, 200, {
          success:true,
          generated_at:manifest.generated_at || null,
          documents,
          annotations:Array.isArray(manifest.annotations) ? manifest.annotations : []
        });
      } catch (error) {
        reply(res, 500, {success:false, error:'Annotations Zotero indisponibles (' + error.message + ')'});
      }
      return true;
    }

    if (req.method === 'GET' && isRoute(url.pathname, 'reading-notes')) {
      try { reply(res, 200, {success:true, ...listReadingNotes()}); }
      catch (error) { reply(res, 500, {success:false, error:error.message}); }
      return true;
    }

    if (req.method === 'POST' && isRoute(url.pathname, 'reading-note')) {
      try { reply(res, 201, createReadingNote(await readJson(req))); }
      catch (error) { reply(res, 400, {success:false, error:error.message}); }
      return true;
    }

    if (req.method === 'POST' && isRoute(url.pathname, 'sync')) {
      try {
        fs.mkdirSync(path.dirname(syncRequestPath), {recursive:true});
        fs.writeFileSync(syncRequestPath, JSON.stringify({requested_at:new Date().toISOString(), source:'bibliotheque'}, null, 2), 'utf8');
        reply(res, 202, {success:true, started:true, message:'Synchronisation Zotero demandée à la session utilisateur.'});
      } catch (error) {
        reply(res, 500, {success:false, error:'Synchronisation impossible (' + error.message + ')'});
      }
      return true;
    }

    return false;
  };
}
