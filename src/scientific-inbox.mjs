import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_FILE=process.env.AIOS_SCIENTIFIC_INBOX_FILE||'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\scientific-inbox.json';
const DEFAULT_ZOTERO_ANNOTATIONS=process.env.AIOS_ZOTERO_ANNOTATIONS_PATH||'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER\\ZOTERO\\zotero-annotations.json';
export const INBOX_DECISIONS=Object.freeze(['PENDING','KEEP','DEFER','DONE','IGNORE']);
const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom)|entretien[_ -]?brut)/i;
const clean=(value,limit=4000)=>String(value??'').replace(/\u0000/g,'').trim().slice(0,limit);
const list=value=>Array.isArray(value)?value:[];
const now=()=>new Date().toISOString();
const key=value=>crypto.createHash('sha256').update(clean(value,12000)).digest('hex').slice(0,24);
function initial(){return {version:1,updated_at:null,decisions:{},audit:[]}}
function readJson(file,fallback){try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}catch{return fallback}}
function readStore(file){const value=readJson(file,initial());return {...initial(),...value,decisions:value.decisions&&typeof value.decisions==='object'?value.decisions:{},audit:list(value.audit)}}
function atomic(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temporary=`${file}.${process.pid}.${Date.now()}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');fs.renameSync(temporary,file)}
function safe(provider,fallback,errors,label){try{return provider()}catch(error){errors.push({source:label,error:clean(error.message,500)});return fallback}}
function item(input){return {id:clean(input.id,180)||`inbox:${key(`${input.kind}|${input.source_id}|${input.title}`)}`,kind:clean(input.kind,40)||'document',origin:clean(input.origin,80)||'AIOS',title:clean(input.title,800)||'Élément sans titre',summary:clean(input.summary,4000),detail:clean(input.detail,1200),created_at:clean(input.created_at,60)||null,priority:['high','medium','low'].includes(input.priority)?input.priority:'medium',url:clean(input.url,2600)||'/univers',suggested_section:clean(input.suggested_section,80),suggestion_reason:clean(input.suggestion_reason,1200),source_id:clean(input.source_id,2600),dedupe_key:clean(input.dedupe_key,300)||clean(input.id,180),metadata:input.metadata&&typeof input.metadata==='object'?input.metadata:{},duplicate_count:1}}
function redact(value){return SENSITIVE.test(clean(value,2000))}

export function createScientificInbox(options={}){
  const file=options.file||DEFAULT_FILE;
  const zoteroAnnotationsFile=options.zoteroAnnotationsFile||DEFAULT_ZOTERO_ANNOTATIONS;
  function build(){
    const errors=[],candidates=[];
    const library=safe(options.libraryProvider||(()=>({files:[]})),{files:[]},errors,'bibliothèque');
    for(const document of list(library.files).filter(value=>!value.virtual_reference&&(value.storage_section==='intake'||value.automatic_acquisition)).slice(0,400)){
      if(redact(`${document.name} ${document.relative_path}`))continue;
      const watch=document.automatic_acquisition===true;
      candidates.push(item({id:`document:${document.id}`,kind:watch?'watch':'document',origin:watch?'Veille scientifique':'Bibliothèque',title:document.name,summary:document.public_summary||document.thesis_interest||'Nouveau document à qualifier avant son usage doctoral.',detail:[document.authors?.join(', '),document.year,Number.isFinite(Number(document.usefulness_percent))?`${document.usefulness_percent}% d’utilité estimée`:null].filter(Boolean).join(' · '),created_at:document.deposited_at||document.modified_at,priority:document.priority||'medium',url:`/bibliotheque?document=${encodeURIComponent(document.id)}`,suggested_section:document.suggested_section||document.section,suggestion_reason:document.suggestion_reason||'Classement robot à confirmer.',source_id:document.id,dedupe_key:document.sha256?`sha256:${document.sha256}`:`document:${document.id}`,metadata:{document_role:document.document_role||'source',source_identity_status:document.source_identity_status||'UNVERIFIED',access_status:document.access_status||'local'}}));
    }
    const reading=safe(options.readingProvider||(()=>({documents:[]})),{documents:[]},errors,'marqueurs de lecture');
    for(const document of list(reading.documents))for(const marker of list(document.markers).filter(value=>!value.evidence_handoff_at)){
      candidates.push(item({id:`reading:${marker.id}`,kind:'reading_marker',origin:marker.origin==='VOICE_LOCAL_STT'?'Idée vocale':'Centre de lecture',title:`${marker.type||'Note'} · ${document.name||'Document'}`,summary:marker.note,detail:[marker.page?`p. ${marker.page}`:null,marker.audio_seconds!==null&&marker.audio_seconds!==undefined?`${Math.floor(marker.audio_seconds/60)} min`:null].filter(Boolean).join(' · '),created_at:marker.created_at,priority:marker.type==='VERIFY'?'high':'medium',url:`/centre-lecture?document=${encodeURIComponent(document.id)}`,source_id:marker.id,dedupe_key:`reading:${marker.id}`,metadata:{marker_type:marker.type,document_id:document.id,scientific_evidence:false}}));
    }
    const annotations=safe(options.zoteroProvider||(()=>readJson(zoteroAnnotationsFile,{annotations:[]})),{annotations:[]},errors,'annotations Zotero');
    for(const annotation of list(annotations.annotations).slice(0,500)){
      const quote=clean(annotation.text||annotation.note||annotation.comment,4000);if(!quote||redact(`${annotation.parent_title} ${quote}`))continue;
      const sourceId=clean(annotation.item_key||annotation.id||key(quote),120);
      candidates.push(item({id:`zotero:${sourceId}`,kind:'zotero_annotation',origin:'Zotero / BOOX',title:annotation.parent_title||'Annotation Zotero',summary:quote,detail:annotation.page?`p. ${annotation.page}`:'Page non indiquée',created_at:annotation.modified_at||annotation.created_at,priority:'medium',url:'/zotero',source_id:sourceId,dedupe_key:`zotero:${sourceId}`,metadata:{page:annotation.page||null,scientific_evidence:false}}));
    }
    const notes=safe(options.zoteroNotesProvider||(()=>({notes:[]})),{notes:[]},errors,'fiches Zotero');
    for(const note of list(notes.notes).filter(value=>value.status==='DRAFT').slice(0,200))candidates.push(item({id:`note:${note.id}`,kind:'research_note',origin:'Fiche Zotero',title:note.source?.parent_title||'Fiche de lecture',summary:note.researcher_note||note.thesis_interest||note.source?.quote,detail:note.source?.page?`p. ${note.source.page}`:'À vérifier dans le PDF',created_at:note.updated_at||note.created_at,priority:'medium',url:'/zotero',source_id:note.id,dedupe_key:`note:${note.id}`,metadata:{evidence_status:note.evidence_status||'UNVERIFIED',relation_status:note.relation_status||'INFERENCE'}}));
    const decisions=safe(options.decisionProvider||(()=>({decisions:[]})),{decisions:[]},errors,'messages de direction');
    for(const decision of list(decisions.decisions).filter(value=>['PROPOSED','TO_DISCUSS'].includes(value.status)).slice(0,150)){
      if(redact(`${decision.statement} ${decision.source_excerpt}`))continue;
      candidates.push(item({id:`director:${decision.id}`,kind:'director_message',origin:decision.source_type==='DIRECTOR_MEETING'?'Direction de thèse':'Décisions doctorales',title:decision.statement,summary:decision.rationale||decision.source_excerpt||'Décision ou orientation à arbitrer.',detail:decision.source_reference,created_at:decision.updated_at||decision.created_at,priority:decision.status==='TO_DISCUSS'?'high':'medium',url:`/decisions-doctorales?id=${encodeURIComponent(decision.id)}`,source_id:decision.id,dedupe_key:`director:${decision.id}`,metadata:{decision_kind:decision.kind,status:decision.status,scientific_evidence:false}}));
    }
    const sandbox=safe(options.agentProvider||(()=>({runs:[]})),{runs:[]},errors,'productions d’agents');
    for(const run of list(sandbox.runs).filter(value=>value.status==='COMPLETED'&&value.document_available).slice(0,100))candidates.push(item({id:`agent:${run.id}`,kind:'agent_output',origin:'Miroir doctoral isolé',title:run.mission?.objective||`Production ${run.id}`,summary:'Production expérimentale terminée, isolée du manuscrit réel et disponible pour relecture.',detail:[run.mission?.section_type,run.audit?.decision].filter(Boolean).join(' · '),created_at:run.completed_at||run.created_at,priority:run.audit?.decision==='READY_FOR_HUMAN_REVIEW'?'medium':'low',url:`/labo-doctoral?run=${encodeURIComponent(run.id)}`,source_id:run.id,dedupe_key:`agent:${run.id}`,metadata:{isolated:true,canonical_write:false,audit_decision:run.audit?.decision||'UNVERIFIED'}}));
    const grouped=new Map();
    for(const candidate of candidates){const dedupe=candidate.dedupe_key||candidate.id,current=grouped.get(dedupe);if(!current){grouped.set(dedupe,candidate);continue}current.duplicate_count+=1;current.metadata.duplicate_origins=[...new Set([...(current.metadata.duplicate_origins||[]),current.origin,candidate.origin])];if(String(candidate.created_at||'')>String(current.created_at||''))current.created_at=candidate.created_at}
    const store=readStore(file),items=[...grouped.values()].map(candidate=>{const decision=store.decisions[candidate.id]||{};return {...candidate,decision:INBOX_DECISIONS.includes(decision.decision)?decision.decision:'PENDING',researcher_note:clean(decision.note,4000),decided_at:decision.decided_at||null}}).sort((a,b)=>{const order={PENDING:0,KEEP:1,DEFER:2,DONE:3,IGNORE:4},priority={high:0,medium:1,low:2};return order[a.decision]-order[b.decision]||priority[a.priority]-priority[b.priority]||String(b.created_at||'').localeCompare(String(a.created_at||''))});
    const counts=Object.fromEntries(INBOX_DECISIONS.map(value=>[value,items.filter(entry=>entry.decision===value).length]));
    const kinds=Object.fromEntries([...new Set(items.map(entry=>entry.kind))].map(value=>[value,items.filter(entry=>entry.kind===value).length]));
    return {generated_at:now(),items,counts:{total:items.length,...counts},kinds,errors,policy:{human_arbitration_required:true,automatic_manuscript_insertion:false,automatic_scientific_validation:false,classification_is_reversible:true,duplicates_grouped:true,raw_participant_data_forbidden:true,model_output_is_not_evidence:true}};
  }
  function decide(input={}){
    if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');
    const id=clean(input.id,180),decision=clean(input.decision,30).toUpperCase();if(!id)throw new Error('élément absent');if(!INBOX_DECISIONS.includes(decision)||decision==='PENDING')throw new Error('décision invalide');
    const current=build().items.find(entry=>entry.id===id);if(!current)throw new Error('élément introuvable');
    const store=readStore(file),stamp=now(),before=store.decisions[id]||null;store.decisions[id]={decision,note:clean(input.note,4000),decided_at:stamp,kind:current.kind,source_id:current.source_id};store.updated_at=stamp;store.audit.push({at:stamp,id,action:decision,before,after:store.decisions[id]});store.audit=store.audit.slice(-2000);atomic(file,store);
    return {success:true,item:{...current,...store.decisions[id]},warning:'Cette décision organise la boîte de réception. Elle ne valide pas scientifiquement la source et ne modifie pas le manuscrit.'};
  }
  return {build,decide};
}

export const SCIENTIFIC_INBOX_PATH=DEFAULT_FILE;
