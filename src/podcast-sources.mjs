import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {libraryIdForPath, listLibrary, resolveLibraryFile} from './portal-data.mjs';
import {retrievePassages} from './provenance-rag.mjs';
import {getDocumentReport} from './document-reports.mjs';

const execFileAsync = promisify(execFile);
const PYTHON = process.env.AIOS_PYTHON || 'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';
const EXTRACTOR = new URL('../scripts/extract-podcast-source.py', import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, value => value.slice(1));

function clean(value, limit = 2000) { return String(value ?? '').trim().slice(0, limit); }
function cappedStatus(value, hasPassage) {
  if (!hasPassage) return value === 'CONTRADICTED' ? 'CONTRADICTED' : value === 'VERIFIED' ? 'PARTIAL' : (value || 'UNVERIFIED');
  return ['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED'].includes(value) ? value : 'UNVERIFIED';
}

function words(value) {
  return new Set(String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]{3,}/g) || []);
}
function relevance(passage, queryWords) {
  const haystack = String(passage || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let score = 0;
  for (const word of queryWords) if (haystack.includes(word)) score += 1;
  return score;
}
function selectPassages(passages, topic, limit = 16) {
  const queryWords = words(topic);
  const ranked = passages.map((item, index) => ({...item, _index:index, _score:relevance(item.passage, queryWords)}));
  const selected = [];
  const selectedIndexes = new Set();
  const pages = new Map();
  for (const item of ranked) {
    const page = item.locator?.page;
    if (page === undefined || page === null) continue;
    const current = pages.get(page);
    if (!current || item._score > current._score) pages.set(page, item);
  }
  for (const item of [...pages.values()].sort((a,b) => Number(a.locator.page) - Number(b.locator.page))) {
    if (selected.length >= limit) break;
    selected.push(item); selectedIndexes.add(item._index);
  }
  for (const item of [...ranked].sort((a,b) => b._score - a._score || a._index - b._index)) {
    if (selected.length >= limit) break;
    if (selectedIndexes.has(item._index)) continue;
    selected.push(item); selectedIndexes.add(item._index);
  }
  return selected.sort((a,b) => a._index - b._index).map(({_index,_score,...item}) => item);
}
function capSelectedSources(sources, selectedItems, limit = 30) {
  if (!selectedItems.length) return sources.slice(0, limit);
  const selected = [];
  const used = new Set();
  for (const item of selectedItems) {
    const index = sources.findIndex((source, position) => !used.has(position) && source.library_id === item.id && source.passage);
    if (index < 0) continue;
    selected.push(sources[index]); used.add(index);
  }
  for (let index = 0; index < sources.length && selected.length < limit; index += 1) {
    if (used.has(index)) continue;
    selected.push(sources[index]); used.add(index);
  }
  return selected;
}
async function extractDocument(file) {
  const {stdout} = await execFileAsync(PYTHON, [EXTRACTOR, file], {timeout:120000, windowsHide:true, maxBuffer:12*1024*1024});
  return JSON.parse(String(stdout).replace(/^\uFEFF/, ''));
}
function reportContext(item, reportLoader) {
  if (!item.report_id) return null;
  try {
    const report = reportLoader(item.report_id);
    return {
      library_id:item.id, report_id:item.report_id, status:'INFERENCE',
      summary:clean(report.summary?.text, 5000),
      concepts:Array.isArray(report.thesis_relevance?.concepts) ? report.thesis_relevance.concepts.map(value => clean(value, 300)).filter(Boolean).slice(0, 12) : [],
      methodology:Array.isArray(report.thesis_relevance?.methodology) ? report.thesis_relevance.methodology.map(value => clean(value, 500)).filter(Boolean).slice(0, 8) : [],
      hypothesis_links:Array.isArray(report.thesis_relevance?.hypothesis_links) ? report.thesis_relevance.hypothesis_links.slice(0, 8) : [],
      note:'Synthèse et liens produits par le rapport AIOS : INFERENCE, jamais preuve documentaire.'
    };
  } catch { return null; }
}

export async function resolvePodcastSources(input, options = {}) {
  const {
    endpoint = 'http://127.0.0.1:11434/api/chat', libraryProvider = listLibrary,
    fileResolver = resolveLibraryFile, libraryIdResolver = libraryIdForPath,
    passageRetriever = retrievePassages, extractor = extractDocument, reportLoader = getDocumentReport
  } = options;
  if (input.source_mode === 'none') return {mode:'none', sources:[], warnings:['Aucune source documentaire sélectionnée.']};
  const library = libraryProvider();
  const selectedItems = input.source_mode === 'selected'
    ? input.selected_source_ids.map(id => library.files.find(item => item.id === id)).filter(Boolean)
    : [];
  if (input.source_mode === 'selected' && selectedItems.length !== input.selected_source_ids.length) throw new Error('un ou plusieurs documents sélectionnés sont introuvables');
  const sourcePaths = [];
  for (const item of selectedItems) {
    if (item.virtual_reference) continue;
    try { sourcePaths.push(fileResolver(item.id).fullPath); } catch {}
  }
  const retrieval = await passageRetriever(input.topic, {
    endpoint, limit: input.source_mode === 'selected' ? Math.max(12, selectedItems.length * 4) : 20,
    sourcePaths: input.source_mode === 'selected' ? sourcePaths : []
  });
  const sources = retrieval.results.map((item, index) => {
    const metadata = item.bibliographic_metadata || {};
    const libraryId = libraryIdResolver(item.source_path || '');
    const libraryItem = library.files.find(candidate => candidate.id === libraryId);
    return {
      source_id: `RAG-${index + 1}`, chunk_id: clean(item.chunk_id, 240), document_id: clean(item.document_id, 240),
      library_id: libraryId, document: path.basename(clean(item.source_path, 1800)),
      title: clean(metadata.title, 500) || path.basename(clean(item.source_path, 1800)),
      authors: Array.isArray(metadata.authors) ? metadata.authors.map(value => clean(value, 300)).slice(0, 20) : [],
      year: clean(metadata.year, 12), doi: clean(metadata.doi, 300), locator: item.locator || {},
      passage: clean(item.passage, 2400), passage_sha256: clean(item.passage_sha256, 128),
      document_sha256: clean(item.document_sha256, 128), status: cappedStatus(item.status, Boolean(item.passage)),
      source_identity_status: clean(item.source_identity_status, 40) || 'UNVERIFIED',
      linked_concepts:Array.isArray(libraryItem?.linked_concepts)?libraryItem.linked_concepts.slice(0,20):[],
      linked_hypotheses:Array.isArray(libraryItem?.linked_hypotheses)?libraryItem.linked_hypotheses.slice(0,10):[],
      document_url: libraryId ? `/lecteur-document?id=${encodeURIComponent(libraryId)}` : ''
    };
  });
  const representedIds = new Set(sources.map(source => source.library_id).filter(Boolean));
  const passageKeys = new Set(sources.map(source => clean(source.passage_sha256,128) || `${source.library_id}|${source.locator?.page || ''}|${clean(source.passage,500)}`));
  const warnings = [...(retrieval.warnings || [])];
  for (const item of selectedItems) {
    if (item.virtual_reference) {
      if (!representedIds.has(item.id)) warnings.push(`${item.name} : texte intégral local indisponible; la référence seule ne sera pas utilisée comme contenu.`);
      continue;
    }
    try {
      const file = fileResolver(item.id).fullPath;
      const extracted = await extractor(file);
      const perDocumentLimit = Math.max(1, Math.min(24, Math.floor(40 / Math.max(1, selectedItems.length))));
      const selected = selectPassages(Array.isArray(extracted.passages) ? extracted.passages : [], input.topic, perDocumentLimit);
      let added = 0;
      for (const passage of selected) {
        const key = clean(passage.passage_sha256,128) || `${item.id}|${passage.locator?.page || ''}|${clean(passage.passage,500)}`;
        if (passageKeys.has(key)) continue;
        passageKeys.add(key);
        sources.push({
          source_id:`DOC-${sources.length + 1}`, library_id:item.id, document:item.name, title:item.name,
          authors:item.authors || [], year:item.year || '', doi:item.doi || '', locator:passage.locator || {},
          passage:clean(passage.passage, 2400), passage_sha256:clean(passage.passage_sha256, 128),
          document_sha256:clean(extracted.document_sha256, 128), status:'PARTIAL',
          source_identity_status:item.source_identity_status || 'UNVERIFIED', provenance:'local_on_demand_extraction',
          linked_concepts:Array.isArray(item.linked_concepts)?item.linked_concepts.slice(0,20):[],
          linked_hypotheses:Array.isArray(item.linked_hypotheses)?item.linked_hypotheses.slice(0,10):[],
          document_url:`/lecteur-document?id=${encodeURIComponent(item.id)}${passage.locator?.page ? `&page=${encodeURIComponent(passage.locator.page)}` : ''}`
        });
        added += 1;
      }
      if (!selected.length) warnings.push(`${item.name} : aucun texte exploitable n’a pu être extrait.`);
      else if (added) warnings.push(`${item.name} : ${added} passage(s) complémentaire(s) extrait(s) localement pour couvrir le document au-delà des seuls résultats RAG.`);
      else warnings.push(`${item.name} : couverture locale vérifiée; les passages supplémentaires étaient déjà représentés dans le RAG.`);
      if (added) representedIds.add(item.id);
    } catch (error) {
      warnings.push(`${item.name} : extraction locale impossible (${clean(error.message, 300)}).`);
    }
  }
  const finalSources = input.source_mode === 'selected' ? capSelectedSources(sources, selectedItems, 40) : sources.slice(0, 30);
  const contextItems = input.source_mode === 'selected' ? selectedItems : [...representedIds].map(id => library.files.find(item => item.id === id)).filter(Boolean);
  const report_contexts = contextItems.map(item => reportContext(item, reportLoader)).filter(Boolean);
  const selected_coverage = selectedItems.map(item => ({library_id:item.id, document:item.name, passage_count:finalSources.filter(source => source.library_id === item.id && source.passage).length}));
  return {
    mode: input.source_mode, retrieval_method: retrieval.method, retrieval_is_evidence: false,
    sources: finalSources,
    report_contexts, selected_coverage,
    warnings: [...warnings, 'Les documents sources restent locaux. Seuls les passages nécessaires sont transmis au modèle local; seul le script est transmis au fournisseur TTS sélectionné.']
  };
}

export const __test = {selectPassages, capSelectedSources, reportContext};
