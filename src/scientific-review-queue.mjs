import {getEvidenceWorkshopState, listEvidenceCandidates} from './evidence-workshop.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';
import {getThesisLinkState} from './thesis-links.mjs';

const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom))/i;
function text(value,limit=500){return String(value??'').trim().slice(0,limit)}
function safeItems(provider,fallback,errors,label){try{return provider()}catch(error){errors.push({source:label,error:text(error.message,500)});return fallback}}
function sortItems(items){return items.sort((a,b)=>Number(a.priority)-Number(b.priority)||Number(b.usefulness_percent||0)-Number(a.usefulness_percent||0)||String(b.updated_at||'').localeCompare(String(a.updated_at||''))||a.title.localeCompare(b.title,'fr'))}
function dailyFocus(items,limit=5){
  const selected=[],seenDocuments=new Set(),reviewable=items.filter(item=>['review','robot'].includes(item.stage));
  const scientific=reviewable.filter(item=>item.category!=='passage'||item.source?.document_role!=='working_document');
  for(const item of scientific){
    const documentKey=item.source?.report_id||item.source?.library_id||item.title;
    if(seenDocuments.has(documentKey))continue;
    selected.push(item);seenDocuments.add(documentKey);
    if(selected.length>=limit)return selected;
  }
  for(const item of reviewable){
    const documentKey=item.source?.report_id||item.source?.library_id||item.title;
    if(selected.includes(item)||seenDocuments.has(documentKey))continue;
    selected.push(item);seenDocuments.add(documentKey);
    if(selected.length>=limit)return selected;
  }
  for(const item of reviewable){if(selected.includes(item))continue;selected.push(item);if(selected.length>=limit)break}
  return selected;
}

