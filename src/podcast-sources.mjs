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

function detectedLanguage(item, passages = []) {
  const sample = passages.map(value => clean(value?.passage, 12000)).join(' ').slice(0, 24000)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');
  const tokens = sample.match(/[a-z]{2,}/g) || [];
  const french = new Set(['le','la','les','des','une','un','du','de','dans','pour','avec','qui','que','est','sont','sur','par','aux','cette','ces','leur','entre','mais','comme','plus']);
  const english = new Set(['the','and','of','to','in','for','with','that','is','are','on','by','this','these','their','between','but','as','more','from','was','were']);
  const frenchScore = tokens.reduce((score, token) => score + (french.has(token) ? 1 : 0), 0);
  const englishScore = tokens.reduce((score, token) => score + (english.has(token) ? 1 : 0), 0);
  if (frenchScore >= 8 && frenchScore > englishScore * 1.25) return 'fr';
  if (englishScore >= 8 && englishScore > frenchScore * 1.25) return 'en';
  const declared = clean(item?.language, 20).toLocaleLowerCase('fr');
  if (/^fr(?:[-_]|$)/.test(declared) || item?.translation_of_library_id) return 'fr';
  if (/^en(?:[-_]|$)/.test(declared)) return 'en';
  return 'unknown';
}

function frenchTranslationFor(item, files = []) {
  if (!item) return null;
  return files.find(candidate => !candidate.virtual_reference && (
    candidate.id === item.translation_library_id ||
    candidate.translation_of_library_id === item.id ||
    (item.sha256 && candidate.translation_of_sha256 === item.sha256)
  )) || null;
}

function documentLink(libraryId, locator = {}) {
  if (!libraryId) return '';
  return `/lecteur-document?id=${encodeURIComponent(libraryId)}${locator?.page ? `&page=${encodeURIComponent(locator.page)}` : ''}`;
}

