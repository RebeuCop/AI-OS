import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {getDocumentReport} from './document-reports.mjs';
import {libraryIdForPath, listLibrary} from './portal-data.mjs';

export const EVIDENCE_WORKSHOP_FILE = process.env.AIOS_EVIDENCE_WORKSHOP_FILE || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\evidence-workshop.json';
export const EVIDENCE_BUCKETS = {
  H1:'H1 · Écart au script et détournements d’usage',
  H2:'H2 · Régulations privées et absence de norme partagée',
  H3:'H3 · Différenciation sociale de l’appropriation',
  H4:'H4 · Frontière école-famille et légitimité éducative',
  methodology:'Méthodologie',
  problematic:'Problématique'
};
const DECISIONS=new Set(['accepted','corrected','rejected']);
const STATUSES=new Set(['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED']);
const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom))/i;

function text(value,limit=8000){return String(value??'').trim().slice(0,limit)}
function list(value,allowed){return [...new Set((Array.isArray(value)?value:[]).map(item=>text(item,80)).filter(item=>allowed?allowed.has(item):Boolean(item)))].slice(0,20)}
function safeUrl(value){try{const parsed=new URL(text(value,1800));return ['http:','https:'].includes(parsed.protocol)?parsed.toString():''}catch{return ''}}
function empty(){return {version:1,items:[],manuscript_queue:[],updated_at:null}}
function read(){try{const value=JSON.parse(fs.readFileSync(EVIDENCE_WORKSHOP_FILE,'utf8').replace(/^\uFEFF/,''));return {version:1,items:Array.isArray(value.items)?value.items:[],manuscript_queue:Array.isArray(value.manuscript_queue)?value.manuscript_queue:[],updated_at:value.updated_at||null}}catch{return empty()}}
function atomicWrite(store){fs.mkdirSync(path.dirname(EVIDENCE_WORKSHOP_FILE),{recursive:true});const next={...store,updated_at:new Date().toISOString()};const temporary=EVIDENCE_WORKSHOP_FILE+'.tmp-'+process.pid;fs.writeFileSync(temporary,JSON.stringify(next,null,2),'utf8');fs.renameSync(temporary,EVIDENCE_WORKSHOP_FILE);return next}
function evidenceId(reportId,passageId){return `evidence:${crypto.createHash('sha256').update(`${reportId}:${passageId}`).digest('hex').slice(0,20)}`}
function queueId(evidenceIdValue,chapterId){return `manuscript-evidence:${crypto.createHash('sha256').update(`${evidenceIdValue}:${chapterId}`).digest('hex').slice(0,20)}`}
function authors(identity={}){const metadata=identity.verified_metadata||{};const values=metadata.authors||metadata.author||[];if(Array.isArray(values))return values.map(item=>typeof item==='string'?item:[item.given,item.family].filter(Boolean).join(' ')).filter(Boolean);return []}
function sourceFrom(report,reportId,passage,libraryIdResolver=libraryIdForPath){
  const libraryId=libraryIdResolver(report.source?.path||'');if(!libraryId)throw new Error('document source absent de la bibliothèque');
  const identity=report.source_identity||{},metadata=identity.verified_metadata||{};
  return {report_id:reportId,passage_id:passage.id,library_id:libraryId,title:text(report.source?.name,800),authors:authors(identity),year:text(metadata.year||metadata.published||'',40),doi:text(identity.doi,400),url:safeUrl(identity.url),page:passage.page??null,quote:text(passage.quote,4000),passage_status:STATUSES.has(passage.passage_status)?passage.passage_status:'UNVERIFIED',relevance_status:STATUSES.has(passage.relevance_status)?passage.relevance_status:'INFERENCE'};
}
function reportPassage(reportId,passageId,reportLoader=getDocumentReport,libraryIdResolver=libraryIdForPath){const report=reportLoader(reportId);const passage=(report.evidence_passages||[]).find(item=>item.id===passageId);if(!passage)throw new Error('passage introuvable dans le rapport');return {report,passage,source:sourceFrom(report,reportId,passage,libraryIdResolver)}}
function citationDraft(source){const author=source.authors.length?source.authors.join(', '):source.title;const year=source.year?` (${source.year})`:'';const page=source.page?`, p. ${source.page}`:'';return `« ${source.quote} » — ${author}${year}${page}${source.doi?` · DOI ${source.doi}`:''}`}