export function buildScientificReviewQueue(options={}){
  const errors=[];
  const evidence=safeItems(options.evidenceProvider||(()=>listEvidenceCandidates({limit:220})),{candidates:[]},errors,'passages');
  const workshop=safeItems(options.workshopProvider||getEvidenceWorkshopState,{items:[],manuscript_queue:[]},errors,'validation humaine');
  const claims=safeItems(options.claimProvider||(()=>getClaimRegistryState({includeArchive:false})),{claims:[]},errors,'affirmations');
  const links=safeItems(options.linkProvider||getThesisLinkState,{entities:[],relations:[]},errors,'liaisons');
  const podcasts=safeItems(options.podcastProvider||(()=>({episodes:[]})),{episodes:[]},errors,'podcasts');
  const items=[];

  for(const candidate of (evidence.candidates||[]).filter(item=>(item.decision||'pending')==='pending').slice(0,220)){
    const source=candidate.source||{};if(SENSITIVE.test(source.title||''))continue;
    const robot=source.passage_status==='VERIFIED';
    items.push({id:candidate.id,category:'passage',stage:robot?'robot':'review',priority:robot?2:1,status:robot?'VERIFIED_ROBOT':(source.passage_status||'UNVERIFIED'),title:source.title||'Passage documentaire',summary:robot?'Passage localisé par le robot, en attente de la validation personnelle d’Elyès.':'Passage à examiner avant toute utilisation scientifique.',detail:[source.page?'p. '+source.page:'',source.doi?'DOI '+source.doi:''].filter(Boolean).join(' · '),source,citation_draft:candidate.citation_draft||'',buckets:candidate.buckets||[],usefulness_percent:Number(candidate.usefulness_percent||0),url:'/atelier-preuves?report='+encodeURIComponent(source.report_id||'')+'&passage='+encodeURIComponent(source.passage_id||''),updated_at:null});
  }
  const validated=new Map((workshop.items||[]).filter(item=>['accepted','corrected'].includes(item.decision)).map(item=>[item.id,item]));
  const preparedByEvidence=new Map();
  for(const entry of workshop.manuscript_queue||[]){if(!preparedByEvidence.has(entry.evidence_id))preparedByEvidence.set(entry.evidence_id,[]);preparedByEvidence.get(entry.evidence_id).push(entry)}
  for(const item of validated.values()){
    const source=item.source||{};if(SENSITIVE.test(source.title||''))continue;
    const prepared=preparedByEvidence.get(item.id)||[];
    if(prepared.length){for(const entry of prepared)items.push({id:entry.id,evidence_id:item.id,category:'passage',stage:'ready',priority:4,status:entry.status||'PROPOSED',title:source.title||'Preuve prête à insérer',summary:'Preuve validée par Elyès et préparée pour un chapitre. L’insertion reste manuelle et réversible.',detail:[source.page?'p. '+source.page:'',entry.chapter_id||''].filter(Boolean).join(' · '),source,citation_draft:item.citation_draft||'',buckets:item.buckets||[],chapter_id:entry.chapter_id,url:'/panier-redaction?evidence='+encodeURIComponent(item.id)+'&chapter='+encodeURIComponent(entry.chapter_id||''),updated_at:entry.updated_at||entry.prepared_at||null})}
    else items.push({id:item.id,category:'passage',stage:'human',priority:3,status:'VERIFIED_HUMAN',title:source.title||'Preuve validée par Elyès',summary:item.corrected_relevance||item.researcher_note||'Passage contrôlé et retenu par Elyès.',detail:[source.page?'p. '+source.page:'',source.doi?'DOI '+source.doi:''].filter(Boolean).join(' · '),source,citation_draft:item.citation_draft||'',buckets:item.buckets||[],url:'/atelier-preuves?report='+encodeURIComponent(source.report_id||'')+'&passage='+encodeURIComponent(source.passage_id||''),updated_at:item.updated_at||item.validated_at||null});
  }
  for(const episode of (podcasts.episodes||[]).filter(item=>['review_blocked','awaiting_review'].includes(item.status)).slice(0,60)){
    const blocked=episode.status==='review_blocked';
    items.push({id:episode.id,category:'podcast',stage:'review',priority:blocked?1:3,status:blocked?'BLOCKED':'READY_FOR_REVIEW',title:episode.title||'Podcast sans titre',summary:blocked?(Number(episode.audit_totals?.blocking||0)+' segment(s) à corriger ou autoriser si les réserves sont uniquement pédagogiques.'):'Audit passé : écoute du transcript et validation humaine requises avant synthèse audio.',detail:(episode.input?.duration_minutes||'—')+' min · '+(episode.input?.level||'doctoral'),url:'/podcasts?episode='+encodeURIComponent(episode.id),updated_at:episode.updated_at||episode.created_at||null});
  }
  for(const claim of (claims.claims||[]).filter(item=>item.state==='review').slice(0,100)){
    items.push({id:claim.id,category:'affirmation',stage:'review',priority:claim.status==='CONTRADICTED'?1:3,status:claim.status||'UNVERIFIED',title:text(claim.statement,220)||'Affirmation à examiner',summary:(claim.assessment?.support_count||0)+' preuve(s) · '+(claim.assessment?.counter_count||0)+' contre-preuve(s) · statut conseillé '+(claim.assessment?.recommended_status||'UNVERIFIED')+'.',detail:(claim.hypotheses||[]).join(' · '),url:'/affirmations?id='+encodeURIComponent(claim.id),updated_at:claim.updated_at||null});
  }
  const entityMap=new Map((links.entities||[]).map(item=>[item.id,item]));
  for(const relation of (links.relations||[]).filter(item=>item.state==='proposed').slice(0,100)){
    const source=entityMap.get(relation.source_id),target=entityMap.get(relation.target_id);
    if(SENSITIVE.test((source?.label||'')+' '+(target?.label||'')))continue;
    items.push({id:relation.id,category:'liaison',stage:'review',priority:4,status:relation.status||'INFERENCE',title:(source?.label||relation.source_id||'Élément')+' → '+(target?.label||relation.target_id||'Élément'),summary:text(relation.reason,360)||'Relation conceptuelle proposée par AIOS à contrôler.',detail:relation.type||'relates_to',url:'/liaisons?relation='+encodeURIComponent(relation.id),updated_at:relation.updated_at||null});
  }
  sortItems(items);
  const categories={passage:items.filter(item=>item.category==='passage').length,podcast:items.filter(item=>item.category==='podcast').length,affirmation:items.filter(item=>item.category==='affirmation').length,liaison:items.filter(item=>item.category==='liaison').length};
  const stages={review:items.filter(item=>(item.stage||'review')==='review').length,robot:items.filter(item=>item.stage==='robot').length,human:items.filter(item=>item.stage==='human').length,ready:items.filter(item=>item.stage==='ready').length};
  const daily_focus=dailyFocus(items,5);
  return {generated_at:new Date().toISOString(),items,daily_focus,counts:{total:items.length,daily:daily_focus.length,urgent:items.filter(item=>item.priority===1).length,...categories,...stages,rejected:(workshop.items||[]).filter(item=>item.decision==='rejected').length},errors,policy:{human_decision_required:true,automatic_scientific_validation:false,authorization_is_not_validation:true,robot_verification_is_not_human_validation:true,model_consensus_is_evidence:false,provenance_required:true,raw_participant_data_forbidden:true,daily_focus_limit:5}};
}
