import crypto from 'node:crypto';
import {CLAIM_CHAPTERS, CLAIM_HYPOTHESES, CLAIM_KINDS, getClaimRegistryState} from './claim-registry.mjs';
import {getEvidenceWorkshopState} from './evidence-workshop.mjs';

const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|verbatim(?:s)?[_ -]?brut|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom)|enseignant(?:e)?[_ -]?interrog(?:é|e)[^\n]{0,60}(?:nom|adresse|téléphone|telephone|mail|email))/i;
const HYPOTHESES=new Set(CLAIM_HYPOTHESES),CHAPTERS=new Set(CLAIM_CHAPTERS),KINDS=new Set(Object.keys(CLAIM_KINDS));
const text=(value,limit=4000)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,limit);
const unique=(value,allowed=null,limit=30)=>[...new Set((Array.isArray(value)?value:[]).map(item=>text(item,180)).filter(item=>item&&(!allowed||allowed.has(item))))].slice(0,limit);
const fingerprint=value=>text(value,3000).toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const candidateId=(statement,ids)=>'candidate:'+crypto.createHash('sha256').update(fingerprint(statement)+'|'+ids.sort().join('|')).digest('hex').slice(0,20);

function parseJson(value){
  const raw=String(value??'').replace(/^\uFEFF/,'').trim().replace(/^\`\`\`(?:json)?/i,'').replace(/\`\`\`$/,'').trim();
  try{return JSON.parse(raw)}catch{}
  const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
  if(start>=0&&end>start)return JSON.parse(raw.slice(start,end+1));
  throw new Error('réponse structurée illisible');
}

function validatedEvidence(provider=getEvidenceWorkshopState){
  return (provider()?.items||[]).filter(item=>['accepted','corrected'].includes(item.decision)&&item.validation_state==='validated'&&item.id&&item.source?.quote);
}

function impliedLinks(items){
  const hypotheses=unique(items.flatMap(item=>[...(item.buckets||[]),...(item.suggested_hypotheses||[])]),HYPOTHESES,4);
  const chapters=[];
  if(items.some(item=>(item.buckets||[]).includes('methodology')))chapters.push('methodologie');
  if(items.some(item=>(item.buckets||[]).includes('problematic')))chapters.push('problematique');
  if(hypotheses.length)chapters.push('cadre-theorique');
  return {hypotheses,chapters:unique(chapters,CHAPTERS,7)};
}

function publicEvidence(item){
  return {id:item.id,decision:item.decision,source:item.source,citation_draft:item.citation_draft||'',researcher_note:item.researcher_note||'',corrected_relevance:item.corrected_relevance||''};
}

function fallbackCandidate(item){
  const quote=text(item.source?.quote,430);
  return {statement:`Le passage retenu dans « ${text(item.source?.title||'la source',180)} » indique que : « ${quote} »`,kind:'argument',evidence_ids:[item.id],concepts:[],...impliedLinks([item]),rationale:'Formulation de secours strictement descriptive, produite à partir du passage validé sans généralisation au-delà de la source.'};
}

function normalizeCandidate(raw,available,existing){
  const availableMap=new Map(available.map(item=>[item.id,item]));
  let evidenceIds=unique(raw?.evidence_ids,null,12).filter(id=>availableMap.has(id));
  if(!evidenceIds.length&&available.length===1)evidenceIds=[available[0].id];
  if(!evidenceIds.length)return null;
  const statement=text(raw?.statement,900);
  if(statement.length<20||SENSITIVE.test(statement)||existing.has(fingerprint(statement)))return null;
  const items=evidenceIds.map(id=>availableMap.get(id)),implied=impliedLinks(items);
  const hypotheses=unique([...(raw?.hypotheses||[]),...implied.hypotheses],HYPOTHESES,4);
  const chapters=unique([...(raw?.chapters||[]),...implied.chapters],CHAPTERS,7);
  const verified=items.some(item=>item.source?.passage_status==='VERIFIED');
  return {
    id:candidateId(statement,evidenceIds),
    statement,
    kind:KINDS.has(raw?.kind)?raw.kind:'argument',
    kind_label:CLAIM_KINDS[KINDS.has(raw?.kind)?raw.kind:'argument'],
    status:'INFERENCE',
    state:'review',
    hypotheses,
    concepts:unique(raw?.concepts,null,16),
    chapters,
    rationale:text(raw?.rationale,1800)||'Relation proposée par le modèle local à contrôler passage par passage.',
    evidence_ids:evidenceIds,
    counter_evidence_ids:[],
    evidence:items.map(publicEvidence),
    suggested_status_after_human_review:verified?'VERIFIED':'PARTIAL',
    generated_by:'local_model',
    saved:false,
    warning:'Proposition de formulation uniquement. Le modèle local ne constitue pas une preuve et aucune validation automatique n’est effectuée.'
  };
}

export async function generateClaimCandidates(input={},options={}){
  const evidenceProvider=options.evidenceProvider||getEvidenceWorkshopState,claimProvider=options.claimProvider||getClaimRegistryState,chat=options.chat;
  const all=validatedEvidence(evidenceProvider),requested=unique(input.evidence_ids,null,12);
  const activeClaims=claimProvider({includeArchive:false})?.claims||[];
  const used=new Set(activeClaims.flatMap(item=>[...(item.evidence_ids||[]),...(item.counter_evidence_ids||[])]));
  const selected=(requested.length?all.filter(item=>requested.includes(item.id)):all.filter(item=>!used.has(item.id))).slice(0,12);
  if(!selected.length)return {generated_at:new Date().toISOString(),candidates:[],diagnostics:{validated_available:all.length,selected:0,already_linked:used.size,fallback_used:false},policy:{local_model_only:true,candidates_are_not_claims:true,human_confirmation_required:true,automatic_validation:false,consensus_is_evidence:false}};
  if(SENSITIVE.test(JSON.stringify(selected.map(item=>({source:item.source,note:item.researcher_note,correction:item.corrected_relevance})))))throw new Error('contenu sensible refusé pour la génération de candidats');
  const maximum=Math.max(1,Math.min(Number(input.max_candidates||4),6));
  const payload=selected.map(item=>({id:item.id,decision:item.decision,buckets:item.buckets||[],suggested_hypotheses:item.suggested_hypotheses||[],researcher_note:text(item.researcher_note,900),corrected_relevance:text(item.corrected_relevance,900),source:{title:text(item.source?.title,300),authors:item.source?.authors||[],year:item.source?.year||'',page:item.source?.page??null,doi:item.source?.doi||'',passage_status:item.source?.passage_status||'UNVERIFIED',quote:text(item.source?.quote,1800)}}));
  const system=`Tu aides un doctorant en sociologie à formuler des affirmations candidates à partir de passages déjà validés humainement.
Règles absolues :
- utilise uniquement les passages JSON fournis ;
- n'invente aucune source, page, citation, donnée, auteur ou résultat ;
- une formulation doit rester strictement proportionnée au passage, sans généralisation abusive ;
- les liens vers H1-H4, concepts et chapitres sont des inférences à contrôler ;
- le consensus de modèles n'est jamais une preuve ;
- n'écris aucune donnée personnelle ;
- retourne uniquement un objet JSON conforme : {"candidates":[{"statement":"...","kind":"argument|definition|interpretation|hypothesis|methodology|finding","evidence_ids":["id exact"],"hypotheses":["H1"],"concepts":["..."],"chapters":["introduction|problematique|cadre-theorique|methodologie|resultats|discussion|conclusion"],"rationale":"Pourquoi le passage soutient précisément cette formulation et quelles limites conserver."}]}.`;
  const user=`Produis au maximum ${maximum} affirmations candidates distinctes. Chaque evidence_id doit être recopié exactement depuis ces preuves validées :\n${JSON.stringify(payload)}`;
  let raw=[],fallbackUsed=false,modelError='';
  try{
    if(typeof chat!=='function')throw new Error('moteur local non fourni');
    const parsed=parseJson(await chat({system,user,maxTokens:2200}));
    raw=Array.isArray(parsed?.candidates)?parsed.candidates.slice(0,maximum):[];
  }catch(error){modelError=text(error.message,300)}
  const existing=new Set(activeClaims.map(item=>fingerprint(item.statement)));
  let candidates=raw.map(item=>normalizeCandidate(item,selected,existing)).filter(Boolean);
  if(!candidates.length&&(!raw.length||modelError)){
    fallbackUsed=true;
    candidates=selected.slice(0,maximum).map(fallbackCandidate).map(item=>normalizeCandidate(item,selected,existing)).filter(Boolean);
  }
  const seen=new Set();
  candidates=candidates.filter(item=>!seen.has(item.id)&&(seen.add(item.id),true)).slice(0,maximum);
  return {generated_at:new Date().toISOString(),candidates,diagnostics:{validated_available:all.length,selected:selected.length,already_linked:used.size,fallback_used:fallbackUsed,model_error:modelError||null},policy:{local_model_only:true,candidates_are_not_claims:true,human_confirmation_required:true,automatic_validation:false,consensus_is_evidence:false,source_documents_sent_to_model:false,validated_passage_extracts_only:true}};
}

export const __test={parseJson,fingerprint,normalizeCandidate,validatedEvidence};
