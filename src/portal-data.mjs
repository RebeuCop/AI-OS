import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {once} from 'node:events';
import {applyLibraryClassifications, CLASSIFICATION_SECTIONS} from './library-classification.mjs';

export const LIBRARY_ROOTS = {
  intake: {label: 'À classer', path: 'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER', status: 'UNVERIFIED'},
  verified: {label: 'Sources vérifiées', path: 'Z:\\AIOS\\03_CORPUS\\01_SOURCES_VERIFIEES', status: 'VERIFIED'},
  theory: {label: 'Cadre théorique', path: 'Z:\\AIOS\\01_RECHERCHE\\THESE\\01_CADRE_THEORIQUE', status: 'PARTIAL'},
  methods: {label: 'Méthodologie', path: 'Z:\\AIOS\\01_RECHERCHE\\THESE\\02_METHODOLOGIE', status: 'PARTIAL'},
  thesis_corpus: {label: 'Corpus doctoral classé', path: 'Z:\\AIOS\\01_RECHERCHE\\THESE\\04_CORPUS', status: 'PARTIAL'},
  translations: {label: 'Traductions françaises', path: process.env.AIOS_TRANSLATION_ROOT || 'Z:\\AIOS\\03_CORPUS\\04_TRADUCTIONS_AUTOMATIQUES', status: 'PARTIAL'},
  reports: {label: 'Rapports documentaires', path: 'Z:\\AIOS\\03_CORPUS\\03_RAPPORTS_DOCUMENTAIRES', status: 'PARTIAL'}
};

const REPORT_QUEUE_ROOT = 'Z:\\AIOS\\03_CORPUS\\02_FILE_ANALYSE';
const REFERENCE_REGISTRY = process.env.AIOS_LIBRARY_REFERENCE_REGISTRY || 'Z:\\AIOS\\03_CORPUS\\05_REFERENCES_A_ACQUERIR.json';
const EVIDENCE_STATUSES = new Set(['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED']);
const ACCESS_STATUSES = new Set(['university_required','metadata_only','open_access','local_copy']);

const ARCHIVE_ROOTS = [
  {channel: 'AIOS Live', path: 'Z:\\AIOS\\07_MEMOIRE\\CONVERSATIONS\\VOICE_CONSOLE'},
  {channel: 'Telegram', path: 'Z:\\AIOS\\07_MEMOIRE\\CONVERSATIONS\\telegram'},
  {channel: 'Jarvis historique', path: 'Z:\\AIOS\\07_MEMOIRE\\JARVIS_ARCHIVES'}
];

const ACCEPTED_EXTENSIONS = new Set(['.pdf','.doc','.docx','.txt','.md','.csv','.xls','.xlsx','.ppt','.pptx','.epub','.odt','.ods','.odp','.html','.htm']);
const SKIP_DIRECTORIES = new Set(['.git','node_modules','.quarto','_site','donnees_brutes','donnees_anonymisees','consentements']);
const WORKING_DOCUMENT = /(?:^|[\s_./\\-])(fiches?|appropriation|traductions?|résumés?|resumes?|synthèses?|syntheses?|concepts?|protocole|guide[_ -]?d['’]?entretien|questionnaire|suivi[_ -]?thèse|suivi[_ -]?these|projet[_ -]?(?:de[_ -]?)?thèse|projet[_ -]?(?:de[_ -]?)?these|note[_ -]?de[_ -]?travail|grille[_ -]?d['’]?observation)(?=$|[\s_./\\-])/i;
const VIRTUAL_LABELS = {working: 'Documents de travail'};

