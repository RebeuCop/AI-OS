import {listLibrary} from './portal-data.mjs';
import {getLibraryRagStatus} from './document-reports.mjs';
import {listEvidenceCandidates, getEvidenceWorkshopState} from './evidence-workshop.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';
import {getManuscriptState} from './manuscript-studio.mjs';
import {getPilotageState} from './doctoral-pilotage.mjs';
import {createArgumentMatrix} from './argument-matrix.mjs';
import {buildScientificReviewQueue} from './scientific-review-queue.mjs';

const HYPOTHESES = Object.freeze(['H1', 'H2', 'H3', 'H4']);
const SENSITIVE = /(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom))/i;
const list = value => Array.isArray(value) ? value : [];
const percent = (value, total) => total > 0 ? Math.max(0, Math.min(100, Math.round(value / total * 100))) : 0;
const clip = (value, limit = 520) => {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit - 1).replace(/\s+\S*$/, '') + '…' : clean;
};

function candidateHypotheses(candidate) {
  return [...new Set(list(candidate.articulation?.links).map(item => item.hypothesis).filter(item => HYPOTHESES.includes(item)))];
}

function dailyBatch(candidates, limit = 5) {
  const eligible = list(candidates).filter(item => {
    const source = item.source || {};
    const qualityExploitable = !item.quality || item.quality.level === 'exploitable';
    return (item.decision || 'pending') === 'pending' && qualityExploitable && source.source_identifiable === true && source.quote && !SENSITIVE.test(`${source.title || ''} ${source.quote || ''}`);
  });
  const selected = [];
  const used = new Set();
  const usedQuotes = new Set();
  const add = item => {
    if (!item || used.has(item.id) || selected.length >= limit) return;
    const quoteKey = String(item.source?.quote || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 900);
    if (quoteKey && usedQuotes.has(quoteKey)) return;
    used.add(item.id);
    if (quoteKey) usedQuotes.add(quoteKey);
    const source = item.source || {};
    selected.push({
      id: item.id,
      title: source.title || 'Document sans titre',
      authors: list(source.authors),
      year: source.year || '',
      page: source.page ?? null,
      passage_id: source.passage_id || '',
      report_id: source.report_id || '',
      quote: clip(source.quote, 720),
      status: source.passage_status || 'UNVERIFIED',
      priority: item.priority || null,
      usefulness_percent: Number(item.usefulness_percent || 0),
      hypotheses: candidateHypotheses(item),
      concepts: list(item.suggested_concepts).slice(0, 8),
      reason: clip(item.articulation?.links?.[0]?.reason || item.relevance, 520),
      reader_url: `/lecteur-document?report=${encodeURIComponent(source.report_id || '')}&passage=${encodeURIComponent(source.passage_id || '')}`,
      decision_url: `/atelier-preuves?report=${encodeURIComponent(source.report_id || '')}&passage=${encodeURIComponent(source.passage_id || '')}`
    });
  };
  for (const hypothesis of HYPOTHESES) add(eligible.find(item => candidateHypotheses(item).includes(hypothesis)));
  for (const item of eligible.filter(candidate => candidateHypotheses(candidate).length)) add(item);
  for (const item of eligible) add(item);
  return selected;
}

function manuscriptProgress(manuscript = {}) {
  const chapters = list(manuscript.chapters).filter(item => !['accueil', 'references'].includes(item.id));
  const started = chapters.filter(item => Number(item.words || 0) >= 100).length;
  const cited = chapters.filter(item => list(item.citations).length > 0).length;
  const score = chapters.length ? Math.round(((started / chapters.length) * 0.5 + (cited / chapters.length) * 0.5) * 100) : 0;
  return {score, chapters: chapters.length, started, cited, words: Number(manuscript.totals?.words || 0), status: manuscript.evidence?.status || 'UNVERIFIED'};
}

function stage(id, label, score, detail, url, counts = {}) {
  return {id, label, percent: Math.max(0, Math.min(100, Math.round(score || 0))), detail, url, counts};
}

