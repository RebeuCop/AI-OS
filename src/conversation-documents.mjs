import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE_ROOT = 'Z:\\AIOS\\07_MEMOIRE\\CONVERSATION_DOCUMENTS';
const DEFAULT_OUTPUT_ROOT = 'Z:\\AIOS\\05_PRODUCTIONS\\AIOS_LIVE\\DOCUMENTS';
const STOPWORDS = new Set(['avec','dans','pour','faire','fais','fourni','fournir','document','documents','pdf','word','docx','analyse','complete','complet','ouvrage','article','rapport','chapitre','chapitres','resume','résumé','citations','explications','technologies','communication']);
const now = () => new Date().toISOString();
const clean = (value, limit = 10000) => String(value ?? '').replace(/\u0000/gu, '').trim().slice(0, limit);
const normalize = value => clean(value, 1000).normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase().replace(/\.(?:pdf|docx?|epub|md|txt)$/iu, '').replace(/[^a-z0-9]+/gu, ' ').replace(/\s+/gu, ' ').trim();
const safeId = value => clean(value, 180).replace(/[^a-zA-Z0-9_-]/gu, '');

function atomic(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(temporary, file);
}

function words(value) {
  return normalize(value).split(' ').filter(word => word.length > 2 && !STOPWORDS.has(word));
}

export function scoreLibrarySource(item, query) {
  if (!item || item.virtual_reference || item.document_role !== 'source' || !item.id) return -1;
  const haystack = new Set(words([item.name, item.authors?.join(' '), item.public_summary, item.linked_concepts?.join(' ')].join(' ')));
  const needles = [...new Set(words(query))];
  if (!needles.length) return 0;
  const overlap = needles.filter(word => haystack.has(word)).length;
  const phrase = normalize(item.name).includes(normalize(query)) || normalize(query).includes(normalize(item.name)) ? 12 : 0;
  return overlap * 3 + phrase + (item.canonical_source ? 2 : 0) + (item.rag_index_status === 'COMPLETE' ? 2 : 0);
}

