import {listEvidenceCandidates, getEvidenceWorkshopState} from './evidence-workshop.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';

const HYPOTHESES = Object.freeze(['H1', 'H2', 'H3', 'H4']);
const COUNTER_RELATIONS = new Set(['CHALLENGES', 'MIXED']);
const SENSITIVE = /(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom))/i;
const list = value => Array.isArray(value) ? value : [];
const unique = values => [...new Set(values.filter(Boolean))];
const clip = (value, limit = 620) => {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit - 1).replace(/\s+\S*$/, '') + '…' : clean;
};

function hypothesisLinks(candidate = {}) {
  return list(candidate.articulation?.links).filter(link => HYPOTHESES.includes(link.hypothesis));
}

function suggestedChapter(item, candidate, hypotheses) {
  const buckets = new Set(list(item.buckets));
  const searchable = `${item.corrected_relevance || ''} ${item.researcher_note || ''} ${candidate?.relevance || ''}`;
  if (buckets.has('methodology') || /\b(?:méthod|entretien|enquête|échantillon|terrain|questionnaire|observation)\w*/i.test(searchable)) {
    return {id: 'methodologie', label: 'Méthodologie', status: 'INFERENCE', reason: 'Le passage est rattaché à la méthode ou contient des indices méthodologiques.'};
  }
  if (buckets.has('problematic')) return {id: 'problematique', label: 'Problématique', status: 'INFERENCE', reason: 'Le rattachement validé concerne la problématisation.'};
  if (hypotheses.some(id => ['H2', 'H3', 'H4'].includes(id))) return {id: 'discussion', label: 'Discussion', status: 'INFERENCE', reason: 'Le passage met potentiellement en relation une hypothèse et un mécanisme explicatif.'};
  if (hypotheses.includes('H1')) return {id: 'resultats', label: 'Résultats', status: 'INFERENCE', reason: 'Le passage peut servir à confronter H1 aux matériaux et aux usages observés.'};
  return {id: 'cadre-theorique', label: 'Cadre théorique', status: 'INFERENCE', reason: 'Aucun emplacement n’est certain ; le cadre théorique est proposé pour examen.'};
}

function sourceCard(candidate) {
  const source = candidate?.source || {};
  return {
    evidence_id: candidate?.id || '', title: source.title || 'Document sans titre', authors: list(source.authors), year: source.year || '',
    page: source.page ?? null, quote: clip(source.quote, 560), relation_type: hypothesisLinks(candidate)[0]?.relation_type || '',
    reader_url: `/lecteur-document?report=${encodeURIComponent(source.report_id || '')}&passage=${encodeURIComponent(source.passage_id || '')}`
  };
}

function counterEvidence(candidates, evidenceId, hypotheses) {
  return list(candidates).filter(candidate => candidate.id !== evidenceId && (!candidate.quality || candidate.quality.level === 'exploitable') && candidate.source?.source_identifiable === true && candidate.source?.quote &&
    hypothesisLinks(candidate).some(link => hypotheses.includes(link.hypothesis) && COUNTER_RELATIONS.has(link.relation_type)))
    .sort((a, b) => Number(b.priority?.score || 0) - Number(a.priority?.score || 0)).slice(0, 3).map(sourceCard);
}