function cleanText(value, limit=1800) { return String(value ?? '').trim().slice(0, limit); }
function cleanList(value, limit=20) {
  return [...new Set((Array.isArray(value) ? value : []).map(item => cleanText(item, 240)).filter(Boolean))].slice(0, limit);
}
function safeExternalUrl(value) {
  try { const parsed = new URL(cleanText(value, 1800)); return ['http:','https:'].includes(parsed.protocol) ? parsed.toString() : ''; }
  catch { return ''; }
}
function normalizeDoi(value) {
  return cleanText(value, 400).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim();
}
function readReferenceRegistry() {
  try {
    const value = JSON.parse(fs.readFileSync(REFERENCE_REGISTRY, 'utf8').replace(/^\uFEFF/, ''));
    return {version:1, references:Array.isArray(value.references) ? value.references : []};
  } catch { return {version:1, references:[]}; }
}
function writeReferenceRegistry(value) {
  fs.mkdirSync(path.dirname(REFERENCE_REGISTRY), {recursive:true});
  const temporary = `${REFERENCE_REGISTRY}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, REFERENCE_REGISTRY);
}
function referenceKey(input) {
  const doi = normalizeDoi(input.doi);
  if (doi) return `doi:${doi.toLowerCase()}`;
  const url = safeExternalUrl(input.url);
  if (url) return `url:${url.toLowerCase()}`;
  return `title:${cleanText(input.title, 800).toLowerCase()}|${cleanText(input.year, 8)}|${cleanList(input.authors, 12).join('|').toLowerCase()}`;
}
function referenceId(input) {
  return `reference-${crypto.createHash('sha256').update(referenceKey(input)).digest('hex').slice(0, 20)}`;
}

export function upsertLibraryReferences(items, {origin='manual'} = {}) {
  const values = Array.isArray(items) ? items : [];
  const registry = readReferenceRegistry();
  let added = 0; let updated = 0; let ignored = 0;
  const now = new Date().toISOString();
  for (const raw of values.slice(0, 200)) {
    if (!raw || typeof raw !== 'object') { ignored += 1; continue; }
    const title = cleanText(raw.title, 800);
    if (!title) { ignored += 1; continue; }
    const accessStatus = ACCESS_STATUSES.has(raw.access_status) ? raw.access_status : (raw.access_required === true ? 'university_required' : 'metadata_only');
    const evidenceStatus = EVIDENCE_STATUSES.has(raw.evidence_status) ? raw.evidence_status : 'UNVERIFIED';
    const item = {
      id: referenceId(raw), title, authors: cleanList(raw.authors, 30), year: cleanText(raw.year, 8),
      published_at: cleanText(raw.published_at, 40), container_title: cleanText(raw.container_title || raw.journal || raw.publisher, 500),
      doi: normalizeDoi(raw.doi), url: safeExternalUrl(raw.url), platform: cleanText(raw.platform, 300),
      pdf_url: safeExternalUrl(raw.pdf_url || raw.full_text_url || raw.open_access_url), license: cleanText(raw.license, 200),
      source_type: cleanText(raw.source_type, 120) || 'academic_reference', access_status: accessStatus,
      evidence_status: evidenceStatus === 'VERIFIED' ? 'PARTIAL' : evidenceStatus,
      public_summary: cleanText(raw.public_summary || raw.summary, 5000), thesis_interest: cleanText(raw.thesis_interest, 4000),
      linked_hypotheses: cleanList(raw.linked_hypotheses, 4).filter(value => /^H[1-4]$/i.test(value)).map(value => value.toUpperCase()),
      linked_concepts: cleanList(raw.linked_concepts || raw.tags, 20), priority: ['high','medium','low'].includes(raw.priority) ? raw.priority : 'medium',
      library_section: CLASSIFICATION_SECTIONS[raw.library_section] ? raw.library_section : '', collections: cleanList(raw.collections, 20),
      local_path: cleanText(raw.local_path || raw.path, 1800), library_id: cleanText(raw.library_id, 1800),
      download_status: cleanText(raw.download_status, 100), download_note: cleanText(raw.download_note, 1200),
      origin: cleanText(origin, 120), first_seen_at: now, updated_at: now
    };
    const index = registry.references.findIndex(reference => reference.id === item.id);
    if (index >= 0) {
      item.first_seen_at = registry.references[index].first_seen_at || now;
      registry.references[index] = {...registry.references[index], ...item}; updated += 1;
    } else { registry.references.push(item); added += 1; }
  }
  registry.updated_at = now;
  writeReferenceRegistry(registry);
  return {success:true, added, updated, ignored, total:registry.references.length};
}

function virtualReferenceFiles() {
  return readReferenceRegistry().references
    .filter(reference => reference.hidden !== true)
    .filter(reference => !(reference.local_path && fs.existsSync(reference.local_path)))
    .map(reference => ({
    id: Buffer.from(JSON.stringify({root:'references', relative:reference.id}), 'utf8').toString('base64url'),
    reference_id: reference.id, name: reference.title, section: reference.library_section || (reference.access_status === 'university_required' ? 'university_access' : 'reading'),
    storage_section: 'references', section_label: CLASSIFICATION_SECTIONS[reference.library_section] || (reference.access_status === 'university_required' ? CLASSIFICATION_SECTIONS.university_access : CLASSIFICATION_SECTIONS.reading),
    collections: [...new Set(['reading',...(reference.collections||[]),...(reference.library_section?[reference.library_section]:[]),...(reference.access_status === 'university_required'?['university_access']:[])])],
    relative_path: [reference.container_title, reference.year].filter(Boolean).join(' · '), extension:'', size:0,
    modified_at: reference.updated_at || reference.first_seen_at, deposited_at: reference.first_seen_at || reference.updated_at, status:reference.evidence_status || 'UNVERIFIED', source_identity_status:reference.doi ? 'PARTIAL' : 'UNVERIFIED',
    report_status:'', report_processing:'REFERENCE_ONLY', usefulness_percent:null, document_role:'source', asset_kind:'scientific_source', report_id:'', virtual_reference:true,
    access_status:reference.access_status, external_url:reference.url || (reference.doi ? `https://doi.org/${reference.doi}` : ''), doi:reference.doi,
    pdf_url:reference.pdf_url, license:reference.license, download_status:reference.download_status, download_note:reference.download_note,
    authors:reference.authors, year:reference.year, platform:reference.platform, public_summary:reference.public_summary,
    thesis_interest:reference.thesis_interest, linked_hypotheses:reference.linked_hypotheses, linked_concepts:reference.linked_concepts, priority:reference.priority
  }));
}

