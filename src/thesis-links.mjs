import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {listLibrary} from './portal-data.mjs';
import {getPilotageState} from './doctoral-pilotage.mjs';
import {getManuscriptState} from './manuscript-studio.mjs';
import {getLearningState} from './doctoral-learning.mjs';
import {extendKnowledgeLibrary} from './knowledge-library.mjs';
import {getDocumentReport} from './document-reports.mjs';
import {getEvidenceWorkshopState} from './evidence-workshop.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';

export const THESIS_LINKS_ROOT = process.env.AIOS_THESIS_LINKS_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL';
export const THESIS_LINKS_FILE = path.join(THESIS_LINKS_ROOT, 'thesis-links.json');
const STATUSES = new Set(['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED']);
const ENTITY_KINDS = new Set(['document','passage','author','concept','hypothesis','method','data','chapter','task','article','claim']);
const RELATION_TYPES = new Set(['supports','contradicts','defines','illustrates','operationalizes','informs','discussed_in','cites','relates_to']);
const RELATION_STATES = new Set(['proposed','validated','rejected']);
const SENSITIVE = /(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom)|\\\\Donnees_brutes\\\\|\\\\Consentements\\\\)/i;

function text(value, limit=8000) { return String(value ?? '').trim().slice(0, limit); }
function safeUrl(value) { try { const u = new URL(text(value, 1800)); return ['http:','https:'].includes(u.protocol) ? u.toString() : ''; } catch { return ''; } }
function emptyStore() { return {version:1, entities:[], relations:[], updated_at:null}; }
function readStore() {
  try { const value=JSON.parse(fs.readFileSync(THESIS_LINKS_FILE,'utf8').replace(/^\uFEFF/,'')); return {version:1,entities:Array.isArray(value.entities)?value.entities:[],relations:Array.isArray(value.relations)?value.relations:[],updated_at:value.updated_at||null}; }
  catch { return emptyStore(); }
}
function atomicWrite(store) {
  fs.mkdirSync(THESIS_LINKS_ROOT,{recursive:true});
  const next={...store,updated_at:new Date().toISOString()};
  const temp=THESIS_LINKS_FILE+'.tmp-'+process.pid;
  fs.writeFileSync(temp,JSON.stringify(next,null,2),'utf8');
  fs.renameSync(temp,THESIS_LINKS_FILE);
  return next;
}
function rejectSensitive(value) {
  const serialized=JSON.stringify(value||{});
  if (SENSITIVE.test(serialized)) throw new Error('référence à des données brutes, consentements ou identités participantes refusée');
}
function proofFrom(input={}) {
  const raw=input.proof||input.source||{};
  const proof={
    source_id:text(raw.source_id||input.source_id,500)||null,
    title:text(raw.title||input.source_title,800)||null,
    author:text(raw.author||input.source_author,500)||null,
    page:text(raw.page||input.source_page,120)||null,
    passage:text(raw.passage||input.source_passage,8000)||null,
    doi:text(raw.doi||input.source_doi,400)||null,
    url:safeUrl(raw.url||input.source_url)||null,
    consulted_at:text(raw.consulted_at||input.consulted_at,40)||null
  };
  rejectSensitive(proof);
  return proof;
}
function proofIsIdentifiable(proof) { return Boolean(proof.source_id||proof.title||proof.doi||proof.url); }
function validateProof(status, proof) {
  if (status==='VERIFIED' && (!proofIsIdentifiable(proof)||!proof.passage)) throw new Error('VERIFIED exige une source identifiable et un passage exact contrôlé');
}
function entityId(kind,label) { return `entity:${kind}:${crypto.createHash('sha256').update(label.toLowerCase()).digest('hex').slice(0,16)}`; }
function relationId() { return `relation:${crypto.randomUUID()}`; }

