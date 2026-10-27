import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {getEvidenceWorkshopState} from './evidence-workshop.mjs';

export const CLAIM_STATUSES=Object.freeze(['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED']);
export const CLAIM_KINDS=Object.freeze({argument:'Argument de thèse',definition:'Définition conceptuelle',interpretation:'Interprétation',hypothesis:'Hypothèse de travail',methodology:'Choix méthodologique',finding:'Résultat empirique'});
export const CLAIM_STATES=Object.freeze(['draft','review','accepted','rejected']);
export const CLAIM_HYPOTHESES=Object.freeze(['H1','H2','H3','H4']);
export const CLAIM_CHAPTERS=Object.freeze(['introduction','problematique','cadre-theorique','methodologie','resultats','discussion','conclusion']);
export const CLAIM_REGISTRY_FILE=process.env.AIOS_CLAIM_REGISTRY_FILE||'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\claim-registry.json';

const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|verbatim(?:s)?[_ -]?brut|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom)|enseignant(?:e)?[_ -]?interrog(?:é|e)[^\n]{0,60}(?:nom|adresse|téléphone|telephone|mail|email))/i;
function text(value,limit=8000){return String(value??'').replace(/\s+/g,' ').trim().slice(0,limit)}
function unique(value,allowed=null,limit=30){return [...new Set((Array.isArray(value)?value:[]).map(item=>text(item,160)).filter(item=>item&&(!allowed||allowed.has(item))))].slice(0,limit)}
function rejectSensitive(value){if(SENSITIVE.test(JSON.stringify(value||{})))throw new Error('données brutes, consentement ou identité participante refusés')}
function empty(){return {version:1,claims:[],archive:[],audit:[],updated_at:null}}
function claimId(){return `claim:${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`}
function sourceTraceable(source={}){return Boolean(text(source.title,800)&&text(source.quote,4000)&&source.source_identifiable===true&&(source.page!==null&&source.page!==undefined||source.paragraph!==null&&source.paragraph!==undefined||text(source.passage_id,200)))}
function verifiedEvidence(item={}){return item.source?.passage_status==='VERIFIED'&&sourceTraceable(item.source)}