function safeProject(value) {
  return ['these','enseignement','personnel','anglais'].includes(value) ? value : 'personnel';
}

function safeFilename(value) {
  const base = path.basename(String(value || '')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim();
  if (!base || base.length > 180) throw new Error('nom de fichier invalide');
  const extension = path.extname(base).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.has(extension)) throw new Error(`format non autorisé : ${extension || 'sans extension'}`);
  if (/consent|nom[_ -]?prenom|donn[eé]es[_ -]?brutes|participant/i.test(base)) throw new Error('ce dépôt semble contenir des données sensibles ou de consentement');
  return base;
}

function safeResolved(root, relative) {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, relative);
  const relation = path.relative(resolvedRoot, target);
  if (!relation || relation.startsWith('..') || path.isAbsolute(relation)) throw new Error('chemin documentaire invalide');
  return target;
}

function encodeId(rootKey, relative) {
  return Buffer.from(JSON.stringify({root: rootKey, relative}), 'utf8').toString('base64url');
}

function decodeId(id) {
  try { return JSON.parse(Buffer.from(String(id || ''), 'base64url').toString('utf8')); }
  catch { throw new Error('identifiant documentaire invalide'); }
}

function reportQueueMetadataPath(fullPath) {
  const key = crypto.createHash('sha256').update(path.resolve(fullPath).toLowerCase()).digest('hex').slice(0,24);
  return path.join(REPORT_QUEUE_ROOT, `existing-${key}.meta.json`);
}

function readAdjacentMetadata(fullPath) {
  for (const candidate of [String(fullPath) + '.meta.json', reportQueueMetadataPath(fullPath)]) {
    try { return JSON.parse(fs.readFileSync(candidate, 'utf8')); }
    catch {}
  }
  return {};
}

function documentRole(name, relative, metadata={}) {
  if (['source','working_document'].includes(metadata.document_role)) return metadata.document_role;
  return WORKING_DOCUMENT.test(String(name) + ' ' + String(relative)) ? 'working_document' : 'source';
}

function libraryDisplayName(filename) {
  const extension=path.extname(String(filename||'')),base=path.basename(String(filename||''),extension)
    .replace(/^[_\s-]*oceanofpdf(?:[._-]?com)?[_\s-]*/i,'')
    .replace(/[_\s-]*french[_\s-]+edition[_\s-]*/ig,' ')
    .replace(/-[a-f0-9]{12}$/i,'')
    .replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim();
  return `${base||path.basename(String(filename||''),extension)}${extension}`;
}

function reportIdFromPath(jsonPath, roots=LIBRARY_ROOTS) {
  if (!jsonPath || !roots.reports) return '';
  const root = path.resolve(roots.reports.path); const target = path.resolve(jsonPath);
  const relation = path.relative(root, target);
  if (!relation || relation.startsWith('..') || path.isAbsolute(relation) || !target.endsWith('.json')) return '';
  return Buffer.from(relation, 'utf8').toString('base64url');
}

