import {listEvidenceCandidates} from './evidence-workshop.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';
import {getThesisLinkState} from './thesis-links.mjs';

const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom))/i;
function text(value,limit=500){return String(value??'').trim().slice(0,limit)}
function safeItems(provider,fallback,errors,label){try{return provider()}catch(error){errors.push({source:label,error:text(error.message,500)});return fallback}}
function sortItems(items){return items.sort((a,b)=>Number(a.priority)-Number(b.priority)||String(b.updated_at||'').localeCompare(String(a.updated_at||''))||a.title.localeCompare(b.title,'fr'))}

export function buildScientificReviewQueue(options={}){
  const errors=[];
  const evidence=safeItems(options.evidenceProvider||(()=>listEvidenceCandidates({limit:220})),{candidates:[]},errors,'passages');
  const claims=safeItems(options.claimProvider||(()=>getClaimRegistryState({includeArchive:false})),{claims:[]},errors,'affirmations');
  const links=safeItems(options.linkProvider||getThesisLinkState,{entities:[],relations:[]},errors,'liaisons');
  const podcasts=safeItems(options.podcastProvider||(()=>({episodes:[]})),{episodes:[]},errors,'podcasts');
  const items=[];

  for(const candidate of (evidence.candidates||[]).filter(item=>(item.decision||'pending')==='pending').slice(0,120)){
    const source=candidate.source||{};if(SENSITIVE.test(source.title||''))continue;
    items.push({id:candidate.id,category:'passage',priority:2,status:source.passage_status||'UNVERIFIED',title:source.title||'Passage documentaire',summary:'Passage à accepter, corriger ou rejeter et à rattacher à H1–H4, la méthodologie ou la problématique.',detail:[source.page?'p. '+source.page:'',source.doi?'DOI '+source.doi:''].filter(Boolean).join(' · '),url:'/atelier-preuves?report='+encodeURIComponent(source.report_id||'')+'&passage='+encodeURIComponent(source.passage_id||''),updated_at:null});
  }
  for(const episode of (podcasts.episodes||[]).filter(item=>['review_blocked','awaiting_review'].includes(item.status)).slice(0,60)){
    const blocked=episode.status==='review_blocked';
    items.push({id:episode.id,category:'podcast',priority:blocked?1:3,status:blocked?'BLOCKED':'READY_FOR_REVIEW',title:episode.title||'Podcast sans titre',summary:blocked?(Number(episode.audit_totals?.blocking||0)+' segment(s) à corriger ou autoriser si les réserves sont uniquement pédagogiques.'):'Audit passé : écoute du transcript et validation humaine requises avant synthèse audio.',detail:(episode.input?.duration_minutes||'—')+' min · '+(episode.input?.level||'doctoral'),url:'/podcasts?episode='+encodeURIComponent(episode.id),updated_at:episode.updated_at||episode.created_at||null});
  }
  for(const claim of (claims.claims||[]).filter(item=>item.state==='review').slice(0,100)){
    items.push({id:claim.id,category:'affirmation',priority:claim.status==='CONTRADICTED'?1:3,status:claim.status||'UNVERIFIED',title:text(claim.statement,220)||'Affirmation à examiner',summary:(claim.assessment?.support_count||0)+' preuve(s) · '+(claim.assessment?.counter_count||0)+' contre-preuve(s) · statut conseillé '+(claim.assessment?.recommended_status||'UNVERIFIED')+'.',detail:(claim.hypotheses||[]).join(' · '),url:'/affirmations?id='+encodeURIComponent(claim.id),updated_at:claim.updated_at||null});
  }
  const entityMap=new Map((links.entities||[]).map(item=>[item.id,item]));
  for(const relation of (links.relations||[]).filter(item=>item.state==='proposed').slice(0,100)){
    const source=entityMap.get(relation.source_id),target=entityMap.get(relation.target_id);
    if(SENSITIVE.test((source?.label||'')+' '+(target?.label||'')))continue;
    items.push({id:relation.id,category:'liaison',priority:4,status:relation.status||'INFERENCE',title:(source?.label||relation.source_id||'Élément')+' → '+(target?.label||relation.target_id||'Élément'),summary:text(relation.reason,360)||'Relation conceptuelle proposée par AIOS à contrôler.',detail:relation.type||'relates_to',url:'/liaisons?relation='+encodeURIComponent(relation.id),updated_at:relation.updated_at||null});
  }
  sortItems(items);
  const categories={passage:items.filter(item=>item.category==='passage').length,podcast:items.filter(item=>item.category==='podcast').length,affirmation:items.filter(item=>item.category==='affirmation').length,liaison:items.filter(item=>item.category==='liaison').length};
  return {generated_at:new Date().toISOString(),items,counts:{total:items.length,urgent:items.filter(item=>item.priority===1).length,...categories},errors,policy:{human_decision_required:true,automatic_scientific_validation:false,authorization_is_not_validation:true,model_consensus_is_evidence:false,provenance_required:true,raw_participant_data_forbidden:true}};
}