export function createDoctoralProgressCenter({
  libraryProvider = () => listLibrary({limit: 600}),
  ragProvider = getLibraryRagStatus,
  candidateProvider = () => listEvidenceCandidates({limit: 1200}),
  workshopProvider = getEvidenceWorkshopState,
  claimProvider = () => getClaimRegistryState({includeArchive: false}),
  manuscriptProvider = getManuscriptState,
  pilotageProvider = getPilotageState,
  matrixBuilder = candidates => createArgumentMatrix({candidateProvider: () => candidates, cacheTtlMs: 0}).build({refresh: true}),
  reviewBuilder = candidates => buildScientificReviewQueue({evidenceProvider: () => candidates}),
  cacheTtlMs = 60_000
} = {}) {
  let cache = null;
  let cachedAt = 0;

  function build({refresh = false} = {}) {
    if (!refresh && cache && Date.now() - cachedAt < cacheTtlMs) return cache;
    const errors = [];
    const safe = (name, provider, fallback) => { try { return provider() || fallback; } catch (error) { errors.push({name, error: clip(error.message, 300)}); return fallback; } };
    const library = safe('bibliothèque', libraryProvider, {files: []});
    const rag = safe('RAG', ragProvider, {complete: 0, pending: 0, errors: 0, status: 'UNKNOWN'});
    const candidates = safe('passages', candidateProvider, {candidates: [], counts: {}});
    const workshop = safe('validations', workshopProvider, {items: [], counts: {}});
    const claims = safe('affirmations', claimProvider, {claims: [], counts: {}});
    const manuscript = safe('manuscrit', manuscriptProvider, {chapters: [], totals: {}, evidence: {}});
    const pilotage = safe('pilotage', pilotageProvider, {articles: [], counts: {}});
    const matrix = safe('matrice argumentative', () => matrixBuilder(candidates), {hypotheses: [], counts: {}});
    const review = safe('file scientifique', () => reviewBuilder(candidates), {items: [], counts: {}});

    const documents = list(library.files).filter(item => !item.virtual_reference && item.document_role !== 'analysis_report');
    const reportsComplete = documents.filter(item => item.report_processing === 'COMPLETE').length;
    const reportsErrors = documents.filter(item => item.report_processing === 'ERROR').length;
    const analysisPercent = percent(reportsComplete, documents.length);
    const ragTotal = Number(rag.complete || 0) + Number(rag.pending || 0) + Number(rag.errors || 0);
    const ragPercent = percent(Number(rag.complete || 0), ragTotal);
    const preciseIds = new Set();
    const preciseQuotes = new Set();
    for (const item of list(candidates.candidates).filter(candidate => (!candidate.quality || candidate.quality.level === 'exploitable') && candidateHypotheses(candidate).length)) {
      const quoteKey = String(item.source?.quote || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 900);
      if (quoteKey && preciseQuotes.has(quoteKey)) continue;
      if (quoteKey) preciseQuotes.add(quoteKey);
      preciseIds.add(item.id);
    }
    const validated = list(workshop.items).filter(item => ['accepted', 'corrected'].includes(item.decision) && item.validation_state === 'validated');
    const validatedPrecise = validated.filter(item => preciseIds.has(item.id)).length;
    const validationPercent = percent(validatedPrecise, preciseIds.size);
    const argumentPercent = list(matrix.hypotheses).length ? Math.round(list(matrix.hypotheses).reduce((sum, item) => sum + Number(item.workflow_score || 0), 0) / matrix.hypotheses.length) : 0;
    const writing = manuscriptProgress(manuscript);
    const stages = [
      stage('documents', 'Documents analysés', analysisPercent, `${reportsComplete} rapport(s) complet(s) sur ${documents.length}`, '/bibliotheque', {complete: reportsComplete, total: documents.length, errors: reportsErrors}),
      stage('rag', 'Corpus indexé', ragPercent, `${Number(rag.complete || 0)} document(s) indexé(s)`, '/bibliotheque', {complete: Number(rag.complete || 0), pending: Number(rag.pending || 0), errors: Number(rag.errors || 0)}),
      stage('validation', 'Passages validés par Elyès', validationPercent, `${validatedPrecise} passage(s) précis validé(s) sur ${preciseIds.size}`, '/atelier-preuves', {validated: validatedPrecise, precise: preciseIds.size, rejected: Number(workshop.counts?.rejected || 0)}),
      stage('argumentation', 'Chaîne argumentative', argumentPercent, `${Number(claims.counts?.total || 0)} affirmation(s) · ${Number(claims.counts?.with_counter_evidence || 0)} avec contre-preuve`, '/matrice-argumentative', {claims: Number(claims.counts?.total || 0), accepted: Number(claims.counts?.states?.accepted || 0), countered: Number(claims.counts?.with_counter_evidence || 0)}),
      stage('writing', 'Manuscrit travaillé', writing.score, `${writing.started} chapitre(s) amorcé(s) · ${writing.cited} avec citation`, '/manuscrit', writing)
    ];
    const operationalProgress = Math.round(analysisPercent * .25 + ragPercent * .15 + validationPercent * .25 + argumentPercent * .20 + writing.score * .15);
    const batch = dailyBatch(candidates.candidates, 5);
    const matrixGaps = list(matrix.hypotheses).flatMap(item => list(item.gaps).map(gap => ({hypothesis: item.id, ...gap})));
    const actions = [
      ...(batch.length ? [{priority: 1, label: `Examiner le lot de ${batch.length} passage(s)`, detail: 'Lire la source, corriger le lien proposé puis valider ou rejeter.', url: batch[0].decision_url}] : []),
      ...(list(matrix.hypotheses).some(item => Number(item.counts?.challenges || 0) === 0) ? [{priority: 2, label: 'Rechercher des contre-preuves', detail: 'Les hypothèses ne doivent pas être consolidées uniquement par des soutiens.', url: '/matrice-argumentative'}] : []),
      ...(validated.length && !Number(claims.counts?.total || 0) ? [{priority: 3, label: 'Formuler la première affirmation', detail: 'Transformer un passage validé en affirmation traçable.', url: '/affirmations'}] : []),
      {priority: 4, label: 'Examiner les lacunes du manuscrit', detail: `${writing.chapters - writing.started} chapitre(s) restent sous le seuil de travail de 100 mots.`, url: '/manuscrit'}
    ];

    cache = {
      generated_at: new Date().toISOString(),
      operational_progress: operationalProgress,
      progress_label: 'Avancement du pipeline doctoral — ne mesure pas la validité ni le pourcentage de thèse achevée.',
      stages,
      daily_batch: batch,
      next_actions: actions,
      hypotheses: list(matrix.hypotheses).map(item => ({id: item.id, title: item.title, score: item.workflow_score, readiness: item.readiness, counts: item.counts, gaps: item.gaps, url: `/matrice-argumentative?hypothesis=${item.id}`})),
      queue: {total: Number(review.counts?.total || 0), urgent: Number(review.counts?.urgent || 0), robot: Number(review.counts?.robot || 0), human: Number(review.counts?.human || 0), ready: Number(review.counts?.ready || 0)},
      reading: {to_read: Number(pilotage.counts?.a_lire || 0), read: Number(pilotage.counts?.lus || 0)},
      counts: {documents: documents.length, reports_complete: reportsComplete, candidate_passages: Number(candidates.counts?.total_candidates || 0), precise_passages: preciseIds.size, human_validated: validated.length, claims: Number(claims.counts?.total || 0), manuscript_words: writing.words, matrix_gaps: matrixGaps.length},
      errors,
      policy: {read_only_dashboard: true, manual_human_decision_required: true, automatic_scientific_validation: false, workflow_percent_is_not_thesis_completion: true, refresh_interval_seconds: 120, no_heavy_background_loop: true, raw_participant_data_forbidden: true}
    };
    cachedAt = Date.now();
    return cache;
  }
  return {build};
}

const defaultCenter = createDoctoralProgressCenter();
export const buildDoctoralProgressCenter = input => defaultCenter.build(input);
export const __test = {dailyBatch, manuscriptProgress, candidateHypotheses, percent};