export function saveEvidenceDecision(input={},options={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');
  const decision=DECISIONS.has(input.decision)?input.decision:null;if(!decision)throw new Error('décision invalide');
  const reportId=text(input.report_id,2000),passageId=text(input.passage_id,200);if(!reportId||!passageId)throw new Error('rapport et passage obligatoires');
  const buckets=list(input.buckets,new Set(Object.keys(EVIDENCE_BUCKETS)));
  if(decision!=='rejected'&&!buckets.length)throw new Error('au moins un rattachement doctoral est obligatoire');
  const researcherNote=text(input.researcher_note,6000),correction=text(input.corrected_relevance,4000);
  if(decision==='corrected'&&!correction&&!researcherNote)throw new Error('une correction ou une justification est obligatoire');
  const {report,source}=reportPassage(reportId,passageId,options.reportLoader||getDocumentReport,options.libraryIdResolver||libraryIdForPath);
  if(SENSITIVE.test(JSON.stringify({title:source.title,note:researcherNote,correction})))throw new Error('contenu sensible refusé dans cet atelier');
  const store=read(),id=evidenceId(reportId,passageId),index=store.items.findIndex(item=>item.id===id),now=new Date().toISOString();
  const item={id,decision,validation_state:decision==='rejected'?'rejected':'validated',relation_status:'INFERENCE',buckets,researcher_note:researcherNote,corrected_relevance:correction,source,suggested_hypotheses:(report.thesis_relevance?.hypothesis_links||[]).map(link=>link.hypothesis).filter(Boolean),usefulness_percent:Number(report.thesis_relevance?.usefulness_percent||0),citation_draft:citationDraft(source),validated_by:'Elyes',validated_at:now,created_at:index>=0?store.items[index].created_at:now,updated_at:now};
  if(index>=0)store.items[index]=item;else store.items.push(item);atomicWrite(store);return item;
}

export function prepareEvidenceForManuscript(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');
  const store=read(),evidenceIdValue=text(input.evidence_id,300),chapterId=text(input.chapter_id,200);if(!evidenceIdValue||!chapterId)throw new Error('preuve et chapitre obligatoires');
  const item=store.items.find(candidate=>candidate.id===evidenceIdValue);if(!item)throw new Error('preuve introuvable');if(!['accepted','corrected'].includes(item.decision))throw new Error('seule une preuve retenue peut être préparée pour le manuscrit');
  const id=queueId(evidenceIdValue,chapterId),index=store.manuscript_queue.findIndex(entry=>entry.id===id),now=new Date().toISOString();
  const entry={id,evidence_id:evidenceIdValue,chapter_id:chapterId,status:'PROPOSED',inserted:false,citation_draft:item.citation_draft,researcher_note:item.researcher_note,buckets:item.buckets,prepared_by:'Elyes',prepared_at:index>=0?store.manuscript_queue[index].prepared_at:now,updated_at:now,note:'Préparation uniquement : aucune insertion automatique dans le manuscrit.'};
  if(index>=0)store.manuscript_queue[index]=entry;else store.manuscript_queue.push(entry);atomicWrite(store);return entry;
}

export function markEvidenceManuscriptState(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');
  const evidenceIdValue=text(input.evidence_id,300),chapterId=text(input.chapter_id,200);
  const allowed=new Set(['PROPOSED','INSERTED','ROLLED_BACK']);
  const status=allowed.has(input.status)?input.status:null;
  if(!evidenceIdValue||!chapterId||!status)throw new Error('état de préparation invalide');
  const store=read(),id=queueId(evidenceIdValue,chapterId),index=store.manuscript_queue.findIndex(entry=>entry.id===id);
  if(index<0)throw new Error('préparation au manuscrit introuvable');
  const current=store.manuscript_queue[index],now=new Date().toISOString();
  store.manuscript_queue[index]={...current,status,inserted:status==='INSERTED',proposal_id:text(input.proposal_id,300)||current.proposal_id||null,operation_id:text(input.operation_id,300)||current.operation_id||null,updated_at:now};
  atomicWrite(store);return store.manuscript_queue[index];
}

export function getEvidenceWorkshopState(){const store=read();const items=[...store.items].sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));return {generated_at:new Date().toISOString(),items,manuscript_queue:[...store.manuscript_queue].reverse(),buckets:EVIDENCE_BUCKETS,counts:{total:items.length,accepted:items.filter(item=>item.decision==='accepted').length,corrected:items.filter(item=>item.decision==='corrected').length,rejected:items.filter(item=>item.decision==='rejected').length,prepared:store.manuscript_queue.length},policy:{local_storage:true,human_confirmation_required:true,automatic_manuscript_insertion:false,relation_status:'INFERENCE',model_consensus_is_evidence:false,raw_participant_data_forbidden:true}}}

