import {createThesisHypotheses} from './thesis-hypotheses.mjs';
import {listEvidenceCandidates, getEvidenceWorkshopState} from './evidence-workshop.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';
import {getPilotageState} from './doctoral-pilotage.mjs';

const HYPOTHESES = Object.freeze(['H1', 'H2', 'H3', 'H4']);
const RELATIONS = new Set(['SUPPORTS', 'CHALLENGES', 'MIXED']);
const list = value => Array.isArray(value) ? value : [];
const unique = values => [...new Set(values.filter(Boolean))];
const clip = (value, limit = 460) => {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit - 1).replace(/\s+\S*$/, '') + '…' : clean;
};
const identityKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function readingIndex(state = {}) {
  const index = new Map();
  for (const article of list(state.articles)) {
    const keys = [article.doi, article.url, article.pdf_url, article.full_text?.library_id, identityKey(article.title)].filter(Boolean);
    for (const key of keys) index.set(String(key).toLowerCase(), article.reading_status || 'a_lire');
  }
  return index;
}

function documentReadingStatus(document, source, index) {
  const keys = [document.doi, document.url, source.library_id, identityKey(document.title)].filter(Boolean).map(value => String(value).toLowerCase());
  return keys.map(key => index.get(key)).find(Boolean) || 'non_planifie';
}

function evidenceCard(candidate, link) {
  const source = candidate.source || {};
  return {
    id: candidate.id,
    relation_type: link.relation_type,
    articulation_status: 'INFERENCE',
    articulation_score: Number(link.score || 0),
    confidence: link.confidence || 'prudente',
    reason: clip(link.reason, 520),
    limit: clip(link.limit, 520),
    counterpoint: clip(link.counterpoint, 620),
    matched_anchors: list(link.matched_anchors),
    concepts: list(link.concepts),
    decision: candidate.decision || 'pending',
    priority: candidate.priority || null,
    usefulness_percent: Number(candidate.usefulness_percent || 0),
    source: {
      report_id: source.report_id || '',
      passage_id: source.passage_id || '',
      title: source.title || 'Document sans titre',
      authors: list(source.authors),
      year: source.year || '',
      doi: source.doi || '',
      url: source.url || '',
      page: source.page ?? null,
      paragraph: source.paragraph ?? null,
      quote: clip(source.quote, 700),
      source_type: source.source_type || '',
      source_identifiable: source.source_identifiable === true,
      passage_status: source.passage_status || 'UNVERIFIED',
      human_passage_confirmed: source.human_passage_confirmed === true,
      reader_url: `/lecteur-document?report=${encodeURIComponent(source.report_id || '')}&passage=${encodeURIComponent(source.passage_id || '')}`
    }
  };
}

function workflowScore({supports, challenges, validated, claims, documents, concepts}) {
  const accepted = claims.filter(item => item.state === 'accepted').length;
  const verified = claims.filter(item => item.status === 'VERIFIED').length;
  return Math.min(100,
    Math.min(20, supports.length * 4) +
    Math.min(15, challenges.length * 5) +
    Math.min(25, validated.length * 8) +
    Math.min(20, accepted * 7) +
    Math.min(10, verified * 5) +
    Math.min(5, documents.length) +
    Math.min(5, concepts.length)
  );
}

function readiness(score) {
  if (score >= 75) return {code: 'STRUCTUREE', label: 'Chaîne structurée'};
  if (score >= 45) return {code: 'EN_CONSTRUCTION', label: 'En construction'};
  return {code: 'FRAGILE', label: 'À consolider'};
}