function walkFiles(rootKey, definition, limit, output, relative = '') {
  if (output.length >= limit || !fs.existsSync(definition.path)) return;
  const current = relative ? safeResolved(definition.path, relative) : definition.path;
  for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
    if (output.length >= limit) break;
    const childRelative = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name.toLowerCase())) walkFiles(rootKey, definition, limit, output, childRelative);
      continue;
    }
    if (!entry.isFile() || entry.name.endsWith('.meta.json')) continue;
    const extension = path.extname(entry.name).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.has(extension)) continue;
    const fullPath = safeResolved(definition.path, childRelative);
    const stat = fs.statSync(fullPath);
    const metadata = readAdjacentMetadata(fullPath);
    const role = rootKey === 'reports' ? 'analysis_report' : documentRole(entry.name, childRelative, metadata);
    const displaySection = role === 'working_document' ? 'working' : rootKey;
    const displayLabel = VIRTUAL_LABELS[displaySection] || definition.label;
    const reportJson = rootKey === 'reports' && extension === '.md'
      ? fullPath.slice(0, -3) + '.json' : metadata.report_json;
    let reportData = null;
    if (rootKey === 'reports' && reportJson && fs.existsSync(reportJson)) {
      try { reportData = JSON.parse(fs.readFileSync(reportJson, 'utf8').replace(/^\uFEFF/, '')); }
      catch { reportData = null; }
    }
    const reportSourcePath = cleanText(reportData?.source?.path || reportData?.source_path, 2400);
    const collections = [];
    if (role !== 'analysis_report') collections.push('fulltext');
    if (role === 'working_document') collections.push('working');
    if (metadata.source_origin === 'weekly_watch' || metadata.automatic_acquisition === true || cleanList(metadata.collections,20).includes('reading')) collections.push('reading');
    if (metadata.report_processing === 'COMPLETE') collections.push('analyzed');
    output.push({
      id: encodeId(rootKey, childRelative),
      name: cleanText(metadata.title, 800) || libraryDisplayName(entry.name),
      filename: entry.name,
      section: displaySection,
      storage_section: rootKey,
      section_label: displayLabel,
      relative_path: childRelative.replaceAll('\\','/'),
      extension,
      size: stat.size,
      modified_at: stat.mtime.toISOString(),
      deposited_at: metadata.received_at || metadata.acquired_at || metadata.first_seen_at || stat.mtime.toISOString(),
      status: metadata.status || definition.status,
      source_identity_status: metadata.source_identity_status || '',
      report_status: metadata.report_status || (rootKey === 'reports' ? 'PARTIAL' : ''),
      report_processing: metadata.report_processing || '',
      report_progress_percent: Number(metadata.report_progress_percent || 0),
      report_progress_stage: metadata.report_progress_stage || '',
      report_progress_label: metadata.report_progress_label || '',
      processing_started_at: metadata.processing_started_at || '',
      verification_level: metadata.verification_level || 'UNVERIFIED',
      rag_index_status: metadata.rag_index_status || '',
      rag_indexed_at: metadata.rag_indexed_at || '',
      rag_chunk_count: Number(metadata.rag_chunk_count || 0),
      collections,
      usefulness_percent: Number.isFinite(Number(metadata.usefulness_percent)) ? Number(metadata.usefulness_percent) : null,
      document_role: role,
      document_type: cleanText(metadata.document_type,120) || (role === 'working_document' ? 'document_de_travail' : 'document_academique'),
      report_id: reportIdFromPath(reportJson),
      access_status: metadata.access_status || null,
      external_url: safeExternalUrl(metadata.original_url || metadata.url),
      pdf_url: safeExternalUrl(metadata.pdf_url),
      doi: normalizeDoi(metadata.doi),
      authors: cleanList(metadata.authors,30),
      year: cleanText(metadata.year,8),
      priority: ['high','medium','low'].includes(metadata.priority) ? metadata.priority : null,
      public_summary: cleanText(metadata.public_summary,5000),
      thesis_interest: cleanText(metadata.thesis_interest,4000),
      linked_hypotheses: cleanList(metadata.linked_hypotheses,4).filter(value => /^H[1-4]$/i.test(value)).map(value => value.toUpperCase()),
      linked_concepts: cleanList(metadata.linked_concepts,20),
      automatic_acquisition: metadata.automatic_acquisition === true,
      sha256: cleanText(metadata.sha256 || metadata.source_sha256, 128),
      language: cleanText(metadata.language, 20),
      original_language: cleanText(metadata.original_language, 20),
      translation_status: cleanText(metadata.translation_status, 80),
      translation_of_library_id: cleanText(metadata.translation_of_library_id, 2400),
      translation_of_sha256: cleanText(metadata.translation_of_sha256, 128),
      translation_model: cleanText(metadata.translation_model, 200),
      citable: metadata.citable !== false,
      human_review_required: metadata.human_review_required === true,
      asset_kind: role === 'analysis_report' ? 'report' : (metadata.translation_of_library_id || metadata.translation_of_sha256 ? 'translation' : (role === 'working_document' ? 'working_document' : 'scientific_source')),
      source_library_id: role === 'analysis_report' && reportSourcePath ? libraryIdForPath(reportSourcePath, LIBRARY_ROOTS) : cleanText(metadata.translation_of_library_id, 2400),
      source_sha256: role === 'analysis_report' ? cleanText(reportData?.source?.sha256, 128) : cleanText(metadata.translation_of_sha256, 128),
      translation_quality_score: Number.isFinite(Number(metadata.translation_quality_score)) ? Number(metadata.translation_quality_score) : null,
      translation_quality_status: cleanText(metadata.translation_quality_status, 40),
      translation_quality_method: cleanText(metadata.translation_quality_method, 80),
      translation_quality_checks: metadata.translation_quality_checks && typeof metadata.translation_quality_checks === 'object' ? metadata.translation_quality_checks : null,
      translation_quality_checked_at: cleanText(metadata.translation_quality_checked_at, 80)
    });
  }
}

