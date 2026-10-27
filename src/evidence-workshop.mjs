import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {getDocumentReport} from './document-reports.mjs';
import {libraryIdForPath, listLibrary} from './portal-data.mjs';
import {articulateCandidate} from './hypothesis-articulation.mjs';
import {createThesisHypotheses} from './thesis-hypotheses.mjs';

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
const THESIS_HYPOTHESES=createThesisHypotheses();

function text(value,limit=8000){return String(value??'').trim().slice(0,limit)}
function list(value,allowed){return [...new Set((Array.isArray(value)?value:[]).map(item=>text(item,80)).filter(item=>allowed?allowed.has(item):Boolean(item)))].slice(0,20)}
function safeUrl(value){try{const parsed=new URL(text(value,1800));return ['http:','https:'].includes(parsed.protocol)?parsed.toString():''}catch{return ''}}
function empty(){return {version:2,items:[],imports:[],manuscript_queue:[],updated_at:null}}
function read(){try{const value=JSON.parse(fs.readFileSync(EVIDENCE_WORKSHOP_FILE,'utf8').replace(/^\uFEFF/,''));return {version:2,items:Array.isArray(value.items)?value.items:[],imports:Array.isArray(value.imports)?value.imports:[],manuscript_queue:Array.isArray(value.manuscript_queue)?value.manuscript_queue:[],updated_at:value.updated_at||null}}catch{return empty()}}
function atomicWrite(store){fs.mkdirSync(path.dirname(EVIDENCE_WORKSHOP_FILE),{recursive:true});const next={...store,updated_at:new Date().toISOString()};const temporary=EVIDENCE_WORKSHOP_FILE+'.tmp-'+process.pid;fs.writeFileSync(temporary,JSON.stringify(next,null,2),'utf8');fs.renameSync(temporary,EVIDENCE_WORKSHOP_FILE);return next}
function evidenceId(reportId,passageId){return `evidence:${crypto.createHash('sha256').update(`${reportId}:${passageId}`).digest('hex').slice(0,20)}`}
function queueId(evidenceIdValue,chapterId){return `manuscript-evidence:${crypto.createHash('sha256').update(`${evidenceIdValue}:${chapterId}`).digest('hex').slice(0,20)}`}
function authors(identity={}){const metadata=identity.verified_metadata||{};const values=metadata.authors||metadata.author||[];if(Array.isArray(values))return values.map(item=>typeof item==='string'?item:[item.given,item.family].filter(Boolean).join(' ')).filter(Boolean);return []}
function sourceFrom(report,reportId,passage,libraryIdResolver=libraryIdForPath){
  const libraryId=libraryIdResolver(report.source?.path||'');if(!libraryId)throw new Error('document source absent de la bibliothèque');
  const identity=report.source_identity||{},metadata=identity.verified_metadata||{};
  const title=text(report.source?.name,800),sourceAuthors=authors(identity),documentSha256=text(report.source?.sha256,128),doi=text(identity.doi,400),url=safeUrl(identity.url);
  const confirmedPassages=new Set(report.human_verification?.confirmed_passage_ids||[]);
  return {report_id:reportId,passage_id:passage.id,library_id:libraryId,title,authors:sourceAuthors,year:text(metadata.year||metadata.published||'',40),doi,url,page:passage.printed_page??passage.page??null,page_is_printed_number:Boolean(passage.printed_page),paragraph:passage.paragraph??null,paragraph_locator_type:text(passage.paragraph_locator_type,120),quote:text(passage.quote,4000),document_sha256:documentSha256,source_type:text(report.source?.source_type,120),document_role:text(report.source?.document_role,120),identity_status:STATUSES.has(identity.status)?identity.status:'UNVERIFIED',verification_level:text(passage.verification_level||report.verification_level,80),human_passage_confirmed:confirmedPassages.has(passage.id),source_identifiable:Boolean(title&&(documentSha256||doi||url||sourceAuthors.length)),passage_status:STATUSES.has(passage.passage_status)?passage.passage_status:'UNVERIFIED',relevance_status:STATUSES.has(passage.relevance_status)?passage.relevance_status:'INFERENCE'};
}
function reportPassage(reportId,passageId,reportLoader=getDocumentReport,libraryIdResolver=libraryIdForPath){const imported=read().imports.find(item=>item.source?.report_id===reportId&&item.source?.passage_id===passageId);if(imported)return {report:{thesis_relevance:{usefulness_percent:imported.usefulness_percent,hypothesis_links:(imported.suggested_hypotheses||[]).map(hypothesis=>({hypothesis}))}},passage:{id:passageId},source:imported.source};const report=reportLoader(reportId);const passage=(report.evidence_passages||[]).find(item=>item.id===passageId);if(!passage)throw new Error('passage introuvable dans le rapport');return {report,passage,source:sourceFrom(report,reportId,passage,libraryIdResolver)}}
function citationDraft(source){const author=source.authors.length?source.authors.join(', '):source.title;const year=source.year?` (${source.year})`:'';const page=source.page?(source.page_is_printed_number?`, p. ${source.page}`:`, page ${source.page} du fichier (numerotation imprimee non detectee, a verifier)`):'';return `« ${source.quote} » — ${author}${year}${page}${source.doi?` · DOI ${source.doi}`:''}`}

