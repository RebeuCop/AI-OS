const HYPOTHESES = ['H1', 'H2', 'H3', 'H4'];

function list(value) {
  return Array.isArray(value) ? value : [];
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function hypothesisKey(entity = {}) {
  const id = String(entity.id || '').toUpperCase();
  const label = String(entity.label || '').toUpperCase();
  return HYPOTHESES.find(key => id === `HYPOTHESIS:${key}` || label.startsWith(`${key} `) || label.startsWith(`${key}·`) || label.startsWith(`${key} ·`)) || '';
}

function workflowScore({claims, acceptedClaims, evidence, verifiedEvidence, chapters, concepts}) {
  return Math.min(100,
    (claims > 0 ? 20 : 0) +
    (acceptedClaims > 0 ? 15 : 0) +
    (evidence > 0 ? 25 : 0) +
    (verifiedEvidence > 0 ? 20 : 0) +
    (chapters > 0 ? 10 : 0) +
    (concepts > 0 ? 10 : 0));
}

function readiness(score) {
  if (score >= 75) return 'étayée';
  if (score >= 40) return 'en construction';
  if (score > 0) return 'fragile';
  return 'à construire';
}

function relationConcepts(key, hypothesisEntity, links) {
  if (!hypothesisEntity) return [];
  const entities = new Map(list(links.entities).map(item => [item.id, item]));
  const values = [];
  for (const relation of list(links.relations)) {
    if (relation.source_id !== hypothesisEntity.id && relation.target_id !== hypothesisEntity.id) continue;
    const otherId = relation.source_id === hypothesisEntity.id ? relation.target_id : relation.source_id;
    const other = entities.get(otherId);
    if (other?.kind !== 'concept') continue;
    values.push({
      id: other.id,
      label: other.label,
      evidence_status: other.status || relation.status || 'INFERENCE',
      relation_state: relation.state || 'proposed',
      relation_status: relation.status || 'INFERENCE',
      hypothesis: key
    });
  }
  return [...new Map(values.map(item => [item.id, item])).values()];
}

function firstAction(key, warnings) {
  if (warnings.includes('Aucune affirmation formulée')) {
    return {label: 'Formuler une affirmation', url: `/affirmations?hypothesis=${key}`, kind: 'claim'};
  }
  if (warnings.some(item => item.includes('sans preuve'))) {
    return {label: 'Rattacher des preuves', url: `/atelier-preuves?bucket=${key}`, kind: 'evidence'};
  }
  if (warnings.includes('Aucun passage VERIFIED')) {
    return {label: 'Contrôler les passages', url: `/atelier-preuves?bucket=${key}`, kind: 'verification'};
  }
  if (warnings.includes('Aucun chapitre du manuscrit relié')) {
    return {label: 'Relier au manuscrit', url: '/couverture-these', kind: 'manuscript'};
  }
  return {label: 'Examiner la chaîne', url: `/affirmations?hypothesis=${key}`, kind: 'review'};
}

export function buildDoctoralCoherence({
  linkProvider,
  claimProvider,
  evidenceProvider,
  coverageProvider
} = {}) {
  if (![linkProvider, claimProvider, evidenceProvider, coverageProvider].every(provider => typeof provider === 'function')) {
    throw new Error('fournisseurs doctoraux incomplets');
  }
  const links = linkProvider();
  const claimState = claimProvider({includeArchive: false});
  const evidenceState = evidenceProvider();
  const coverage = coverageProvider();
  const claims = list(claimState.claims).filter(item => item.state !== 'rejected');
  const evidence = list(evidenceState.items).filter(item => ['accepted', 'corrected'].includes(item.decision) && item.validation_state === 'validated');
  const hypothesisEntities = new Map();
  for (const entity of list(links.entities)) {
    const key = hypothesisKey(entity);
    if (key && !hypothesisEntities.has(key)) hypothesisEntities.set(key, entity);
  }
  const usedEvidence = new Set(claims.flatMap(item => [...list(item.evidence_ids), ...list(item.counter_evidence_ids)]));
  const hypotheses = HYPOTHESES.map(key => {
    const entity = hypothesisEntities.get(key);
    const linkedClaims = claims.filter(item => list(item.hypotheses).includes(key));
    const directEvidence = evidence.filter(item => list(item.buckets).includes(key));
    const claimEvidence = linkedClaims.flatMap(item => list(item.evidence));
    const counterEvidence = linkedClaims.flatMap(item => list(item.counter_evidence));
    const allEvidence = [...new Map([...directEvidence, ...claimEvidence].map(item => [item.id, item])).values()];
    const verifiedEvidence = allEvidence.filter(item => item.source?.passage_status === 'VERIFIED');
    const chapters = unique([
      ...linkedClaims.flatMap(item => list(item.chapters)),
      ...list(coverage.hypotheses?.[key])
    ]);
    const graphConcepts = relationConcepts(key, entity, links);
    const concepts = unique([
      ...linkedClaims.flatMap(item => list(item.concepts)),
      ...graphConcepts.map(item => item.label)
    ]);
    const acceptedClaims = linkedClaims.filter(item => item.state === 'accepted');
    const claimsWithoutEvidence = linkedClaims.filter(item => !list(item.evidence_ids).length);
    const warnings = [];
    if (!linkedClaims.length) warnings.push('Aucune affirmation formulée');
    if (claimsWithoutEvidence.length) warnings.push(`${claimsWithoutEvidence.length} affirmation(s) sans preuve`);
    if (!allEvidence.length) warnings.push('Aucun passage retenu');
    else if (!verifiedEvidence.length) warnings.push('Aucun passage VERIFIED');
    if (!chapters.length) warnings.push('Aucun chapitre du manuscrit relié');
    if (!concepts.length) warnings.push('Aucun concept explicite');
    if (counterEvidence.length) warnings.push(`${counterEvidence.length} contre-preuve(s) à traiter`);
    const score = workflowScore({
      claims: linkedClaims.length,
      acceptedClaims: acceptedClaims.length,
      evidence: allEvidence.length,
      verifiedEvidence: verifiedEvidence.length,
      chapters: chapters.length,
      concepts: concepts.length
    });
    return {
      id: key,
      entity_id: entity?.id || `hypothesis:${key.toLowerCase()}`,
      label: entity?.label || key,
      hypothesis_status: entity?.status || 'INFERENCE',
      workflow_score: score,
      readiness: readiness(score),
      counts: {
        claims: linkedClaims.length,
        accepted_claims: acceptedClaims.length,
        claims_without_evidence: claimsWithoutEvidence.length,
        evidence: allEvidence.length,
        verified_evidence: verifiedEvidence.length,
        counter_evidence: counterEvidence.length,
        concepts: concepts.length,
        chapters: chapters.length
      },
      concepts: concepts.slice(0, 20),
      concept_relations: graphConcepts,
      chapters,
      claims: linkedClaims.map(item => ({
        id: item.id,
        statement: item.statement,
        status: item.status,
        state: item.state,
        evidence_count: list(item.evidence_ids).length,
        counter_count: list(item.counter_evidence_ids).length,
        chapters: list(item.chapters)
      })),
      warnings,
      next_action: firstAction(key, warnings)
    };
  });
  const orphanClaims = claims.filter(item => !list(item.hypotheses).length);
  const unassignedEvidence = evidence.filter(item => !list(item.buckets).some(bucket => HYPOTHESES.includes(bucket)));
  const unusedEvidence = evidence.filter(item => !usedEvidence.has(item.id));
  const chapterAlerts = list(coverage.chapters)
    .filter(item => item.score !== null && (item.gaps?.length || 0))
    .map(item => ({id: item.id, title: item.title, score: item.score, status: item.status, gaps: list(item.gaps)}));
  const actions = [
    ...hypotheses.filter(item => item.warnings.length).map(item => ({hypothesis: item.id, ...item.next_action})),
    ...(orphanClaims.length ? [{label: 'Rattacher les affirmations orphelines', url: '/affirmations', kind: 'claim', count: orphanClaims.length}] : []),
    ...(unusedEvidence.length ? [{label: 'Mobiliser les preuves encore inutilisées', url: '/atelier-preuves', kind: 'evidence', count: unusedEvidence.length}] : []),
    ...(chapterAlerts.length ? [{label: 'Traiter les lacunes du manuscrit', url: '/couverture-these', kind: 'manuscript', count: chapterAlerts.length}] : [])
  ].slice(0, 10);
  return {
    generated_at: new Date().toISOString(),
    workflow_score: Math.round(hypotheses.reduce((sum, item) => sum + item.workflow_score, 0) / HYPOTHESES.length),
    hypotheses,
    orphan_claims: orphanClaims.map(item => ({id: item.id, statement: item.statement, status: item.status, state: item.state})),
    unassigned_evidence: unassignedEvidence.map(item => ({id: item.id, title: item.source?.title || 'Passage', status: item.source?.passage_status || 'UNVERIFIED'})),
    unused_evidence_count: unusedEvidence.length,
    chapter_alerts: chapterAlerts,
    next_actions: actions,
    counts: {
      claims: claims.length,
      evidence: evidence.length,
      verified_evidence: evidence.filter(item => item.source?.passage_status === 'VERIFIED').length,
      concepts: unique(hypotheses.flatMap(item => item.concepts)).length,
      chapters_with_links: unique(hypotheses.flatMap(item => item.chapters)).length,
      orphan_claims: orphanClaims.length,
      unassigned_evidence: unassignedEvidence.length,
      unused_evidence: unusedEvidence.length,
      chapter_alerts: chapterAlerts.length
    },
    policy: {
      score_is_workflow_indicator_only: true,
      score_is_not_truth: true,
      relation_is_inference_until_validated: true,
      consensus_is_not_evidence: true,
      no_automatic_scientific_validation: true
    }
  };
}

export const __test = {hypothesisKey, workflowScore, readiness};