function gapsFor({supports, challenges, validated, claims, documents, concepts}) {
  const gaps = [];
  if (!supports.length) gaps.push({code: 'NO_SUPPORT', label: 'Aucun passage précisément relié en soutien potentiel'});
  if (!challenges.length) gaps.push({code: 'NO_CHALLENGE', label: 'Aucun cas négatif ou contre-argument documentaire précis'});
  if (!validated.length) gaps.push({code: 'NO_HUMAN_EVIDENCE', label: 'Aucun passage encore validé humainement'});
  if (!claims.length) gaps.push({code: 'NO_CLAIM', label: 'Aucune affirmation formulée dans le registre'});
  else if (!claims.some(item => item.state === 'accepted')) gaps.push({code: 'NO_ACCEPTED_CLAIM', label: 'Aucune affirmation encore acceptée'});
  if (!documents.length) gaps.push({code: 'NO_DOCUMENT', label: 'Aucun document directement rattaché'});
  if (!concepts.length) gaps.push({code: 'NO_CONCEPT', label: 'Aucun concept intermédiaire explicite'});
  return gaps;
}

function fieldQuestions(hypothesis, gaps) {
  const questions = [
    `Quelles situations observables permettraient de conforter ou de fragiliser ${hypothesis.id} : « ${clip(hypothesis.statement, 260)} » ?`,
    hypothesis.refutation ? `Quel matériau empirique permettrait de tester cette condition de réfutation : « ${clip(hypothesis.refutation, 260)} » ?` : ''
  ];
  if (gaps.some(item => item.code === 'NO_CHALLENGE')) questions.push('Quels cas négatifs faut-il rechercher en entretien ou en observation pour ne pas seulement confirmer l’hypothèse ?');
  if (gaps.some(item => item.code === 'NO_HUMAN_EVIDENCE')) questions.push('Quels passages prioritaires doivent être relus et validés par Elyès avant toute mobilisation dans le manuscrit ?');
  return unique(questions).filter(Boolean).map(text => ({text, status: 'INFERENCE', use: 'question de terrain à examiner'}));
}