export function listLibrary({limit = 1500, roots = LIBRARY_ROOTS} = {}) {
  const files = [];
  for (const [rootKey, definition] of Object.entries(roots)) walkFiles(rootKey, definition, limit, files);
  for (const reference of readReferenceRegistry().references) {
    if (reference.hidden === true || !reference.local_path || !fs.existsSync(reference.local_path)) continue;
    const id=libraryIdForPath(reference.local_path,roots),file=files.find(item=>item.id===id);
    if (!file) continue;
    file.reference_id=reference.id;file.source_identity_status=reference.evidence_status||file.source_identity_status;
    file.access_status=reference.access_status||file.access_status;file.external_url=reference.url||file.external_url;
    file.pdf_url=reference.pdf_url||file.pdf_url;file.doi=reference.doi||file.doi;file.authors=reference.authors||file.authors;
    file.year=reference.year||file.year;file.priority=reference.priority||file.priority;file.public_summary=reference.public_summary||file.public_summary;
    file.thesis_interest=reference.thesis_interest||file.thesis_interest;file.linked_hypotheses=reference.linked_hypotheses||file.linked_hypotheses;
    file.linked_concepts=reference.linked_concepts||file.linked_concepts;file.automatic_acquisition=true;
    file.collections=[...new Set([...(file.collections||[]),'reading'])];
  }
  files.push(...virtualReferenceFiles());
  const translationsByDigest = new Map(files.filter(file => file.translation_of_sha256).map(file => [file.translation_of_sha256, file]));
  for (const file of files) {
    if (!file.sha256 || file.translation_of_sha256) continue;
    const translated = translationsByDigest.get(file.sha256);
    if (!translated) continue;
    file.translation_status = translated.translation_status || 'COMPLETE';
    file.translation_library_id = translated.id;
    file.translation_sha256 = file.sha256;
    file.translation_model = translated.translation_model;
    file.translation_human_review_required = translated.human_review_required;
  }
  files.splice(0, files.length, ...applyLibraryClassifications(files));
  const translationAssets = files.filter(file => file.asset_kind === 'translation');
  const reportAssets = files.filter(file => file.asset_kind === 'report');
  const canonicalByIdentity = new Map();
  for (const file of files.filter(item => item.asset_kind === 'scientific_source')) {
    const identity = file.sha256 ? `sha256:${file.sha256}` : (file.doi ? `doi:${file.doi.toLowerCase()}` : `id:${file.id}`);
    const existing = canonicalByIdentity.get(identity);
    if (!existing) { file.canonical_source = true; canonicalByIdentity.set(identity, file); continue; }
    const preferCurrent = Boolean(existing.virtual_reference && !file.virtual_reference);
    if (preferCurrent) { existing.canonical_source = false; existing.duplicate_of_id = file.id; file.canonical_source = true; canonicalByIdentity.set(identity, file); }
    else { file.canonical_source = false; file.duplicate_of_id = existing.id; }
  }
  for (const file of files) {
    if (file.asset_kind !== 'scientific_source' || file.canonical_source === false) continue;
    file.linked_translations = translationAssets
      .filter(asset => asset.source_library_id === file.id || (file.sha256 && asset.source_sha256 === file.sha256))
      .map(asset => ({id:asset.id,name:asset.name,status:asset.translation_status || asset.status,quality_score:asset.translation_quality_score,quality_status:asset.translation_quality_status,human_review_required:asset.human_review_required,model:asset.translation_model}));
    file.linked_reports = reportAssets
      .filter(asset => asset.source_library_id === file.id || (file.sha256 && asset.source_sha256 === file.sha256) || (file.report_id && asset.report_id === file.report_id))
      .map(asset => ({id:asset.id,report_id:asset.report_id,name:asset.name,status:asset.report_status || asset.status,verification_level:asset.verification_level}));
    if (!file.report_id && file.linked_reports[0]?.report_id) file.report_id = file.linked_reports[0].report_id;
  }
  files.sort((a,b) => b.modified_at.localeCompare(a.modified_at));
  const definitions = [
    ...Object.entries(roots).map(([id, definition]) => ({id, label: definition.label})),
    {id:'working',label:VIRTUAL_LABELS.working},
    {id:'reading',label:CLASSIFICATION_SECTIONS.reading},
    {id:'university_access',label:CLASSIFICATION_SECTIONS.university_access},
    {id:'fulltext',label:CLASSIFICATION_SECTIONS.fulltext},
    {id:'analyzed',label:CLASSIFICATION_SECTIONS.analyzed},
    {id:'history_ai',label:CLASSIFICATION_SECTIONS.history_ai},
    {id:'history_teaching',label:CLASSIFICATION_SECTIONS.history_teaching},
    {id:'pilotage',label:CLASSIFICATION_SECTIONS.pilotage},
    {id:'manuscript',label:CLASSIFICATION_SECTIONS.manuscript}
  ];
  const sections = definitions
    .map(definition => ({...definition,count:files.filter(file => file.section === definition.id || file.collections?.includes(definition.id)).length}))
    .filter(definition => definition.count > 0 || ['intake','reports','working','reading','university_access','fulltext','analyzed'].includes(definition.id));
  const canonicalSources = files.filter(file => file.asset_kind === 'scientific_source' && file.canonical_source !== false);
  return {generated_at:new Date().toISOString(),files,sections,accepted_extensions:[...ACCEPTED_EXTENSIONS],summary:{scientific_sources:canonicalSources.length,local_scientific_sources:canonicalSources.filter(file=>!file.virtual_reference).length,reference_only:canonicalSources.filter(file=>file.virtual_reference).length,reports:reportAssets.length,translations:translationAssets.length,working_documents:files.filter(file=>file.asset_kind==='working_document').length}};
}