export function extractRequestedTitle(request) {
  const source = clean(request, 5000);
  const quoted = source.match(/[«"]([^»"]{4,260})[»"]/u);
  if (quoted) return clean(quoted[1], 260);
  const named = source.match(/(?:ouvrage|article|rapport|document)\s+(?:intitul[ée]\s+|nomm[ée]\s+|sur\s+)?([^.,;\n]{5,260})/iu);
  return clean(named?.[1] || source, 260);
}

export function findLibrarySource(library, request) {
  const query = extractRequestedTitle(request);
  const ranked = (library?.files || []).map(item => ({item, score: scoreLibrarySource(item, query)})).filter(entry => entry.score >= 0).sort((a, b) => b.score - a.score);
  if (!ranked.length || ranked[0].score < 5) throw new Error(`aucun document de la bibliothèque ne correspond suffisamment à « ${query} »`);
  if (ranked[1] && ranked[0].score === ranked[1].score && normalize(ranked[0].item.name) !== normalize(ranked[1].item.name)) throw new Error(`plusieurs documents correspondent à « ${query} » ; précisez le titre ou sélectionnez-le dans la bibliothèque`);
  return ranked[0].item;
}

function pageOf(record) {
  return Number(record?.locator?.page || record?.locator?.page_number || 0);
}

function chapterMarker(record, sourceTitle) {
  const passage = clean(record?.passage, 4000);
  if (!/\bpages?\s+\d+\s+[àa-]\s*\d+/iu.test(passage) || !/\bDans\b/u.test(passage)) return null;
  const before = passage.split(/\s+Dans\s+/u)[0].trim();
  let title = before.replace(/\s+(?:Francis|Serge|Pierre|Marie|Jean|Jacques|Michel|Dominique|Sylvie|Sophie|Philippe|Bernard|Nathalie|Cédric|Julie)\b[\s\S]*$/u, '').trim();
  if (!title || title.length > 180 || /^pages? de d[ée]but$/iu.test(title)) return null;
  const range = passage.match(/\bpages?\s+(\d+)\s+[àa-]\s*(\d+)/iu);
  return {title, startPage: pageOf(record), printedStart: Number(range?.[1] || 0), printedEnd: Number(range?.[2] || 0)};
}

export function detectDocumentChapters(passages, sourceTitle) {
  const ordered = [...(passages || [])].filter(item => clean(item.passage)).sort((a, b) => pageOf(a) - pageOf(b) || String(a.chunk_id || '').localeCompare(String(b.chunk_id || '')));
  const markers = [];
  for (const record of ordered) {
    const marker = chapterMarker(record, sourceTitle);
    if (marker && !markers.some(item => item.startPage === marker.startPage)) markers.push(marker);
  }
  if (!markers.length) {
    const pages = [...new Set(ordered.map(pageOf).filter(Boolean))];
    const groups = [];
    for (let index = 0; index < pages.length; index += 20) groups.push({title: `Partie ${groups.length + 1}`, startPage: pages[index], endPage: pages[Math.min(pages.length - 1, index + 19)]});
    return groups.map(group => ({...group, passages: ordered.filter(item => pageOf(item) >= group.startPage && pageOf(item) <= group.endPage)}));
  }
  return markers.map((marker, index) => {
    const next = markers[index + 1];
    const endPage = next ? next.startPage - 1 : Math.max(...ordered.map(pageOf));
    return {...marker, endPage, passages: ordered.filter(item => pageOf(item) >= marker.startPage && pageOf(item) <= endPage)};
  }).filter(chapter => chapter.passages.length && !/^(?:bibliographie|références|references|index|annexes?)$/iu.test(chapter.title));
}

function evidenceBatches(passages, maxCharacters = 18000) {
  const batches = []; let current = ''; let pages = [];
  for (const item of passages) {
    const page = pageOf(item) || '?';
    const block = `\n[PAGE ${page}]\n${clean(item.passage, 7000)}\n`;
    if (current && current.length + block.length > maxCharacters) { batches.push({text: current, pages}); current = ''; pages = []; }
    current += block; if (!pages.includes(page)) pages.push(page);
  }
  if (current) batches.push({text: current, pages});
  return batches;
}

function cleanModelProse(value) {
  return clean(value, 30000)
    .replace(/^\s*```(?:markdown)?\s*/iu, '').replace(/\s*```\s*$/u, '')
    .replace(/^\s*[-*]\s+/gmu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

function exactQuotes(report, chapter) {
  const passages = Array.isArray(report?.evidence_passages) ? report.evidence_passages : [];
  const start=Number(chapter.printedStart||chapter.startPage),end=Number(chapter.printedEnd||chapter.endPage);
  return passages.filter(item => Number(item.page || 0) >= start && Number(item.page || 0) <= end).slice(0, 4);
}

function sourceLine(source) {
  const authors = Array.isArray(source.authors) && source.authors.length ? source.authors.join(', ') : 'Auteur à vérifier';
  return `${authors} (${source.year || 'année à vérifier'}), ${source.name.replace(/\.[^.]+$/u, '')}${source.doi ? `, DOI ${source.doi}` : ''}.`;
}

function progress(job, patch, write) {
  Object.assign(job, patch, {updated_at: now()});
  write(job);
}

export function createConversationDocumentFactory({
  libraryProvider,
  resolveLibraryFile,
  reportProvider,
  passagesProvider,
  thesisContextProvider = () => '',
  chat,
  renderBundle,
  acquire = () => ({granted: true}),
  release = () => {},
  stateRoot = process.env.AIOS_CONVERSATION_DOCUMENT_STATE || DEFAULT_STATE_ROOT,
  outputRoot = process.env.AIOS_CONVERSATION_DOCUMENT_OUTPUT || DEFAULT_OUTPUT_ROOT,
  rendererPath
} = {}) {
  if (![libraryProvider, resolveLibraryFile, passagesProvider, chat, renderBundle].every(item => typeof item === 'function')) throw new Error('dépendances de la fabrique documentaire incomplètes');
  fs.mkdirSync(stateRoot, {recursive: true});
  const fileFor = id => path.join(stateRoot, `${safeId(id)}.json`);
  const write = job => atomic(fileFor(job.id), job);
  const read = id => JSON.parse(fs.readFileSync(fileFor(id), 'utf8'));
  const publicJob = job => ({...job, source_path: undefined, output_paths: undefined, files: job.status === 'COMPLETE' ? {word: `/voice-api/conversation-documents/file?id=${encodeURIComponent(job.id)}&format=docx`, pdf: `/voice-api/conversation-documents/file?id=${encodeURIComponent(job.id)}&format=pdf`} : null});

  async function summarizeChapter(job, chapter, index, report) {
    const batches = evidenceBatches(chapter.passages);
    const notes = [];
    for (let part = 0; part < batches.length; part += 1) {
      progress(job, {stage:'ANALYSE', stage_label:`Lecture du chapitre ${index + 1}/${job.chapter_count} · partie ${part + 1}/${batches.length}`, percent:Math.min(78, 8 + Math.round(((index + part / Math.max(1, batches.length)) / Math.max(1, job.chapter_count)) * 68))}, write);
      notes.push(await chat({
        purpose:'writing', maxTokens:1500,
        system:`Tu analyses un chapitre d'un ouvrage scientifique à partir d'extraits paginés. Écris en français, en paragraphes continus. Restitue l'argument, les concepts, la progression du raisonnement, les exemples et les limites. N'invente rien. N'utilise ni listes à tirets, ni citation inventée. Lorsque les extraits sont partiels, formule la limite. Ne parle pas de RAG.`,
        user:`Ouvrage : ${job.source_name}\nChapitre : ${chapter.title}\nPages PDF : ${chapter.startPage}-${chapter.endPage}\nPartie documentaire ${part + 1}/${batches.length} :\n${batches[part].text}`
      }));
    }
    const synthesis = notes.length === 1 ? notes[0] : await chat({
      purpose:'writing', maxTokens:1900,
      system:`Fusionne des notes de lecture en un résumé de chapitre cohérent et substantiel. Écris quatre à huit paragraphes reliés, sans listes à tirets, sans répétition, sans inventer de contenu ou de citation. Distingue ce que soutiennent les auteurs et les limites de l'analyse.`,
      user:`Ouvrage : ${job.source_name}\nChapitre : ${chapter.title}\nNotes issues de toutes les parties du chapitre :\n\n${notes.map((note, noteIndex) => `PARTIE ${noteIndex + 1}\n${note}`).join('\n\n')}`
    });
    const quotes = exactQuotes(report, chapter);
    const quoteMarkdown = quotes.length ? '\n\n### Citations repères\n\n' + quotes.map(item => `« ${clean(item.quote, 800)} » (p. ${item.page || '?'})\n\n**Pourquoi ce passage compte.** ${clean(item.relevance || item.explanation || 'Ce passage doit être expliqué et relié au raisonnement du chapitre.', 800)}`).join('\n\n') : '\n\n### Passages à vérifier\n\nAucune citation déjà contrôlée n’est rattachée à ce chapitre dans le rapport robotisé. Relire le texte source avant d’ajouter une citation au manuscrit.';
    return `## ${chapter.title}\n\n${cleanModelProse(synthesis)}${quoteMarkdown}`;
  }

  async function run(id) {
    let job = read(id);
    if (job.status === 'COMPLETE' || job.status === 'RUNNING') return publicJob(job);
    const leaseId = `conversation-document:${job.id}`;
    const lease = acquire({id: leaseId, type:'conversation_document', label:job.source_name, priority:95, manual:true, checkpoint:true});
    if (!lease?.granted) {
      progress(job, {status:'QUEUED', stage:'WAITING_RESOURCES', stage_label:'En attente du moteur local', waiting_reason:lease?.reason || 'RESOURCE_BUSY'}, write);
      return publicJob(job);
    }
    try {
      progress(job, {status:'RUNNING', started_at:job.started_at || now(), stage:'SOURCES', stage_label:'Contrôle de la source et du rapport', percent:4, error:null}, write);
      const passages = passagesProvider(job.source_path);
      if (!passages.length) throw new Error('aucun passage indexé pour ce document');
      const chapters = detectDocumentChapters(passages, job.source_name);
      if (!chapters.length) throw new Error('structure documentaire introuvable');
      job.chapter_count = chapters.length; write(job);
      let report = null; try { report = job.report_id && reportProvider ? reportProvider(job.report_id) : null; } catch {}
      const sections = Array.isArray(job.completed_sections) ? [...job.completed_sections] : [];
      for (let index = sections.length; index < chapters.length; index += 1) {
        sections.push(await summarizeChapter(job, chapters[index], index, report));
        job.completed_sections = sections; write(job);
      }
      progress(job, {stage:'THESE', stage_label:'Articulation avec la thèse', percent:82}, write);
      const evidence = (report?.evidence_passages || []).slice(0, 12).map(item => `[p. ${item.page || '?'}] ${clean(item.quote, 700)}`).join('\n');
      const thesis = await chat({
        purpose:'writing', maxTokens:2200,
        system:`Tu es un sociologue exigeant. À partir d'un rapport documentaire et de passages exacts, explique comment l'ouvrage peut être mobilisé dans la thèse d'Elyès. Écris des paragraphes argumentés, sans listes à tirets. Sépare clairement les apports conceptuels, les apports méthodologiques, les liens possibles avec la problématique et les hypothèses, puis les limites et objections. Un lien avec la thèse est une interprétation, jamais une preuve automatique. N'invente aucune source ni page.`,
        user:`Demande : ${job.request}\nSource : ${sourceLine(job.source)}\nContexte actif de la thèse :\n${clean(thesisContextProvider(), 9000)}\nRésumé robotisé : ${clean(report?.summary?.text || job.source.public_summary || '', 3000)}\nConcepts repérés : ${(report?.thesis_relevance?.concepts || job.source.linked_concepts || []).join(', ')}\nPassages contrôlés :\n${evidence || 'aucun passage contrôlé disponible'}`
      });
      const status = report?.verification_level || report?.status || job.source.verification_level || job.source.status || 'UNVERIFIED';
      const markdown = `# Analyse de ${job.source_name.replace(/\.[^.]+$/u, '')}\n\n${sourceLine(job.source)}\n\nCette analyse répond à la demande formulée dans AIOS Live. Elle s’appuie sur le texte indexé de l’ouvrage, sur son rapport documentaire et sur les passages paginés disponibles. Le statut actuel est **${status}** : les citations peuvent être retrouvées dans le document, tandis que les rapprochements avec la thèse restent des interprétations à valider par Elyès.\n\n## Vue d’ensemble\n\n${cleanModelProse(report?.summary?.text || job.source.public_summary || 'Le résumé général sera consolidé par la lecture des chapitres ci-dessous.')}\n\n# Résumé chapitre par chapitre\n\n${sections.join('\n\n')}\n\n# Explication des concepts et du raisonnement\n\nLes résumés précédents suivent la progression de l’ouvrage. Les citations repères servent de points d’ancrage : elles doivent être relues dans leur contexte avant toute reprise dans le manuscrit.\n\n# Liens avec la thèse\n\n${cleanModelProse(thesis)}\n\n# Référence de travail\n\n${sourceLine(job.source)}\n\n# Statut scientifique\n\nLes passages cités proviennent du document local et conservent leur page. Les résumés et les liens avec la thèse sont des synthèses assistées : ils facilitent la lecture, mais ne remplacent pas la validation humaine ni la consultation du texte intégral.`;
      progress(job, {stage:'EXPORT', stage_label:'Création du Word et du PDF', percent:92}, write);
      const bundle = await renderBundle({request:`Analyse de ${job.source_name.replace(/\.[^.]+$/u, '')}`, content:markdown, project:'these', rendererPath, outputRoot, timeoutMs:180000, pdfTimeoutMs:180000});
      progress(job, {status:'COMPLETE', stage:'COMPLETE', stage_label:'Word et PDF prêts', percent:100, finished_at:now(), output_paths:{docx:bundle.word.path,pdf:bundle.pdf.path}, output_sha256:{docx:bundle.word.sha256,pdf:bundle.pdf.sha256}, completed_sections:sections}, write);
      return publicJob(job);
    } catch (error) {
      progress(job, {status:'INTERRUPTED', stage:'ERROR', stage_label:'Production interrompue mais conservée pour reprise', error:clean(error?.message || error, 1200)}, write);
      return publicJob(job);
    } finally {
      release(leaseId);
    }
  }

  function create({request, formats = ['docx','pdf']} = {}) {
    const source = findLibrarySource(libraryProvider(), request);
    const resolved = resolveLibraryFile(source.id);
    const id = `doc-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const job = {id, schema_version:'1.0', kind:'document_analysis', request:clean(request, 7000), formats, source:{id:source.id,name:source.name,authors:source.authors || [],year:source.year || '',doi:source.doi || '',status:source.status || 'UNVERIFIED',verification_level:source.verification_level || '',public_summary:source.public_summary || '',linked_concepts:source.linked_concepts || []}, source_name:source.name, source_path:resolved.fullPath, report_id:source.report_id || source.linked_reports?.[0]?.report_id || '', status:'QUEUED', stage:'QUEUED', stage_label:'Demande enregistrée', percent:0, created_at:now(), updated_at:now(), completed_sections:[]};
    write(job);
    setImmediate(() => run(id).catch(() => {}));
    return publicJob(job);
  }

  function list() {
    const jobs = fs.readdirSync(stateRoot).filter(name => name.endsWith('.json')).flatMap(name => { try { return [publicJob(JSON.parse(fs.readFileSync(path.join(stateRoot, name), 'utf8')))]; } catch { return []; } }).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)));
    return {jobs};
  }

  function get(id) { return publicJob(read(safeId(id))); }
  function resolveFile(id, format) {
    const job = read(safeId(id)); const selected = format === 'pdf' ? 'pdf' : 'docx';
    if (job.status !== 'COMPLETE' || !job.output_paths?.[selected]) throw new Error('document non terminé');
    const file = path.resolve(job.output_paths[selected]); const root = path.resolve(outputRoot);
    if (!file.toLowerCase().startsWith(root.toLowerCase() + path.sep) || !fs.existsSync(file)) throw new Error('fichier absent');
    return {path:file, name:path.basename(file), format:selected};
  }
  function retry(id) { const job=read(safeId(id)); if(job.status==='RUNNING'||job.status==='COMPLETE')return publicJob(job); progress(job,{status:'QUEUED',stage:'QUEUED',stage_label:'Reprise demandée',error:null},write);setImmediate(()=>run(job.id).catch(()=>{}));return publicJob(job); }
  function tick() { for (const job of list().jobs.filter(item => item.status === 'QUEUED' || item.status === 'INTERRUPTED').slice(0, 1)) run(job.id).catch(() => {}); }
  const timer = setInterval(tick, 15000); timer.unref?.();
  return {create, list, get, run, retry, resolveFile};
}

export const __test = {normalize, extractRequestedTitle, scoreLibrarySource, findLibrarySource, detectDocumentChapters, evidenceBatches};