function coreEntities() {
  const hypotheses=[
    ['h1','H1 · Écart au script et détournements d’usage'],
    ['h2','H2 · Régulations privées et absence de norme partagée'],
    ['h3','H3 · Différenciation sociale de l’appropriation'],
    ['h4','H4 · Frontière école-famille et légitimité éducative']
  ].map(([id,label])=>({id:`hypothesis:${id}`,kind:'hypothesis',label,status:'INFERENCE',origin:'aios_core',hypothesis:id,url:`/liaisons?entity=${encodeURIComponent(`hypothesis:${id}`)}`}));
  return [...hypotheses,
    {id:'method:methodology',kind:'method',label:'Méthodologie',status:'INFERENCE',origin:'aios_core',url:'/atelier-preuves?bucket=methodology'},
    {id:'concept:problematic',kind:'concept',label:'Problématique',status:'INFERENCE',origin:'aios_core',url:'/atelier-preuves?bucket=problematic'}
  ];
}
function projectedKnowledge() {
  if (process.env.AIOS_THESIS_LINKS_DISABLE_PROJECTIONS==='1') return {entities:[],relations:[]};
  const nodes=[]; const edges=[];
  try { extendKnowledgeLibrary(nodes,edges); } catch { return {entities:[],relations:[]}; }
  const allowed=new Set(['article','document','inference','concept']);
  const entities=nodes.filter(item=>allowed.has(item.kind)).map(item=>({id:item.id,kind:item.kind==='inference'?'concept':item.kind,label:item.full_label||item.label,status:STATUSES.has(item.status||item.content_status)?(item.status||item.content_status):'INFERENCE',origin:'knowledge_index',hypothesis:item.hypothesis||null,url:`/aios-3d?node=${encodeURIComponent(item.id)}`,description:item.description||''}));
  const known=new Set([...entities.map(item=>item.id),...coreEntities().map(item=>item.id)]);
  const typeMap={inferred_from:'relates_to',maps_to_hypothesis:'supports',conceptual_link:'relates_to',article_similarity:'relates_to',cites_document:'cites'};
  const relations=edges.filter(edge=>known.has(edge.source)&&known.has(edge.target)&&typeMap[edge.type]).slice(0,900).map(edge=>{const type=typeMap[edge.type];const key=`${edge.source}|${edge.target}|${type}`;return {id:`candidate:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:edge.source,target_id:edge.target,type,status:STATUSES.has(edge.status)?edge.status:'INFERENCE',state:'proposed',reason:text(edge.reason,5000)||'Rapprochement automatique à contrôler.',proof:{source_id:null,title:null,author:null,page:null,passage:null,doi:null,url:null,consulted_at:null},proposed_by:'aios_knowledge_index',projected_candidate:true,validation:{actor:null,validated_at:null,note:null},created_at:null,updated_at:null}});
  return {entities,relations};
}

function projectedEntities() {
  if (process.env.AIOS_THESIS_LINKS_DISABLE_PROJECTIONS==='1') return coreEntities();
  const output=coreEntities();
  try {
    for (const chapter of getManuscriptState().chapters) output.push({id:`chapter:${chapter.id}`,kind:'chapter',label:chapter.title,status:'UNVERIFIED',origin:'manuscript',url:`/manuscrit?chapter=${encodeURIComponent(chapter.id)}`,metadata:{words:chapter.words,citations:chapter.citations}});
  } catch {}
  try {
    for (const item of getLearningState().concepts) output.push({id:`learning:${item.id}`,kind:ENTITY_KINDS.has(item.kind)?item.kind:'concept',label:item.name,status:STATUSES.has(item.source?.status)?item.source.status:'UNVERIFIED',origin:'learning',url:`/apprentissage?concept=${encodeURIComponent(item.id)}`,proof:item.source||{}});
  } catch {}
  try {
    for (const article of getPilotageState().articles) output.push({id:`pilotage:${article.id}`,kind:'article',label:article.title,status:STATUSES.has(article.status)?article.status:'UNVERIFIED',origin:'pilotage',url:article.url||`/pilotage#readingList`,proof:{source_id:article.id,title:article.title,author:(article.authors||[]).join(', '),doi:article.doi,url:article.url}});
  } catch {}
  try {
    for (const file of listLibrary({limit:600}).files) output.push({id:`library:${file.id}`,kind:file.document_role==='working_document'?'document':(file.extension==='.pdf'||file.virtual_reference?'article':'document'),label:file.name,status:STATUSES.has(file.status)?file.status:'UNVERIFIED',origin:'library',url:file.virtual_reference?(file.external_url||'/bibliotheque?section=university_access'):`/voice-api/library/view?id=${encodeURIComponent(file.id)}`,metadata:{section:file.section,collections:file.collections||[],report_id:file.report_id,usefulness_percent:file.usefulness_percent,access_status:file.access_status||null,doi:file.doi||'',linked_hypotheses:file.linked_hypotheses||[]}});
  } catch {}
  try { output.push(...projectedLibraryKnowledge().entities); } catch {}
  try { output.push(...projectedValidatedEvidence().entities); } catch {}
  try { output.push(...projectedKnowledge().entities); } catch {}
  return output;
}
function projectedLibraryKnowledge() {
  const entities=[]; const relations=[]; const entityIds=new Set();
  try {
    for(const file of listLibrary({limit:600}).files){
      let hypothesisLinks=(file.linked_hypotheses||[]).map(hypothesis=>({hypothesis,reason:'Rattachement proposé lors de la veille documentaire; texte intégral non consulté.'}));
      let concepts=[];
      if(file.report_id&&!file.virtual_reference){
        try{const report=getDocumentReport(file.report_id);hypothesisLinks=(report.thesis_relevance?.hypothesis_links||[]).map(link=>({hypothesis:link.hypothesis,reason:link.reason||'Rattachement proposé par le rapport documentaire.'}));concepts=report.thesis_relevance?.concepts||[];}catch{}
      }
      for(const link of hypothesisLinks){
        const hypothesis=link.hypothesis;
        const normalized=String(hypothesis).toLowerCase(); if(!/^h[1-4]$/.test(normalized))continue;
        const source_id=`library:${file.id}`,target_id=`hypothesis:${normalized}`,type='relates_to';
        const key=`${source_id}|${target_id}|${type}`;
        relations.push({id:`library-candidate:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id,target_id,type,status:'INFERENCE',state:'proposed',reason:text(link.reason,5000)||'Rattachement automatique à contrôler.',proof:{source_id:file.reference_id||file.report_id||null,title:file.name,author:(file.authors||[]).join(', '),page:null,passage:null,doi:file.doi||null,url:file.external_url||null,consulted_at:null},proposed_by:file.virtual_reference?'aios_library_reference':'document_report',projected_candidate:false,generated_projection:true,validation:{actor:null,validated_at:null,note:null},created_at:null,updated_at:null});
      }
      for(const conceptValue of concepts.slice(0,12)){
        const label=text(conceptValue,500);if(!label)continue;
        const conceptId=`report-concept:${crypto.createHash('sha256').update(label.toLowerCase()).digest('hex').slice(0,16)}`;
        if(!entityIds.has(conceptId)){entities.push({id:conceptId,kind:'concept',label,status:'INFERENCE',origin:'document_report',url:`/liaisons?entity=${encodeURIComponent(conceptId)}`,description:'Concept repéré dans un rapport documentaire; validation théorique et bibliographique requise.'});entityIds.add(conceptId);}
        const source_id=`library:${file.id}`,target_id=conceptId,type='relates_to',key=`${source_id}|${target_id}|${type}`;
        relations.push({id:`library-concept:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id,target_id,type,status:'INFERENCE',state:'proposed',reason:'Concept repéré dans le rapport documentaire; relation à valider par lecture.',proof:{source_id:file.report_id||null,title:file.name,author:null,page:null,passage:null,doi:file.doi||null,url:file.external_url||null,consulted_at:null},proposed_by:'document_report',projected_candidate:false,generated_projection:true,validation:{actor:null,validated_at:null,note:null},created_at:null,updated_at:null});
      }
    }
  } catch {}
  return {entities,relations};
}
function projectedValidatedEvidence(){
  if(process.env.AIOS_THESIS_LINKS_DISABLE_PROJECTIONS==='1')return {entities:[],relations:[]};
  const entities=[],relations=[];
  try{
    for(const item of getEvidenceWorkshopState().items){
      if(!['accepted','corrected'].includes(item.decision)||item.validation_state!=='validated')continue;
      const source=item.source||{},passageId=item.id;
      const page=source.page?` · p. ${source.page}`:'';
      entities.push({id:passageId,kind:'passage',label:`Citation validée · ${source.title||'Source'}${page}`,status:STATUSES.has(source.passage_status)?source.passage_status:'UNVERIFIED',origin:'evidence_workshop',url:`/lecteur-document?report=${encodeURIComponent(source.report_id||'')}&passage=${encodeURIComponent(source.passage_id||'')}`,description:item.corrected_relevance||item.researcher_note||'Passage retenu par le chercheur.',proof:{source_id:source.report_id||null,title:source.title||null,author:(source.authors||[]).join(', ')||null,page:source.page||null,passage:source.quote||null,doi:source.doi||null,url:source.url||null,consulted_at:item.validated_at||null}});
      const documentId=`library:${source.library_id}`;
      const documentKey=`${documentId}|${passageId}|cites`;
      relations.push({id:`evidence-source:${crypto.createHash('sha256').update(documentKey).digest('hex').slice(0,20)}`,source_id:documentId,target_id:passageId,type:'cites',status:source.passage_status||'UNVERIFIED',state:'validated',reason:'Passage retenu par le chercheur et relié à son document source.',proof:{source_id:source.report_id||null,title:source.title||null,author:(source.authors||[]).join(', ')||null,page:source.page||null,passage:source.quote||null,doi:source.doi||null,url:source.url||null,consulted_at:item.validated_at||null},proposed_by:'evidence_workshop',projected_candidate:false,validation:{actor:item.validated_by||'Elyes',validated_at:item.validated_at||null,note:item.researcher_note||null},created_at:item.created_at||null,updated_at:item.updated_at||null});
      for(const bucket of item.buckets||[]){
        const target_id=/^H[1-4]$/.test(bucket)?`hypothesis:${bucket.toLowerCase()}`:bucket==='methodology'?'method:methodology':bucket==='problematic'?'concept:problematic':null;
        if(!target_id)continue;
        const type=bucket==='methodology'?'informs':bucket==='problematic'?'relates_to':'supports',key=`${passageId}|${target_id}|${type}`;
        relations.push({id:`evidence-link:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:passageId,target_id,type,status:'INFERENCE',state:'validated',reason:item.corrected_relevance||item.researcher_note||'Rattachement doctoral confirmé par le chercheur.',proof:{source_id:source.report_id||null,title:source.title||null,author:(source.authors||[]).join(', ')||null,page:source.page||null,passage:source.quote||null,doi:source.doi||null,url:source.url||null,consulted_at:item.validated_at||null},proposed_by:'evidence_workshop',projected_candidate:false,validation:{actor:item.validated_by||'Elyes',validated_at:item.validated_at||null,note:item.researcher_note||null},created_at:item.created_at||null,updated_at:item.updated_at||null});
      }
    }
  }catch{}
  return {entities,relations};
}
function projectedClaims(){
  if(process.env.AIOS_THESIS_LINKS_DISABLE_PROJECTIONS==='1')return {entities:[],relations:[]};
  const entities=[],relations=[],concepts=new Set();
  try{
    for(const claim of getClaimRegistryState().claims){
      if(claim.state==='rejected')continue;
      entities.push({id:claim.id,kind:'claim',label:claim.statement,status:claim.status,origin:'claim_registry',url:`/affirmations?id=${encodeURIComponent(claim.id)}`,description:claim.rationale||claim.kind_label,metadata:{kind:claim.kind,state:claim.state,hypotheses:claim.hypotheses,chapters:claim.chapters,support_count:claim.assessment?.support_count||0,counter_count:claim.assessment?.counter_count||0}});
      for(const hypothesis of claim.hypotheses||[]){const target_id=`hypothesis:${hypothesis.toLowerCase()}`,key=`${claim.id}|${target_id}|relates_to`;relations.push({id:`claim-hypothesis:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:claim.id,target_id,type:'relates_to',status:'INFERENCE',state:'validated',reason:'Rattachement à une hypothèse confirmé dans le registre des affirmations.',proof:{source_id:null,title:null,author:null,page:null,passage:null,doi:null,url:null,consulted_at:claim.updated_at},proposed_by:'claim_registry',validation:{actor:'Elyes',validated_at:claim.updated_at,note:null}})}
      for(const chapter of claim.chapters||[]){const target_id=`chapter:${chapter}`,key=`${claim.id}|${target_id}|discussed_in`;relations.push({id:`claim-chapter:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:claim.id,target_id,type:'discussed_in',status:'INFERENCE',state:'validated',reason:'Destination rédactionnelle confirmée dans le registre des affirmations.',proof:{source_id:null,title:null,author:null,page:null,passage:null,doi:null,url:null,consulted_at:claim.updated_at},proposed_by:'claim_registry',validation:{actor:'Elyes',validated_at:claim.updated_at,note:null}})}
      for(const labelValue of claim.concepts||[]){const label=text(labelValue,500);if(!label)continue;const target_id=`claim-concept:${crypto.createHash('sha256').update(label.toLowerCase()).digest('hex').slice(0,16)}`;if(!concepts.has(target_id)){entities.push({id:target_id,kind:'concept',label,status:'INFERENCE',origin:'claim_registry',url:`/affirmations?concept=${encodeURIComponent(label)}`,description:'Concept explicitement rattaché à une affirmation par le chercheur.'});concepts.add(target_id)}const key=`${claim.id}|${target_id}|relates_to`;relations.push({id:`claim-concept-link:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:claim.id,target_id,type:'relates_to',status:'INFERENCE',state:'validated',reason:'Lien conceptuel confirmé dans le registre des affirmations.',proof:{source_id:null,title:null,author:null,page:null,passage:null,doi:null,url:null,consulted_at:claim.updated_at},proposed_by:'claim_registry',validation:{actor:'Elyes',validated_at:claim.updated_at,note:null}})}
      for(const evidence of claim.evidence||[]){const source=evidence.source||{},key=`${evidence.id}|${claim.id}|supports`;relations.push({id:`claim-support:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:evidence.id,target_id:claim.id,type:'supports',status:source.passage_status||'UNVERIFIED',state:'validated',reason:'Passage rattaché comme preuve dans le registre des affirmations.',proof:{source_id:source.report_id||null,title:source.title||null,author:(source.authors||[]).join(', ')||null,page:source.page||null,passage:source.quote||null,doi:source.doi||null,url:source.url||null,consulted_at:claim.updated_at},proposed_by:'claim_registry',validation:{actor:'Elyes',validated_at:claim.updated_at,note:claim.researcher_note||null}})}
      for(const evidence of claim.counter_evidence||[]){const source=evidence.source||{},key=`${evidence.id}|${claim.id}|contradicts`;relations.push({id:`claim-counter:${crypto.createHash('sha256').update(key).digest('hex').slice(0,20)}`,source_id:evidence.id,target_id:claim.id,type:'contradicts',status:source.passage_status||'UNVERIFIED',state:'validated',reason:'Passage rattaché comme contre-preuve dans le registre des affirmations.',proof:{source_id:source.report_id||null,title:source.title||null,author:(source.authors||[]).join(', ')||null,page:source.page||null,passage:source.quote||null,doi:source.doi||null,url:source.url||null,consulted_at:claim.updated_at},proposed_by:'claim_registry',validation:{actor:'Elyes',validated_at:claim.updated_at,note:claim.researcher_note||null}})}
    }
  }catch{}
  return {entities,relations};
}
function mergedState() {
  const store=readStore();
  const claimProjection=projectedClaims();
  const entities=new Map([...projectedEntities(),...claimProjection.entities].map(item=>[item.id,item]));
  for (const item of store.entities) entities.set(item.id,item);
  const list=[...entities.values()].sort((a,b)=>a.kind.localeCompare(b.kind)||a.label.localeCompare(b.label,'fr'));
  const relationMap=new Map([...projectedKnowledge().relations,...projectedLibraryKnowledge().relations,...projectedValidatedEvidence().relations,...claimProjection.relations].map(item=>[item.id,item]));
  for(const item of store.relations) relationMap.set(item.id,item);
  const relations=[...relationMap.values()].filter(item=>entities.has(item.source_id)&&entities.has(item.target_id));
  const counts={entities:list.length,relations:relations.length,proposed:relations.filter(r=>r.state==='proposed').length,validated:relations.filter(r=>r.state==='validated').length,rejected:relations.filter(r=>r.state==='rejected').length,verified:relations.filter(r=>r.status==='VERIFIED').length,inference:relations.filter(r=>r.status==='INFERENCE').length};
  return {generated_at:new Date().toISOString(),entities:list,relations,counts,policy:{provenance_required:true,human_validation_required:true,model_consensus_is_evidence:false,raw_participant_data_forbidden:true,statuses:[...STATUSES],relation_states:[...RELATION_STATES],relation_types:[...RELATION_TYPES]}};
}

export function getThesisLinkState() { return mergedState(); }
export function getThesisLinkDetail(id) {
  const state=mergedState();
  const entity=state.entities.find(item=>item.id===id)||null;
  const relation=state.relations.find(item=>item.id===id)||null;
  if (!entity&&!relation) return null;
  const focus=entity||relation;
  const connected=entity?state.relations.filter(item=>item.source_id===entity.id||item.target_id===entity.id):[relation];
  const byId=new Map(state.entities.map(item=>[item.id,item]));
  return {focus,relations:connected.map(item=>({...item,source:byId.get(item.source_id),target:byId.get(item.target_id)})),actions:{discuss_url:`/aios-live?project=these&topic=${encodeURIComponent(`Analysons ${focus.label||focus.reason||focus.id} en distinguant les sources, les passages et les inférences.`)}`,learning_url:'/apprentissage',manuscript_url:'/manuscrit',network_url:`/aios-3d?node=${encodeURIComponent(entity?.id||relation.source_id)}`}};
}
export function upsertThesisEntity(input={}) {
  rejectSensitive(input);
  const kind=ENTITY_KINDS.has(input.kind)?input.kind:null; const label=text(input.label,800);
  if (!kind||!label) throw new Error('type et libellé obligatoires');
  const status=STATUSES.has(input.status)?input.status:'UNVERIFIED'; const proof=proofFrom(input); validateProof(status,proof);
  const store=readStore(); const id=text(input.id,500)||entityId(kind,label); const index=store.entities.findIndex(item=>item.id===id); const now=new Date().toISOString();
  const entity={id,kind,label,description:text(input.description,5000),status,origin:text(input.origin,80)||'human',hypothesis:text(input.hypothesis,20)||null,url:safeUrl(input.url)||null,proof,created_at:index>=0?store.entities[index].created_at:now,updated_at:now};
  if(index>=0)store.entities[index]=entity;else store.entities.push(entity); atomicWrite(store); return entity;
}
export function createThesisRelation(input={}) {
  rejectSensitive(input);
  const state=mergedState(); const ids=new Set(state.entities.map(item=>item.id));
  const source_id=text(input.source_id,900); const target_id=text(input.target_id,900); if(!ids.has(source_id)||!ids.has(target_id)||source_id===target_id)throw new Error('source ou cible de liaison invalide');
  const type=RELATION_TYPES.has(input.type)?input.type:null; if(!type)throw new Error('type de liaison invalide');
  const status=STATUSES.has(input.status)?input.status:'INFERENCE'; const proof=proofFrom(input); validateProof(status,proof);
  const requestedState=RELATION_STATES.has(input.state)?input.state:'proposed';
  if(requestedState==='validated'&&input.human_confirmed!==true)throw new Error('validation humaine explicite obligatoire');
  const store=readStore(); const now=new Date().toISOString(); const relation={id:relationId(),source_id,target_id,type,status,state:requestedState,reason:text(input.reason,5000),proof,proposed_by:text(input.proposed_by,100)||'human',validation:{actor:requestedState==='validated'?'human':null,validated_at:requestedState==='validated'?now:null,note:text(input.validation_note,2000)||null},created_at:now,updated_at:now};
  store.relations.push(relation); atomicWrite(store); return relation;
}
export function updateThesisRelation(input={}) {
  const store=readStore(); const id=text(input.id,500); let index=store.relations.findIndex(item=>item.id===id);
  if(index<0){const candidate=projectedKnowledge().relations.find(item=>item.id===id);if(!candidate)throw new Error('liaison introuvable');store.relations.push({...candidate,projected_candidate:false,created_at:new Date().toISOString()});index=store.relations.length-1;}
  const action=text(input.action,30); if(!['validated','rejected','proposed'].includes(action))throw new Error('action invalide');
  if(['validated','rejected'].includes(action)&&input.human_confirmed!==true)throw new Error('confirmation humaine explicite obligatoire');
  const relation=store.relations[index]; if(action==='validated')validateProof(relation.status,relation.proof||{});
  relation.state=action; relation.validation={actor:['validated','rejected'].includes(action)?'human':null,validated_at:action==='validated'?new Date().toISOString():null,rejected_at:action==='rejected'?new Date().toISOString():null,note:text(input.note,2000)||null}; relation.updated_at=new Date().toISOString();
  store.relations[index]=relation; atomicWrite(store); return relation;
}
export function extendThesisLinks(nodes,edges) {
  const state=mergedState(); const referenced=new Set(state.relations.flatMap(item=>[item.source_id,item.target_id])); const existing=new Set(nodes.map(item=>item.id));
  for(const item of state.entities){if(item.origin==='library'&&!referenced.has(item.id))continue;if(!['chapter','hypothesis'].includes(item.kind)&&!referenced.has(item.id)&&item.origin!=='human')continue;if(!existing.has(item.id)){nodes.push({id:item.id,label:item.label,group:'these',kind:item.kind,active:true,status:item.status,hypothesis:item.hypothesis||'',url:item.url||`/liaisons?entity=${encodeURIComponent(item.id)}`,description:item.description||`Élément du registre doctoral (${item.status}).`});existing.add(item.id)}}
  const edgeKeys=new Set(edges.map(item=>`${item.source}|${item.target}|${item.type}`)); for(const relation of state.relations){if(relation.projected_candidate||relation.state==='rejected'||!existing.has(relation.source_id)||!existing.has(relation.target_id))continue;const key=`${relation.source_id}|${relation.target_id}|${relation.type}`;if(!edgeKeys.has(key))edges.push({source:relation.source_id,target:relation.target_id,type:relation.type,status:relation.status,validation_state:relation.state,reason:relation.reason,relation_id:relation.id})}
  return state.counts;
}
export const __test={proofFrom,validateProof,rejectSensitive};