function metadataStoragePath(fullPath) {
  const adjacent = String(fullPath) + '.meta.json';
  const queued = reportQueueMetadataPath(fullPath);
  if (fs.existsSync(adjacent)) return adjacent;
  if (fs.existsSync(queued)) return queued;
  return adjacent;
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

export function updateLibraryMetadata(input, roots=LIBRARY_ROOTS) {
  if (input?.human_confirmation !== true) throw new Error('confirmation humaine requise');
  const resolved=resolveLibraryFile(input.id, roots);
  if (['reports','translations'].includes(resolved.section)) throw new Error('les métadonnées se modifient depuis la source scientifique');
  const file=metadataStoragePath(resolved.fullPath);
  const current=readAdjacentMetadata(resolved.fullPath);
  const year=cleanText(input.year,8);
  const next={...current,
    title:cleanText(input.title,800),
    authors:cleanList(Array.isArray(input.authors)?input.authors:String(input.authors||'').split(/[,;\n]/),30),
    year:/^\d{4}$/.test(year)?year:'', doi:normalizeDoi(input.doi),
    document_type:cleanText(input.document_type,120), language:cleanText(input.language,20),
    priority:['high','medium','low'].includes(input.priority)?input.priority:(current.priority||'medium'),
    public_summary:cleanText(input.public_summary,5000), thesis_interest:cleanText(input.thesis_interest,4000),
    linked_hypotheses:cleanList(input.linked_hypotheses,4).filter(value=>/^H[1-4]$/i.test(value)).map(value=>value.toUpperCase()),
    linked_concepts:cleanList(input.linked_concepts,20),
    access_status:ACCESS_STATUSES.has(input.access_status)?input.access_status:(current.access_status||'local_copy'),
    metadata_updated_at:new Date().toISOString(), metadata_updated_by:'human_library_editor'
  };
  writeJsonAtomic(file,next);
  return {success:true,id:input.id,metadata_path:file,metadata:next};
}

async function purgeRagIndex(indexPath, sourcePath, sha256, archivePath) {
  if (!fs.existsSync(indexPath)) return 0;
  const temporary=`${indexPath}.${process.pid}.tmp`;
  const output=fs.createWriteStream(temporary,{encoding:'utf8'}); let removed=0;
  const lines=readline.createInterface({input:fs.createReadStream(indexPath,{encoding:'utf8'}),crlfDelay:Infinity});
  for await (const line of lines) {
    let reject=false;
    try { const row=JSON.parse(line); reject=path.resolve(String(row.source_path||''))===path.resolve(sourcePath)||String(row.document_sha256||'')===sha256; }
    catch { reject=line.includes(sourcePath)||Boolean(sha256&&line.includes(sha256)); }
    if (reject) { removed++; continue; }
    if (!output.write(line+'\n')) await once(output,'drain');
  }
  await new Promise((resolve,reject)=>output.end(error=>error?reject(error):resolve()));
  if (removed) {
    fs.copyFileSync(indexPath,path.join(archivePath,path.basename(indexPath)+'.before-removal'));
    fs.renameSync(temporary,indexPath);
  } else fs.rmSync(temporary,{force:true});
  return removed;
}

export async function archiveLibraryDocument(input, options={}) {
  if (input?.human_confirmation !== true) throw new Error('confirmation humaine requise');
  const roots=options.roots||LIBRARY_ROOTS, resolved=resolveLibraryFile(input.id,roots);
  if (['reports','translations'].includes(resolved.section)) throw new Error('retirez la source scientifique plutôt que son rapport ou sa traduction');
  const metadata=readAdjacentMetadata(resolved.fullPath), sha256=cleanText(metadata.sha256||metadata.source_sha256,128);
  const when=new Date().toISOString(), slug=path.basename(resolved.fullPath,path.extname(resolved.fullPath)).replace(/[^a-z0-9_-]+/gi,'-').slice(0,80);
  const trashRoot=options.trashRoot||'Z:\\AIOS\\99_ARCHIVES\\LIBRARY_TRASH';
  const archivePath=path.join(trashRoot,when.replace(/[:.]/g,'-')+'-'+slug); fs.mkdirSync(archivePath,{recursive:true});
  const candidates=[resolved.fullPath,String(resolved.fullPath)+'.meta.json',reportQueueMetadataPath(resolved.fullPath),metadata.report_json,metadata.report_markdown].filter(Boolean);
  const moved=[];
  for (const candidate of [...new Set(candidates.map(String))]) {
    if (!fs.existsSync(candidate)) continue;
    let destination=path.join(archivePath,path.basename(candidate));
    if (fs.existsSync(destination)) destination=path.join(archivePath,`${moved.length}-${path.basename(candidate)}`);
    fs.renameSync(candidate,destination); moved.push({from:candidate,to:destination});
  }
  const indexes=options.indexPaths||[
    'Z:\\AIOS\\07_MEMOIRE\\RAG\\pilot-provenance-index.jsonl',
    'Z:\\AIOS\\07_MEMOIRE\\RAG\\verified-scientific-index.jsonl',
    'Z:\\AIOS\\07_MEMOIRE\\RAG\\live-library-index.jsonl'
  ];
  const rag_removed={}; for(const index of indexes) rag_removed[index]=await purgeRagIndex(index,resolved.fullPath,sha256,archivePath);
  const registry=readReferenceRegistry(); let registry_changed=false;
  for(const reference of registry.references){if(reference.local_path&&path.resolve(reference.local_path)===path.resolve(resolved.fullPath)){reference.hidden=true;reference.archived_at=when;reference.archive_reason=cleanText(input.reason,500)||'Retrait manuel de la bibliothèque';registry_changed=true;}}
  if(registry_changed)writeReferenceRegistry(registry);
  const manifest={schema_version:'1.0',archived_at:when,reason:cleanText(input.reason,500)||'Retrait manuel de la bibliothèque',recoverable:true,source_path:resolved.fullPath,sha256,moved,rag_removed};
  writeJsonAtomic(path.join(archivePath,'archive-manifest.json'),manifest);
  return {success:true,recoverable:true,archive_path:archivePath,moved,rag_removed};
}

export function resolveLibraryFile(id, roots = LIBRARY_ROOTS) {
  const decoded = decodeId(id);
  const definition = roots[decoded.root];
  if (!definition) throw new Error('collection inconnue');
  const fullPath = safeResolved(definition.path, decoded.relative);
  if (!fs.statSync(fullPath).isFile()) throw new Error('document introuvable');
  return {fullPath, name: path.basename(fullPath), section: decoded.root};
}

export function libraryIdForPath(fullPath, roots=LIBRARY_ROOTS) {
  const target = path.resolve(fullPath);
  for (const [rootKey, definition] of Object.entries(roots)) {
    const root = path.resolve(definition.path); const relation = path.relative(root, target);
    if (relation && !relation.startsWith('..') && !path.isAbsolute(relation)) return encodeId(rootKey, relation);
  }
  return '';
}

export function storeLibraryUpload({bytes, filename, project, confirmation, documentRole: requestedRole='auto', intakeRoot = LIBRARY_ROOTS.intake.path}) {
  if (confirmation !== 'public-or-nonsensitive') throw new Error('confirmation de confidentialité absente');
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Error('fichier vide');
  if (bytes.length > 50 * 1024 * 1024) throw new Error('fichier supérieur à 50 Mo');
  const cleanName = safeFilename(filename);
  const brain = safeProject(project);
  const day = new Date().toISOString().slice(0,10);
  const directory = path.join(intakeRoot, 'DEPOTS_WEB', brain, day);
  fs.mkdirSync(directory, {recursive: true});
  let storedName = cleanName;
  let target = path.join(directory, storedName);
  if (fs.existsSync(target)) {
    const extension = path.extname(cleanName); const stem = path.basename(cleanName, extension);
    storedName = `${stem}-${new Date().toISOString().replace(/[:.TZ-]/g,'').slice(8,14)}${extension}`;
    target = path.join(directory, storedName);
  }
  fs.writeFileSync(target, bytes, {flag: 'wx'});
  const metadata = {
    received_at: new Date().toISOString(), original_name: cleanName, stored_name: storedName, source_path: target,
    project: brain, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    status: 'UNVERIFIED', qualification: 'A_CLASSER', source_type: 'user_upload',
    confidentiality_confirmation: 'public_or_nonsensitive',
    document_role: ['source','working_document'].includes(requestedRole)
      ? requestedRole : documentRole(cleanName, cleanName),
    report_processing: 'QUEUED',
    report_status: 'UNVERIFIED'
  };
  fs.writeFileSync(`${target}.meta.json`, JSON.stringify(metadata, null, 2), 'utf8');
  return metadata;
}

function findDocumentByHash(digest) {
  for (const root of [LIBRARY_ROOTS.intake.path, REPORT_QUEUE_ROOT]) {
    const stack=fs.existsSync(root)?[root]:[];
    while(stack.length){const current=stack.pop();for(const entry of fs.readdirSync(current,{withFileTypes:true})){const full=path.join(current,entry.name);if(entry.isDirectory()){if(!SKIP_DIRECTORIES.has(entry.name.toLowerCase()))stack.push(full);continue}if(!entry.isFile()||!entry.name.endsWith('.meta.json'))continue;try{const metadata=JSON.parse(fs.readFileSync(full,'utf8'));if(String(metadata.sha256||'').toLowerCase()!==digest)continue;const source=path.resolve(metadata.source_path||full.slice(0,-10));if(fs.existsSync(source))return {source,metadata}}catch{}}}
  }
  return null;
}

export function attachLibraryReferenceUpload({referenceId,bytes,filename,confirmation}) {
  if(confirmation!=='public-or-nonsensitive')throw new Error('confirmation de confidentialité absente');
  const registry=readReferenceRegistry();const reference=registry.references.find(item=>item.id===String(referenceId||''));
  if(!reference)throw new Error('référence universitaire introuvable');
  if(reference.local_path&&fs.existsSync(reference.local_path))return {attached:true,deduplicated:true,already_linked:true,reference,document:{source_path:reference.local_path}};
  if(!Buffer.isBuffer(bytes)||!bytes.length)throw new Error('fichier vide');
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  const existing=findDocumentByHash(digest);
  const document=existing?existing.metadata:storeLibraryUpload({bytes,filename,project:'these',confirmation,documentRole:'source'});
  const sourcePath=existing?.source||document.source_path;
  if(!sourcePath||!fs.existsSync(sourcePath))throw new Error('fichier local non retrouvé après dépôt');
  const now=new Date().toISOString();reference.local_path=sourcePath;reference.library_id=libraryIdForPath(sourcePath);reference.access_status='local_copy';reference.download_status=existing?'deduplicated_existing_file':'provided_by_researcher';reference.download_note=existing?'Fichier identique déjà présent : référence rattachée sans seconde copie.':'Texte intégral obtenu légalement par Elyes et rattaché à la référence existante.';reference.updated_at=now;
  const metaPath=sourcePath+'.meta.json';try{const metadata=JSON.parse(fs.readFileSync(metaPath,'utf8'));Object.assign(metadata,{reference_id:reference.id,doi:reference.doi||metadata.doi||'',authors:reference.authors||metadata.authors||[],year:reference.year||metadata.year||'',original_url:reference.url||metadata.original_url||'',access_status:'local_copy',expected_title:reference.title,source_origin:'university_reference_attachment'});fs.writeFileSync(metaPath,JSON.stringify(metadata,null,2)+'\n','utf8');Object.assign(document,metadata)}catch{}
  writeReferenceRegistry(registry);return {attached:true,deduplicated:Boolean(existing),already_linked:false,reference,document};
}

function readJsonLines(file, maxBytes = 2 * 1024 * 1024) {
  try {
    const stat = fs.statSync(file); const start = Math.max(0, stat.size - maxBytes);
    const descriptor = fs.openSync(file, 'r'); const buffer = Buffer.alloc(stat.size - start);
    fs.readSync(descriptor, buffer, 0, buffer.length, start); fs.closeSync(descriptor);
    const text = buffer.toString('utf8'); const usable = start ? text.slice(text.indexOf('\n') + 1) : text;
    return usable.split(/\r?\n/).filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
  } catch { return []; }
}

export function listArchives({project = 'all', limit = 150} = {}) {
  const records = [];
  for (const archive of ARCHIVE_ROOTS) {
    if (!fs.existsSync(archive.path)) continue;
    const stack = [archive.path];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(fullPath);
        else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
          const inferredProject = ['these','enseignement','personnel','anglais'].find(value => fullPath.toLowerCase().split(path.sep).includes(value)) || 'personnel';
          for (const event of readJsonLines(fullPath)) {
            const eventProject = safeProject(event.project || inferredProject);
            if (project !== 'all' && eventProject !== project) continue;
            records.push({
              timestamp: event.timestamp || event.received_at || '', project: eventProject, channel: archive.channel,
              session: event.session || '', role: event.role || '',
              user: String(event.user || (event.role === 'user' ? event.texte : '') || '').slice(0,7000),
              assistant: String(event.assistant || (event.role === 'assistant' ? event.texte : '') || '').slice(0,14000)
            });
          }
        }
      }
    }
  }
  records.sort((a,b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  const counts = {};
  for (const record of records) counts[record.project] = (counts[record.project] || 0) + 1;
  return {generated_at: new Date().toISOString(), records: records.slice(0, Math.min(Math.max(Number(limit)||150,1),500)), counts, total: records.length};
}