function sourceVersionLinks(item, files = [], locator = {}, readingItem = null) {
  const original = item?.translation_of_library_id
    ? files.find(candidate => candidate.id === item.translation_of_library_id) || item
    : item;
  const translation = readingItem && readingItem.id !== original?.id ? readingItem : frenchTranslationFor(original, files);
  return {
    library_id: original?.id || item?.id || '',
    reading_library_id: translation?.id || original?.id || item?.id || '',
    document_url: documentLink(original?.id || item?.id, locator),
    original_document_url: documentLink(original?.id || item?.id, locator),
    translation_document_url: translation && translation.id !== original?.id ? documentLink(translation.id, locator) : '',
    translation_available: Boolean(translation && translation.id !== original?.id),
    translation_used: Boolean(readingItem && translation && readingItem.id === translation.id && translation.id !== original?.id),
    translation_status: translation && translation.id !== original?.id ? 'MACHINE_TRANSLATION' : ''
  };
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
  if (input.format === 'lecture_integrale') {
    if (input.source_mode !== 'selected' || selectedItems.length !== 1) throw new Error('le Pack voiture exige exactement un document sélectionné');
    const requestedItem = selectedItems[0];
    if (requestedItem.virtual_reference) throw new Error('le texte intégral local est indispensable pour le Pack voiture');
    const translation = frenchTranslationFor(requestedItem, library.files);
    let item = /^en(?:[-_]|$)/i.test(clean(requestedItem.language, 20)) && translation ? translation : requestedItem;
    let file = fileResolver(item.id).fullPath;
    let extracted = await extractor(file);
    let passages = (Array.isArray(extracted.passages) ? extracted.passages : []).filter(value => clean(value?.passage, 20));
    if (!passages.length) throw new Error('aucun texte exploitable extrait du document sélectionné');
    if (detectedLanguage(item, passages) === 'en' && item.id === requestedItem.id && translation) {
      item = translation;
      file = fileResolver(item.id).fullPath;
      extracted = await extractor(file);
      passages = (Array.isArray(extracted.passages) ? extracted.passages : []).filter(value => clean(value?.passage, 20));
      if (!passages.length) throw new Error('la traduction française associée ne contient aucun texte exploitable');
    }
    if (detectedLanguage(item, passages) === 'en') {
      throw new Error('ce document est en anglais et aucune traduction française exploitable n’est associée ; créez d’abord sa traduction dans la Bibliothèque');
    }
    const translationUsed = item.id !== requestedItem.id;
    const sources = passages.map((passage, index) => ({
      source_id:`READ-${index + 1}`, ...sourceVersionLinks(requestedItem, library.files, passage.locator || {}, item), document:requestedItem.name, title:requestedItem.name,
      authors:requestedItem.authors || item.authors || [], year:requestedItem.year || item.year || '', doi:requestedItem.doi || item.doi || '', locator:passage.locator || {},
      passage:clean(passage.passage, 12000), passage_sha256:clean(passage.passage_sha256, 128),
      document_sha256:clean(extracted.document_sha256, 128), status:'PARTIAL',
      source_identity_status:item.source_identity_status || 'UNVERIFIED', provenance:'local_full_text_extraction',
      linked_concepts:Array.isArray(item.linked_concepts)?item.linked_concepts.slice(0,20):[],
      linked_hypotheses:Array.isArray(item.linked_hypotheses)?item.linked_hypotheses.slice(0,10):[]
    }));
    return {
      mode:'selected', retrieval_method:'local_full_text_extraction', retrieval_is_evidence:false,
      full_reading:true, document:{library_id:requestedItem.id,title:requestedItem.name,authors:requestedItem.authors||[],year:requestedItem.year||'',doi:requestedItem.doi||'',reading_library_id:item.id,translation_used:translationUsed},
      sources, report_contexts:[reportContext(requestedItem, reportLoader)].filter(Boolean),
      selected_coverage:[{library_id:requestedItem.id,document:requestedItem.name,passage_count:sources.length,full_text:true,translation_used:translationUsed}],
      warnings:[translationUsed?'Pack voiture : la traduction française associée est utilisée pour la lecture.':'Pack voiture : texte français extrait et synthèse vocale traités localement.','Le statut « écouté » ne vaut ni lecture critique ni validation humaine.']
    };
  }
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
      ...sourceVersionLinks(libraryItem || {id:libraryId}, library.files, item.locator || {}), document: path.basename(clean(item.source_path, 1800)),
      title: clean(metadata.title, 500) || path.basename(clean(item.source_path, 1800)),
      authors: Array.isArray(metadata.authors) ? metadata.authors.map(value => clean(value, 300)).slice(0, 20) : [],
      year: clean(metadata.year, 12), doi: clean(metadata.doi, 300), locator: item.locator || {},
      passage: clean(item.passage, 2400), passage_sha256: clean(item.passage_sha256, 128),
      document_sha256: clean(item.document_sha256, 128), status: cappedStatus(item.status, Boolean(item.passage)),
      source_identity_status: clean(item.source_identity_status, 40) || 'UNVERIFIED',
      linked_concepts:Array.isArray(libraryItem?.linked_concepts)?libraryItem.linked_concepts.slice(0,20):[],
      linked_hypotheses:Array.isArray(libraryItem?.linked_hypotheses)?libraryItem.linked_hypotheses.slice(0,10):[]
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
          source_id:`DOC-${sources.length + 1}`, ...sourceVersionLinks(item, library.files, passage.locator || {}), document:item.name, title:item.name,
          authors:item.authors || [], year:item.year || '', doi:item.doi || '', locator:passage.locator || {},
          passage:clean(passage.passage, 2400), passage_sha256:clean(passage.passage_sha256, 128),
          document_sha256:clean(extracted.document_sha256, 128), status:'PARTIAL',
          source_identity_status:item.source_identity_status || 'UNVERIFIED', provenance:'local_on_demand_extraction',
          linked_concepts:Array.isArray(item.linked_concepts)?item.linked_concepts.slice(0,20):[],
          linked_hypotheses:Array.isArray(item.linked_hypotheses)?item.linked_hypotheses.slice(0,10):[]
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

export const __test = {selectPassages, capSelectedSources, reportContext, sourceVersionLinks};