// Qualite d un passage candidat.
//
// L extraction PDF en amont (pypdf) entrelace les colonnes des articles en
// deux colonnes et tranche les phrases : une part des candidats sont des
// fragments inutilisables, qui ne peuvent pas etre juges. On les qualifie
// plutot que de les supprimer : l atelier les masque par defaut mais en
// affiche le compte, pour que le defaut d extraction reste visible au lieu
// d etre dissimule par un filtre silencieux.
const BIBLIO_MARKERS=/(University Press|Presses|Routledge|Springer|Gallimard|La Decouverte|La Découverte|PUF|Seuil|doi:|In:|pp?\.\s*\d|ISBN|ISSN)/i;
const HAS_VERB=/\b(est|sont|etait|était|ont|a |peut|doit|permet|montre|produit|revele|révèle|conduit|implique|suppose|constitue|is|are|was|were|has|have|shows|suggests|argues|demonstrates)\b/i;
export function passageQuality(quote){
  const t=String(quote||'').trim();
  if(!t) return {level:'fragment',reason:'passage vide'};
  if((t.match(/\((?:19|20)\d{2}[a-z]?\)/g)||[]).length>=2||(/\((?:19|20)\d{2}[a-z]?\)/.test(t)&&BIBLIO_MARKERS.test(t)))
    return {level:'bibliographie',reason:'ligne de references, pas un argument'};
  if(t.length<180) return {level:'fragment',reason:'trop court pour etre juge ('+t.length+' caracteres)'};
  if(!HAS_VERB.test(t)) return {level:'fragment',reason:'aucun verbe conjugue : extrait tronque'};
  if(!/^[\u00ab\"A-ZÀ-Ü0-9]/.test(t)) return {level:'fragment',reason:'commence au milieu d une phrase'};
  if(!/[.!?\u00bb\"]\s*$/.test(t)) return {level:'fragment',reason:'se termine au milieu d une phrase'};
  return {level:'exploitable',reason:''};
}
export function listEvidenceCandidates({limit=160,libraryProvider=listLibrary,reportLoader=getDocumentReport,libraryIdResolver=libraryIdForPath}={}){
  const decisions=new Map(read().items.map(item=>[`${item.source.report_id}:${item.source.passage_id}`,item]));const candidates=[];
  const files=libraryProvider({limit:600}).files.filter(file=>file.report_id&&!file.virtual_reference).sort((a,b)=>String(b.modified_at).localeCompare(String(a.modified_at)));
  for(const file of files){if(candidates.length>=limit)break;let report;try{report=reportLoader(file.report_id)}catch{continue}for(const passage of report.evidence_passages||[]){const source=sourceFrom(report,file.report_id,passage,libraryIdResolver);const existing=decisions.get(`${file.report_id}:${passage.id}`);candidates.push({id:evidenceId(file.report_id,passage.id),source,relevance:text(passage.relevance,2000),suggested_hypotheses:(report.thesis_relevance?.hypothesis_links||[]).map(link=>link.hypothesis).filter(Boolean),suggested_concepts:(report.thesis_relevance?.concepts||[]).slice(0,10),usefulness_percent:Number(report.thesis_relevance?.usefulness_percent||0),decision:existing?.decision||'pending',buckets:existing?.buckets||[],researcher_note:existing?.researcher_note||'',corrected_relevance:existing?.corrected_relevance||'',citation_draft:existing?.citation_draft||citationDraft(source),quality:passageQuality(source.quote)});if(candidates.length>=limit)break}}
  const quality_summary=candidates.reduce((acc,c)=>{acc[c.quality.level]=(acc[c.quality.level]||0)+1;return acc},{});
  return {generated_at:new Date().toISOString(),candidates,buckets:EVIDENCE_BUCKETS,quality_summary};
}

export const __test={citationDraft,evidenceId,reportPassage};
