const HYPOTHESES = ['H1', 'H2', 'H3', 'H4'];

function list(value) {
  return Array.isArray(value) ? value : [];
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}


function normalize(value) {
  return String(value || '').toLocaleLowerCase('fr').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function sentences(value) {
  return String(value || '').replace(/^---[\s\S]*?---/m, ' ').replace(/```[\s\S]*?```/g, ' ').split(/(?<=[.!?])\s+|\n+/).map(item => item.trim()).filter(item => item.length > 35);
}

function conceptRegistry(links, chapters) {
  const concepts = list(links.entities).filter(item => item.kind === 'concept').slice(0, 120);
  return concepts.map(concept => {
    const needle = normalize(concept.label), occurrences = [], definitions = [];
    for (const chapter of chapters) for (const sentence of sentences(chapter.content)) {
      const normalized = normalize(sentence);
      if (!needle || !normalized.includes(needle)) continue;
      const entry = {chapter_id:chapter.id, chapter_title:chapter.title, excerpt:sentence.slice(0, 420), url:`/manuscrit?chapter=${encodeURIComponent(chapter.id)}&topic=${encodeURIComponent(concept.label)}`};
      occurrences.push(entry);
      if (/\b(est|designe|signifie|correspond|renvoie|entendons|defini)\b/.test(normalized)) definitions.push(entry);
    }
    return {id:concept.id,label:concept.label,status:concept.status||'INFERENCE',occurrence_count:occurrences.length,definition_count:definitions.length,possible_definition_variation:unique(definitions.map(item => normalize(item.excerpt))).length>1,first_definition:definitions[0]||null,occurrences:occurrences.slice(0,12)};
  }).filter(item => item.occurrence_count || item.definition_count).sort((a,b) => b.occurrence_count-a.occurrence_count || a.label.localeCompare(b.label,'fr'));
}

function longitudinalView({links, manuscript, chapters, coverage, hypotheses}) {
  const issues=[];
  for (const chapter of chapters.filter(item => !['accueil','references'].includes(item.id))) {
    const covered=list(coverage.chapters).find(item => item.id===chapter.id);
    if (chapter.words < 250) issues.push({severity:'HIGH',kind:'volume',chapter_id:chapter.id,title:`${chapter.title} reste très peu développé`,detail:`${chapter.words} mots actuellement.`,url:`/manuscrit?chapter=${encodeURIComponent(chapter.id)}`});
    if (!chapter.citations.length && chapter.words >= 80) issues.push({severity:'MEDIUM',kind:'citation',chapter_id:chapter.id,title:`Aucune citation structurée dans ${chapter.title}`,detail:'Le contrôle signale une absence de clé bibliographique, pas une absence certaine de source dans le raisonnement.',url:`/manuscrit?chapter=${encodeURIComponent(chapter.id)}`});
    for (const gap of list(covered?.gaps).slice(0,5)) issues.push({severity:covered?.score<20?'HIGH':'MEDIUM',kind:'coverage',chapter_id:chapter.id,title:gap,detail:`Lacune repérée dans ${chapter.title}.`,url:`/manuscrit?chapter=${encodeURIComponent(chapter.id)}`});
  }
  for (const key of list(manuscript.evidence?.missing_keys)) issues.push({severity:'HIGH',kind:'bibliography',title:`Citation @${key} absente de la bibliographie`,detail:'La clé est utilisée dans le manuscrit mais aucune entrée correspondante ne figure dans references.bib.',url:'/manuscrit?chapter=references'});
  for (const key of list(manuscript.evidence?.unused_keys)) issues.push({severity:'LOW',kind:'bibliography',title:`Référence @${key} encore inutilisée`,detail:'La référence existe dans la bibliographie mais ne figure dans aucun chapitre.',url:'/manuscrit?chapter=references'});
  for (const hypothesis of hypotheses.filter(item => !item.chapters.length)) issues.push({severity:'HIGH',kind:'alignment',title:`${hypothesis.id} sans chapitre relié`,detail:'La relation doit être explicitée et validée par Elyès avant de compter comme cohérence scientifique.',url:`/affirmations?hypothesis=${hypothesis.id}`});
  const lexicon=conceptRegistry(links,chapters);
  for(const concept of lexicon.filter(item=>item.possible_definition_variation)) issues.push({severity:'MEDIUM',kind:'concept',title:`Définition possiblement variable : ${concept.label}`,detail:`${concept.definition_count} formulations détectées. Vérifier si elles sont compatibles ou contextuelles.`,url:concept.first_definition?.url||'/manuscrit'});
  const order={HIGH:0,MEDIUM:1,LOW:2}; issues.sort((a,b)=>order[a.severity]-order[b.severity]||a.title.localeCompare(b.title,'fr'));
  return {generated_at:new Date().toISOString(),mode:'DETERMINISTIC_ON_DEMAND',chapters:chapters.map(chapter=>({id:chapter.id,title:chapter.title,words:chapter.words,citations:chapter.citations.length,updated_at:chapter.updated_at,url:`/manuscrit?chapter=${encodeURIComponent(chapter.id)}`})),concept_lexicon:lexicon,issues,counts:{high:issues.filter(item=>item.severity==='HIGH').length,medium:issues.filter(item=>item.severity==='MEDIUM').length,low:issues.filter(item=>item.severity==='LOW').length,concepts:lexicon.length,unused_bibliography:list(manuscript.evidence?.unused_keys).length,missing_bibliography:list(manuscript.evidence?.missing_keys).length},v4_alignment:{status:'HUMAN_REVIEW_REQUIRED',note:'AIOS ne désigne pas automatiquement un document comme version V4 canonique. La comparaison exige une version de référence explicitement validée par Elyès.'},policy:{model_used:false,automatic_run:false,no_manuscript_write:true,signals_are_not_scientific_validation:true}};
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
  coverageProvider,
  manuscriptProvider,
  chapterProvider
} = {}) {
  if (![linkProvider, claimProvider, evidenceProvider, coverageProvider].every(provider => typeof provider === 'function')) {
    throw new Error('fournisseurs doctoraux incomplets');
  }
  const links = linkProvider();
  const claimState = claimProvider({includeArchive: false});
  const evidenceState = evidenceProvider();
  const coverage = coverageProvider();
  const manuscript = typeof manuscriptProvider === 'function' ? manuscriptProvider() : null;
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
  const manuscriptChapters = manuscript && typeof chapterProvider === 'function' ? list(manuscript.chapters).map(item => ({...item,content:chapterProvider(item.id)?.content||''})) : [];
  return {
    generated_at: new Date().toISOString(),
    workflow_score: Math.round(hypotheses.reduce((sum, item) => sum + item.workflow_score, 0) / HYPOTHESES.length),
    hypotheses,
    orphan_claims: orphanClaims.map(item => ({id: item.id, statement: item.statement, status: item.status, state: item.state})),
    unassigned_evidence: unassignedEvidence.map(item => ({id: item.id, title: item.source?.title || 'Passage', status: item.source?.passage_status || 'UNVERIFIED'})),
    unused_evidence_count: unusedEvidence.length,
    chapter_alerts: chapterAlerts,
    next_actions: actions,
    longitudinal: manuscript ? longitudinalView({links,manuscript,chapters:manuscriptChapters,coverage,hypotheses}) : null,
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