export function createClaimRegistry({file=CLAIM_REGISTRY_FILE,evidenceProvider=getEvidenceWorkshopState}={}){
  function read(){try{const value=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));return {...empty(),...value,claims:Array.isArray(value.claims)?value.claims:[],archive:Array.isArray(value.archive)?value.archive:[],audit:Array.isArray(value.audit)?value.audit:[]}}catch{return empty()}}
  function write(store){fs.mkdirSync(path.dirname(file),{recursive:true});const next={...store,version:1,updated_at:new Date().toISOString(),audit:(store.audit||[]).slice(-1200)};const temporary=`${file}.tmp-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;fs.writeFileSync(temporary,JSON.stringify(next,null,2),{encoding:'utf8',mode:0o600});fs.renameSync(temporary,file);return next}
  function evidenceMap(){return new Map((evidenceProvider()?.items||[]).filter(item=>['accepted','corrected'].includes(item.decision)&&item.validation_state==='validated').map(item=>[item.id,item]))}
  function resolveEvidence(ids,map){return unique(ids,null,80).map(id=>{const item=map.get(id);if(!item)throw new Error(`preuve validée introuvable : ${id}`);return item})}
  function supportAssessment(support,counter){const verified=support.filter(verifiedEvidence).length;const partial=support.filter(item=>!verifiedEvidence(item)).length;const untraceable=support.filter(item=>!sourceTraceable(item.source)).length;const recommended=counter.length?'CONTRADICTED':verified?'VERIFIED':support.length?'PARTIAL':'UNVERIFIED';return {support_count:support.length,counter_count:counter.length,verified_supports:verified,partial_supports:partial,untraceable_supports:untraceable,recommended_status:recommended}}
  function validateStatus(status,support,counter){if(status==='VERIFIED'&&!support.some(verifiedEvidence))throw new Error('VERIFIED exige au moins un passage VERIFIED avec source traçable et localisation');if(status==='PARTIAL'&&!support.length)throw new Error('PARTIAL exige au moins une preuve rattachée');if(status==='CONTRADICTED'&&!counter.length)throw new Error('CONTRADICTED exige au moins une contre-preuve rattachée')}
  function normalized(input,current={}){
    rejectSensitive(input);const statement=text(input.statement??current.statement,2000);if(statement.length<20)throw new Error('affirmation trop courte (20 caractères minimum)');
    const kind=Object.hasOwn(CLAIM_KINDS,input.kind??current.kind)?(input.kind??current.kind):'argument';
    const status=CLAIM_STATUSES.includes(input.status??current.status)?(input.status??current.status):'UNVERIFIED';
    const state=CLAIM_STATES.includes(input.state??current.state)?(input.state??current.state):'draft';
    const hypotheses=unique(input.hypotheses??current.hypotheses,new Set(CLAIM_HYPOTHESES),4);
    const chapters=unique(input.chapters??current.chapters,new Set(CLAIM_CHAPTERS),CLAIM_CHAPTERS.length);
    const concepts=unique(input.concepts??current.concepts,null,20);
    const evidence_ids=unique(input.evidence_ids??current.evidence_ids,null,80),counter_evidence_ids=unique(input.counter_evidence_ids??current.counter_evidence_ids,null,80);
    if(evidence_ids.some(id=>counter_evidence_ids.includes(id)))throw new Error('une preuve ne peut pas soutenir et contredire simultanément la même affirmation');
    const map=evidenceMap(),support=resolveEvidence(evidence_ids,map),counter=resolveEvidence(counter_evidence_ids,map);validateStatus(status,support,counter);
    return {statement,kind,status,state,hypotheses,chapters,concepts,evidence_ids,counter_evidence_ids,rationale:text(input.rationale??current.rationale,5000),researcher_note:text(input.researcher_note??current.researcher_note,5000),assessment:supportAssessment(support,counter)};
  }
  function audit(store,action,claim,note=''){store.audit.push({id:`audit:${crypto.randomUUID()}`,at:new Date().toISOString(),action,claim_id:claim.id,actor:'Elyes',status:claim.status,state:claim.state,note:text(note,1000)})}
  function publicClaim(claim,map=evidenceMap()){const expand=id=>{const item=map.get(id);return item?{id:item.id,source:item.source,traceable:sourceTraceable(item.source),citation_draft:item.citation_draft,researcher_note:item.researcher_note,corrected_relevance:item.corrected_relevance}:null};return {...claim,kind_label:CLAIM_KINDS[claim.kind],evidence:(claim.evidence_ids||[]).map(expand).filter(Boolean),counter_evidence:(claim.counter_evidence_ids||[]).map(expand).filter(Boolean),scientific_warning:'Une validation humaine du registre ne remplace jamais la preuve documentaire.'}}
  function list({status,state,hypothesis,chapter,query,includeArchive=false}={}){const store=read(),q=text(query,300).toLowerCase();let claims=store.claims.filter(item=>(!status||item.status===status)&&(!state||item.state===state)&&(!hypothesis||(item.hypotheses||[]).includes(hypothesis))&&(!chapter||(item.chapters||[]).includes(chapter))&&(!q||`${item.statement} ${item.rationale} ${(item.concepts||[]).join(' ')}`.toLowerCase().includes(q)));const counts=Object.fromEntries(CLAIM_STATUSES.map(key=>[key,store.claims.filter(item=>item.status===key).length]));const states=Object.fromEntries(CLAIM_STATES.map(key=>[key,store.claims.filter(item=>item.state===key).length]));return {generated_at:new Date().toISOString(),claims:claims.map(item=>publicClaim(item)),archive:includeArchive?store.archive.map(item=>publicClaim(item)):[],counts:{total:store.claims.length,...counts,states,without_evidence:store.claims.filter(item=>!(item.evidence_ids||[]).length).length,with_counter_evidence:store.claims.filter(item=>(item.counter_evidence_ids||[]).length).length,archive:store.archive.length},options:{statuses:CLAIM_STATUSES,kinds:CLAIM_KINDS,states:CLAIM_STATES,hypotheses:CLAIM_HYPOTHESES,chapters:CLAIM_CHAPTERS},policy:{human_confirmation_required:true,automatic_validation:false,consensus_is_evidence:false,provenance_required_for_verified:true,traceable_source_and_locator_required_for_verified:true,raw_participant_data_forbidden:true}}}
  function create(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine explicite obligatoire');const store=read(),now=new Date().toISOString(),claim={id:claimId(),...normalized(input),created_by:'Elyes',created_at:now,updated_at:now,revision:1};store.claims.unshift(claim);audit(store,'CREATED',claim,input.audit_note);write(store);return publicClaim(claim)}
  function update(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine explicite obligatoire');const store=read(),index=store.claims.findIndex(item=>item.id===text(input.id,200));if(index<0)throw new Error('affirmation introuvable');const current=store.claims[index],claim={...current,...normalized(input,current),updated_at:new Date().toISOString(),revision:Number(current.revision||1)+1};store.claims[index]=claim;audit(store,'UPDATED',claim,input.audit_note);write(store);return publicClaim(claim)}
  function archive(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine explicite obligatoire');const store=read(),index=store.claims.findIndex(item=>item.id===text(input.id,200));if(index<0)throw new Error('affirmation introuvable');const [claim]=store.claims.splice(index,1);claim.archived_at=new Date().toISOString();store.archive.unshift(claim);audit(store,'ARCHIVED',claim,input.audit_note);write(store);return {success:true,recoverable:true,claim:publicClaim(claim)}}
  function restore(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine explicite obligatoire');const store=read(),index=store.archive.findIndex(item=>item.id===text(input.id,200));if(index<0)throw new Error('affirmation archivée introuvable');const [claim]=store.archive.splice(index,1);claim.archived_at=null;claim.updated_at=new Date().toISOString();claim.revision=Number(claim.revision||1)+1;store.claims.unshift(claim);audit(store,'RESTORED',claim,input.audit_note);write(store);return {success:true,claim:publicClaim(claim)}}
  function detail(id){const store=read(),claim=[...store.claims,...store.archive].find(item=>item.id===text(id,200));if(!claim)throw new Error('affirmation introuvable');return {claim:publicClaim(claim),audit:store.audit.filter(item=>item.claim_id===claim.id).reverse()}}
  return {list,create,update,archive,restore,detail,file};
}

const defaultRegistry=createClaimRegistry();
export const getClaimRegistryState=input=>defaultRegistry.list(input);
export const createClaim=input=>defaultRegistry.create(input);
export const updateClaim=input=>defaultRegistry.update(input);
export const archiveClaim=input=>defaultRegistry.archive(input);
export const restoreClaim=input=>defaultRegistry.restore(input);
export const getClaimDetail=id=>defaultRegistry.detail(id);
export const __test={rejectSensitive,text,unique};