function buildDossier(item, candidate, claims, candidates, manuscriptQueue) {
  const links = hypothesisLinks(candidate);
  const hypotheses = unique([...list(item.buckets).filter(value => HYPOTHESES.includes(value)), ...links.map(link => link.hypothesis)]).slice(0, 2);
  const concepts = unique([...list(candidate?.suggested_concepts), ...links.flatMap(link => list(link.concepts))]).slice(0, 10);
  const existingClaims = list(claims).filter(claim => list(claim.evidence_ids).includes(item.id));
  const counters = counterEvidence(candidates, item.id, hypotheses);
  const placement = suggestedChapter(item, candidate, hypotheses);
  const prepared = list(manuscriptQueue).filter(entry => entry.evidence_id === item.id);
  const statementSeed = clip(item.corrected_relevance || item.researcher_note || candidate?.relevance || '', 900);
  const params = new URLSearchParams({evidence: item.id});
  if (hypotheses[0]) params.set('hypothesis', hypotheses[0]);
  params.set('chapter', placement.id);
  return {
    id: `post-validation:${item.id}`,
    evidence_id: item.id,
    source: {...item.source, quote: clip(item.source?.quote, 760), reader_url: `/lecteur-document?report=${encodeURIComponent(item.source?.report_id || '')}&passage=${encodeURIComponent(item.source?.passage_id || '')}`},
    decision: item.decision,
    validated_at: item.validated_at,
    hypotheses,
    concepts,
    articulation: links.map(link => ({hypothesis: link.hypothesis, relation_type: link.relation_type, status: 'INFERENCE', reason: clip(link.reason), limit: clip(link.limit), counterpoint: clip(link.counterpoint)})),
    claim_proposal: {
      statement_seed: statementSeed,
      status: 'INFERENCE',
      existing_claims: existingClaims.map(claim => ({id: claim.id, statement: claim.statement, status: claim.status, state: claim.state})),
      requires_human_formulation: true,
      url: `/affirmations?${params.toString()}`
    },
    counter_evidence: counters,
    placement: {...placement, url: `/panier-redaction?evidence=${encodeURIComponent(item.id)}&chapter=${encodeURIComponent(placement.id)}`},
    manuscript_preparations: prepared,
    matrix_url: `/matrice-argumentative${hypotheses[0] ? `?hypothesis=${encodeURIComponent(hypotheses[0])}` : ''}`,
    next_action: existingClaims.length ? (counters.length ? 'Examiner la place dans le manuscrit.' : 'Rechercher une contre-preuve avant rédaction.') : 'Formuler et valider personnellement une affirmation.',
    status: prepared.length ? 'PREPARED' : existingClaims.length ? 'CLAIMED' : 'TO_FORMULATE'
  };
}

export function createPostValidationPipeline({
  workshopProvider = getEvidenceWorkshopState,
  candidateProvider = () => listEvidenceCandidates({limit: 1200}),
  claimProvider = () => getClaimRegistryState({includeArchive: false}),
  cacheTtlMs = 60_000
} = {}) {
  let cache = null;
  let cachedAt = 0;
  function build({refresh = false} = {}) {
    if (!refresh && cache && Date.now() - cachedAt < cacheTtlMs) return cache;
    const workshop = workshopProvider() || {items: [], manuscript_queue: []};
    const validated = list(workshop.items).filter(item => ['accepted', 'corrected'].includes(item.decision) && item.validation_state === 'validated' && !SENSITIVE.test(`${item.source?.title || ''} ${item.researcher_note || ''}`));
    let candidates = [];
    let claims = [];
    const errors = [];
    if (validated.length) {
      try { candidates = list(candidateProvider()?.candidates); } catch (error) { errors.push({stage: 'passages', error: clip(error.message, 260)}); }
      try { claims = list(claimProvider()?.claims); } catch (error) { errors.push({stage: 'affirmations', error: clip(error.message, 260)}); }
    }
    const byId = new Map(candidates.map(item => [item.id, item]));
    const dossiers = validated.map(item => buildDossier(item, byId.get(item.id), claims, candidates, workshop.manuscript_queue));
    cache = {
      generated_at: new Date().toISOString(), dossiers,
      counts: {
        total: dossiers.length,
        to_formulate: dossiers.filter(item => item.status === 'TO_FORMULATE').length,
        with_claim: dossiers.filter(item => item.claim_proposal.existing_claims.length).length,
        with_counter_evidence: dossiers.filter(item => item.counter_evidence.length).length,
        without_counter_evidence: dossiers.filter(item => !item.counter_evidence.length).length,
        prepared_for_manuscript: dossiers.filter(item => item.manuscript_preparations.length).length
      },
      errors,
      policy: {
        read_only_preparation: true,
        proposals_are_inference: true,
        automatic_claim_creation: false,
        automatic_manuscript_insertion: false,
        human_confirmation_required: true,
        model_consensus_is_evidence: false,
        raw_participant_data_forbidden: true
      }
    };
    cachedAt = Date.now();
    return cache;
  }
  return {build};
}

const defaultPipeline = createPostValidationPipeline();
export const buildPostValidationPipeline = input => defaultPipeline.build(input);
export const __test = {suggestedChapter, counterEvidence, hypothesisLinks};