export function createArgumentMatrix({
  hypothesisProvider = () => createThesisHypotheses().read(),
  candidateProvider = () => listEvidenceCandidates({limit: 1200}),
  evidenceProvider = getEvidenceWorkshopState,
  claimProvider = getClaimRegistryState,
  readingProvider = getPilotageState,
  cacheTtlMs = 60_000
} = {}) {
  let cache = null;
  let cachedAt = 0;

  function build({refresh = false} = {}) {
    if (!refresh && cache && Date.now() - cachedAt < cacheTtlMs) return cache;
    const hypothesisState = hypothesisProvider() || {hypotheses: []};
    const candidateState = candidateProvider() || {candidates: [], counts: {}};
    const evidenceState = evidenceProvider() || {items: []};
    const claimState = claimProvider({includeArchive: false}) || {claims: []};
    const readingState = readingProvider() || {articles: []};
    const readings = readingIndex(readingState);
    const hypothesesById = new Map(list(hypothesisState.hypotheses).map(item => [item.id, item]));
    const linked = Object.fromEntries(HYPOTHESES.map(id => [id, []]));

    for (const candidate of list(candidateState.candidates)) {
      if (candidate.quality && candidate.quality.level !== 'exploitable') continue;
      for (const link of list(candidate.articulation?.links)) {
        if (!HYPOTHESES.includes(link.hypothesis) || !RELATIONS.has(link.relation_type)) continue;
        linked[link.hypothesis].push(evidenceCard(candidate, link));
      }
    }

    const validatedItems = list(evidenceState.items).filter(item =>
      ['accepted', 'corrected'].includes(item.decision) && item.validation_state === 'validated'
    );
    const activeClaims = list(claimState.claims).filter(item => item.state !== 'rejected');
    const hypotheses = HYPOTHESES.map(id => {
      const hypothesis = hypothesesById.get(id) || {id, title: id, statement: '', refutation: '', role: ''};
      const cards = linked[id].sort((a, b) =>
        Number(b.source.human_passage_confirmed) - Number(a.source.human_passage_confirmed) ||
        b.articulation_score - a.articulation_score || b.usefulness_percent - a.usefulness_percent
      );
      const supports = cards.filter(item => ['SUPPORTS', 'MIXED'].includes(item.relation_type));
      const challenges = cards.filter(item => ['CHALLENGES', 'MIXED'].includes(item.relation_type));
      const validated = validatedItems.filter(item => list(item.buckets).includes(id));
      const claims = activeClaims.filter(item => list(item.hypotheses).includes(id)).map(item => ({
        id: item.id, statement: item.statement, status: item.status, state: item.state,
        evidence_count: list(item.evidence_ids).length, counter_evidence_count: list(item.counter_evidence_ids).length,
        chapters: list(item.chapters), concepts: list(item.concepts)
      }));
      const concepts = unique(cards.flatMap(item => item.concepts).concat(claims.flatMap(item => item.concepts))).slice(0, 30);
      const documentMap = new Map(cards.map(item => [item.source.report_id || item.source.title, {
        report_id: item.source.report_id, title: item.source.title, authors: item.source.authors,
        year: item.source.year, doi: item.source.doi, url: item.source.url,
        reading_status: documentReadingStatus(item.source, item.source, readings)
      }]));
      const documents = [...documentMap.values()];
      const authors = unique(documents.flatMap(item => item.authors)).slice(0, 30);
      const gaps = gapsFor({supports, challenges, validated, claims, documents, concepts});
      const score = workflowScore({supports, challenges, validated, claims, documents, concepts});
      return {
        ...hypothesis,
        workflow_score: score,
        readiness: readiness(score),
        counts: {supports: supports.length, challenges: challenges.length, human_validated_passages: validated.length, claims: claims.length, documents: documents.length, concepts: concepts.length, authors: authors.length, gaps: gaps.length},
        reading: {read: documents.filter(item => item.reading_status === 'lu').length, to_read: documents.filter(item => item.reading_status === 'a_lire').length, unplanned: documents.filter(item => item.reading_status === 'non_planifie').length},
        supports, challenges, validated_evidence: validated, claims, concepts, authors, documents, gaps,
        field_questions: fieldQuestions(hypothesis, gaps),
        actions: [
          {label: 'Examiner les passages', url: `/atelier-preuves?focus=${id}`},
          {label: 'Travailler les affirmations', url: `/affirmations?hypothesis=${id}`},
          {label: 'Discuter avec AIOS', url: `/aios-live?project=these&topic=${encodeURIComponent(`Confronte avec moi ${id}, ses preuves, ses objections et ses lacunes.`)}`}
        ]
      };
    });

    cache = {
      generated_at: new Date().toISOString(),
      source_project: hypothesisState.source_file || '',
      chain_note: hypothesisState.chain_note || '',
      hypotheses,
      counts: {
        precise_links: hypotheses.reduce((sum, item) => sum + item.supports.length + item.challenges.length, 0),
        unique_linked_passages: new Set(hypotheses.flatMap(item => [...item.supports, ...item.challenges]).map(item => item.id)).size,
        human_validated_passages: validatedItems.length,
        active_claims: activeClaims.length,
        documents_scanned: Number(candidateState.counts?.documents_scanned || 0),
        candidate_passages: Number(candidateState.counts?.total_candidates || 0)
      },
      policy: {
        read_only: true,
        automatic_scientific_validation: false,
        articulation_status: 'INFERENCE',
        human_validation_required: true,
        source_and_exact_passage_required: true,
        consensus_is_evidence: false,
        raw_participant_data_forbidden: true,
        workflow_score_is_not_scientific_validity: true
      }
    };
    cachedAt = Date.now();
    return cache;
  }
  return {build};
}

const defaultMatrix = createArgumentMatrix();
export const buildArgumentMatrix = input => defaultMatrix.build(input);

export const __test = {evidenceCard, workflowScore, gapsFor, fieldQuestions, readingIndex, documentReadingStatus};