export function importCloudReadingCandidate(input={}){
  const annotationId=text(input.annotation_id,200),documentId=text(input.document_id,2400),quote=text(input.quote,6000),title=text(input.title,800)||'Document annoté';
  if(!/^annotation-[a-f0-9-]{36}$/i.test(annotationId))throw new Error('annotation distante invalide');
  if(!documentId||!quote)throw new Error('document et passage exact obligatoires');
  if(SENSITIVE.test(JSON.stringify(input)))throw new Error('contenu sensible refusé dans cet atelier');
  const reportId=`cloud-reading:${documentId}`,passageId=annotationId,sourceAuthors=list(input.authors);
  const source={report_id:reportId,passage_id:passageId,library_id:documentId,title,authors:sourceAuthors,year:text(input.year,40),doi:text(input.doi,400),url:safeUrl(input.url),page:text(input.page,80)||null,page_is_printed_number:Boolean(text(input.page,80)),paragraph:text(input.paragraph,160)||null,paragraph_locator_type:'human_reading_note',quote,document_sha256:text(input.sha256,128),source_type:'cloud_reading_annotation',document_role:'source',identity_status:'PARTIAL',verification_level:'HUMAN_SELECTION_PENDING_VALIDATION',human_passage_confirmed:false,source_identifiable:Boolean(title&&(input.sha256||input.doi||input.url||sourceAuthors.length)),passage_status:'UNVERIFIED',relevance_status:'INFERENCE'};
  const buckets=list(input.buckets,new Set(Object.keys(EVIDENCE_BUCKETS))),store=read(),now=new Date().toISOString();
  const candidate={id:evidenceId(reportId,passageId),origin:'AIOS_VPS_READING',annotation_id:annotationId,document_id:documentId,source,relevance:text(input.note,4000),suggested_hypotheses:buckets.filter(value=>/^H[1-4]$/.test(value)),suggested_buckets:buckets,suggested_concepts:[],usefulness_percent:Math.max(0,Math.min(100,Number(input.usefulness_percent)||0)),imported_at:now,updated_at:now};
  const index=store.imports.findIndex(item=>item.annotation_id===annotationId&&item.document_id===documentId);if(index>=0){candidate.imported_at=store.imports[index].imported_at||now;store.imports[index]=candidate}else store.imports.push(candidate);
  atomicWrite(store);return candidate;
}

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
  const pageRefs=(t.match(/[–—-]\s*\d{1,3}\b/g)||[]).length;
  const noticeMarkers=(t.match(/\b(?:ISSN|ISBN|copyright|tous droits réservés|all rights reserved|creative commons|corresponding author|received|accepted|published)\b/gi)||[]).length;
  if(/\b(?:sommaire|table des mati[eè]res|contents?)\b/i.test(t)
    ||(/\bcoordonn[ée] par\b/i.test(t)&&pageRefs>=1)
    ||(/\bn[°º]\s*\d+\s*\|/i.test(t)&&/\bdossier\b/i.test(t)&&pageRefs>=1)
    ||pageRefs>=4)
    return {level:'sommaire',reason:'sommaire ou table des matières, pas un passage argumentatif'};
  const datedRefs=(t.match(/\((?:19|20)\d{2}[a-z]?\)/g)||[]).length;
  if(datedRefs>=4||(datedRefs>=2&&BIBLIO_MARKERS.test(t)))
    return {level:'bibliographie',reason:'ligne de references, pas un argument'};
  if(noticeMarkers>=2&&t.length<900)
    return {level:'notice',reason:'notice éditoriale ou métadonnées, pas un passage argumentatif'};
  if(t.length<180) return {level:'fragment',reason:'trop court pour etre juge ('+t.length+' caracteres)'};
  if(!HAS_VERB.test(t)) return {level:'fragment',reason:'aucun verbe conjugue : extrait tronque'};
  if(!/^[\u00ab\"A-ZÀ-Ü0-9]/.test(t)) return {level:'fragment',reason:'commence au milieu d une phrase'};
  if(!/[.!?\u00bb\"]\s*$/.test(t)) return {level:'fragment',reason:'se termine au milieu d une phrase'};
  return {level:'exploitable',reason:''};
}

function evidencePriority(candidate){
  const source=candidate.source||{},reasons=[];
  if(candidate.quality&&candidate.quality.level!=='exploitable')return {score:0,band:'excluded',label:'Écarté automatiquement',reasons:[candidate.quality.reason]};
  let score=Math.min(45,Math.max(0,Number(candidate.usefulness_percent||0))*.45);
  if(source.passage_status==='VERIFIED'){score+=18;reasons.push('passage vérifié')}
  if(source.source_identifiable){score+=12;reasons.push('source traçable')}
  if(source.identity_status==='VERIFIED'){score+=8;reasons.push('identité bibliographique vérifiée')}
  if(source.page!==null||source.paragraph!==null){score+=7;reasons.push('localisation précise')}
  if(candidate.quality?.level==='exploitable')score+=10;
  if(source.human_passage_confirmed){score+=5;reasons.push('déjà confirmé dans le rapport')}
  score=Math.round(Math.min(100,score));
  return {score,band:score>=82?'essential':score>=68?'high':score>=50?'useful':'review',label:score>=82?'Essentiel':score>=68?'Prioritaire':score>=50?'Utile':'À examiner',reasons};
}

function candidateKey(candidate){const source=candidate.source||{};return crypto.createHash('sha256').update(`${source.document_sha256||source.library_id}:${source.page??''}:${text(source.quote,4000).toLowerCase().replace(/\s+/g,' ')}`).digest('hex')}

function coverageSummary(candidates){
  const coverage=Object.fromEntries(Object.keys(EVIDENCE_BUCKETS).map(key=>[key,{suggested:0,validated:0,pending:0}]));
  for(const candidate of candidates){
    if(candidate.quality&&candidate.quality.level!=='exploitable')continue;
    const suggested=new Set([...(candidate.suggested_hypotheses||[]),...(candidate.buckets||[])]);
    for(const bucket of suggested){if(!coverage[bucket])continue;coverage[bucket].suggested+=1;if(['accepted','corrected'].includes(candidate.decision))coverage[bucket].validated+=1;else if(candidate.decision==='pending')coverage[bucket].pending+=1}
  }
  return coverage;
}
export function listEvidenceCandidates({limit=160,libraryProvider=listLibrary,reportLoader=getDocumentReport,libraryIdResolver=libraryIdForPath,hypothesesProvider=()=>THESIS_HYPOTHESES.read()}={}){
  const normalizedLimit=Math.min(1200,Math.max(1,Number(limit)||160));
  const decisions=new Map(read().items.map(item=>[`${item.source.report_id}:${item.source.passage_id}`,item]));const allCandidates=[],seen=new Set();let duplicatesIgnored=0,errors=0,documentsScanned=0;
  const files=libraryProvider({limit:600}).files.filter(file=>file.report_id&&!file.virtual_reference).sort((a,b)=>String(b.modified_at).localeCompare(String(a.modified_at)));
  for(const file of files){let report;try{report=reportLoader(file.report_id);documentsScanned+=1}catch{errors+=1;continue}for(const passage of report.evidence_passages||[]){try{const source=sourceFrom(report,file.report_id,passage,libraryIdResolver);const existing=decisions.get(`${file.report_id}:${passage.id}`);const candidate={id:evidenceId(file.report_id,passage.id),source,relevance:text(passage.relevance,2000),suggested_hypotheses:(report.thesis_relevance?.hypothesis_links||[]).map(link=>link.hypothesis).filter(Boolean),suggested_concepts:(report.thesis_relevance?.concepts||[]).slice(0,10),usefulness_percent:Number(report.thesis_relevance?.usefulness_percent||0),decision:existing?.decision||'pending',buckets:existing?.buckets||[],researcher_note:existing?.researcher_note||'',corrected_relevance:existing?.corrected_relevance||'',citation_draft:existing?.citation_draft||citationDraft(source),quality:passageQuality(source.quote)};candidate.priority=evidencePriority(candidate);const key=candidateKey(candidate);if(seen.has(key)){duplicatesIgnored+=1;continue}seen.add(key);allCandidates.push(candidate)}catch{errors+=1}}}
  for(const imported of read().imports){try{const source=imported.source,existing=decisions.get(`${source.report_id}:${source.passage_id}`);const candidate={id:imported.id,origin:imported.origin,source,relevance:imported.relevance,suggested_hypotheses:imported.suggested_hypotheses||[],suggested_concepts:imported.suggested_concepts||[],usefulness_percent:Number(imported.usefulness_percent||0),decision:existing?.decision||'pending',buckets:existing?.buckets||imported.suggested_buckets||[],researcher_note:existing?.researcher_note||'',corrected_relevance:existing?.corrected_relevance||'',citation_draft:existing?.citation_draft||citationDraft(source),quality:passageQuality(source.quote)};candidate.priority=evidencePriority(candidate);const key=candidateKey(candidate);if(seen.has(key)){duplicatesIgnored+=1;continue}seen.add(key);allCandidates.push(candidate)}catch{errors+=1}}
  let hypothesisState={hypotheses:[]};try{hypothesisState=hypothesesProvider()||hypothesisState}catch{}
  for(const candidate of allCandidates){candidate.legacy_suggested_hypotheses=[...(candidate.suggested_hypotheses||[])];candidate.articulation=articulateCandidate(candidate,hypothesisState);candidate.suggested_hypotheses=candidate.articulation.links.map(link=>link.hypothesis)}
  allCandidates.sort((a,b)=>Number(b.priority?.score||0)-Number(a.priority?.score||0)||Number(b.articulation?.links?.[0]?.score||0)-Number(a.articulation?.links?.[0]?.score||0)||Number(b.usefulness_percent||0)-Number(a.usefulness_percent||0)||String(b.source?.title||'').localeCompare(String(a.source?.title||''),'fr'));
  const candidates=allCandidates.slice(0,normalizedLimit);
  const quality_summary=allCandidates.reduce((acc,c)=>{acc[c.quality.level]=(acc[c.quality.level]||0)+1;return acc},{});
  const exploitable=allCandidates.filter(item=>!item.quality||item.quality.level==='exploitable');
  return {generated_at:new Date().toISOString(),candidates,buckets:EVIDENCE_BUCKETS,quality_summary,coverage:coverageSummary(allCandidates),counts:{documents_scanned:documentsScanned,cloud_reading_imports:read().imports.length,total_candidates:allCandidates.length,returned:candidates.length,exploitable_candidates:exploitable.length,excluded_quality:allCandidates.length-exploitable.length,pending:allCandidates.filter(item=>item.decision==='pending').length,validated:allCandidates.filter(item=>['accepted','corrected'].includes(item.decision)).length,robot_verified:allCandidates.filter(item=>item.source?.passage_status==='VERIFIED').length,human_confirmed:allCandidates.filter(item=>item.source?.human_passage_confirmed).length,with_precise_hypothesis_link:allCandidates.filter(item=>item.articulation?.links?.length).length,exploitable_with_precise_hypothesis_link:exploitable.filter(item=>item.articulation?.links?.length).length,without_precise_hypothesis_link:exploitable.filter(item=>!item.articulation?.links?.length).length,untraceable_sources:allCandidates.filter(item=>!item.source?.source_identifiable).length,duplicates_ignored:duplicatesIgnored,errors},policy:{ranking:'scientific_readiness',quality_gate:'argumentative_passage_v2',hypothesis_linker:'passage_concept_refutation_v2',maximum_hypothesis_links:2,human_validation_required:true,automatic_acceptance:false,model_consensus_is_evidence:false}};
}

export const __test={candidateKey,citationDraft,evidenceId,evidencePriority,reportPassage};
