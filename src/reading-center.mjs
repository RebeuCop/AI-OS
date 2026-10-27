import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const READING_CENTER_FILE = process.env.AIOS_READING_CENTER_FILE || 'Z:\\AIOS\\07_MEMOIRE\\LECTURE\\reading-center.json';
export const READING_STATUSES = ['UNSEEN','ORIENTED','LISTENING','LISTENED','READ','ANNOTATED','HUMAN_VALIDATED'];
export const READING_MARKER_TYPES = ['RETAIN','VERIFY','METHODOLOGY','HYPOTHESIS','CONCEPT','QUESTION'];
export const READING_HIGHLIGHT_COLORS = ['yellow','green','blue','pink','violet'];

const clean=(value,limit=4000)=>String(value??'').replace(/\u0000/g,'').trim().slice(0,limit);
const finite=value=>Number.isFinite(Number(value))?Math.max(0,Number(value)):null;
const now=()=>new Date().toISOString();
const VOICE_COMMANDS=[
  {type:'VERIFY',pattern:/^(?:a|à)\s+v[ée]rifier\b[\s,:-]*/i},
  {type:'METHODOLOGY',pattern:/^(?:m[ée]thodologie|m[ée]thode)\b[\s,:-]*/i},
  {type:'HYPOTHESIS',pattern:/^hypoth[èe]se\b[\s,:-]*/i},
  {type:'CONCEPT',pattern:/^concept\b[\s,:-]*/i},
  {type:'QUESTION',pattern:/^question\b[\s,:-]*/i},
  {type:'RETAIN',pattern:/^(?:(?:a|à)\s+retenir|retiens|note)\b[\s,:-]*/i}
];

export function parseDrivingCommand(value){
  const transcript=clean(value,6000);if(!transcript)throw new Error('commande vocale vide');
  const matched=VOICE_COMMANDS.find(command=>command.pattern.test(transcript));if(!matched)throw new Error('dites : à retenir, à vérifier, méthodologie, hypothèse, concept ou question');
  let note=transcript.replace(matched.pattern,'').trim();const pageMatch=note.match(/(?:^|\s)(?:page|p\.?)[\s:]*([0-9]{1,5})(?:\s|$)/i);const page=pageMatch?Number(pageMatch[1]):null;
  if(pageMatch)note=note.replace(pageMatch[0],' ').replace(/\s+/g,' ').trim();if(!note)throw new Error('ajoutez une note après la commande');
  return {type:matched.type,note,page,transcript};
}

function empty(){return {version:3,documents:{},markers:[],passage_decisions:{}}}
function read(file){try{const value=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));return {...empty(),...value,documents:value.documents||{},markers:Array.isArray(value.markers)?value.markers:[]}}catch{return empty()}}
function atomic(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temporary=`${file}.${process.pid}.${Date.now()}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');fs.renameSync(temporary,file)}
function normalizeBookmark(value){
  if(!value||typeof value!=='object')return null;
  const quote=clean(value.quote,1200);if(!quote)return null;
  return {quote,page:finite(value.page),prefix:clean(value.prefix,320),suffix:clean(value.suffix,320),created_at:clean(value.created_at,80)||now(),updated_at:clean(value.updated_at,80)||now()};
}
function defaultProgress(documentId){return {document_id:documentId,status:'UNSEEN',audio_progress_seconds:0,audio_duration_seconds:0,page:null,page_count:0,max_page_reached:0,read_progress_percent:0,personal_note:'',bookmark:null,created_at:now(),updated_at:now(),last_opened_at:null,human_validated_at:null}}
function normalizeProgress(documentId,value={}){
  const progress={...defaultProgress(documentId),...value};
  progress.bookmark=normalizeBookmark(progress.bookmark);
  progress.page=finite(progress.page);progress.page_count=finite(progress.page_count)||0;progress.max_page_reached=Math.max(finite(progress.max_page_reached)||0,progress.page||0);
  progress.read_progress_percent=progress.page_count?Math.min(100,Math.round(progress.max_page_reached/progress.page_count*100)):Math.min(100,finite(progress.read_progress_percent)||0);
  if(['READ','HUMAN_VALIDATED'].includes(progress.status))progress.read_progress_percent=100;
  return progress;
}
function episodeFor(documentId,podcasts=[]){return [...podcasts].filter(item=>item?.input?.format==='lecture_integrale'&&item.input.selected_source_ids?.includes(documentId)).sort((a,b)=>String(b.updated_at||b.created_at).localeCompare(String(a.updated_at||a.created_at)))[0]||null}

export function createReadingCenter({file=READING_CENTER_FILE,libraryProvider=()=>({files:[]}),podcastProvider=()=>({episodes:[]}),reportProvider=()=>null}={}){
  function save(store){atomic(file,store);return store}
  function library(){return (libraryProvider({limit:1200}).files||[]).filter(item=>!item.virtual_reference&&item.document_role!=='analysis_report')}
  function state(){
    const store=read(file),podcasts=podcastProvider()?.episodes||[];
    const documents=library().map(document=>{
      const progress=normalizeProgress(document.id,store.documents[document.id]||{});
      const episode=episodeFor(document.id,podcasts);let robotPassages=[];
      if(document.report_id)try{const report=reportProvider(document.report_id),decisions=store.passage_decisions?.[document.id]||{};robotPassages=(Array.isArray(report?.evidence_passages)?report.evidence_passages:[]).filter(passage=>passage?.quote&&finite(passage?.page)).map(passage=>({id:clean(passage.id,160),page:finite(passage.page),quote:clean(passage.quote,12000),quote_translation:clean(passage.localized?.fr?.quote_translation,12000),category:clean(passage.category,200),relevance:clean(passage.relevance,2000),verification_level:clean(passage.verification_level,80)||'VERIFIED_ROBOT',decision:decisions[passage.id]?.status||'PENDING',decided_at:decisions[passage.id]?.decided_at||null}));}catch{}
      return {...document,reading:progress,markers:store.markers.filter(marker=>marker.document_id===document.id).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))),robot_passages:robotPassages,car_pack:episode?{id:episode.id,status:episode.status,title:episode.title||document.name,audio_ready:episode.status==='completed',duration_seconds:episode.timeline?.total_seconds||0,updated_at:episode.updated_at||episode.created_at}:null};
    }).sort((a,b)=>{
      const done=new Set(['READ','ANNOTATED','HUMAN_VALIDATED']);
      return Number(done.has(a.reading.status))-Number(done.has(b.reading.status))||Number(b.usefulness_percent||0)-Number(a.usefulness_percent||0)||String(b.deposited_at||b.modified_at).localeCompare(String(a.deposited_at||a.modified_at));
    });
    const counts=Object.fromEntries(READING_STATUSES.map(status=>[status,documents.filter(item=>item.reading.status===status).length]));
    const progress={started:documents.filter(item=>item.reading.read_progress_percent>0).length,completed:documents.filter(item=>item.reading.read_progress_percent>=100).length,average_percent:documents.length?Math.round(documents.reduce((sum,item)=>sum+item.reading.read_progress_percent,0)/documents.length):0};
    return {generated_at:now(),documents,counts,markers:store.markers.length,progress,statuses:READING_STATUSES,marker_types:READING_MARKER_TYPES,highlight_colors:READING_HIGHLIGHT_COLORS,policy:{listened_is_not_read:true,human_validation_requires_confirmation:true,markers_are_personal_notes_not_scientific_evidence:true,evidence_handoff_is_proposal_only:true,server_persistence:true,cross_device_private_access:true}};
  }
  function updateProgress(input={}){
    const documentId=clean(input.document_id,2400);if(!documentId)throw new Error('document absent');
    const exists=library().some(item=>item.id===documentId);if(!exists)throw new Error('document introuvable dans la bibliothèque');
    const store=read(file),current=normalizeProgress(documentId,store.documents[documentId]||{});
    const status=input.status?clean(input.status,40):current.status;if(!READING_STATUSES.includes(status))throw new Error('statut de lecture invalide');
    if(status==='READ'&&current.read_progress_percent<90&&input.external_read_confirmation!==true)throw new Error('parcourez le document dans le lecteur ou confirmez une lecture effectuée ailleurs');
    if(status==='HUMAN_VALIDATED'&&(input.human_confirmation!==true||current.read_progress_percent<90))throw new Error(current.read_progress_percent<90?'lecture presque complète requise avant validation humaine':'confirmation humaine obligatoire');
    const updated={...current,status,updated_at:now()};
    if(input.audio_progress_seconds!==undefined)updated.audio_progress_seconds=finite(input.audio_progress_seconds)??current.audio_progress_seconds;
    if(input.audio_duration_seconds!==undefined)updated.audio_duration_seconds=finite(input.audio_duration_seconds)??current.audio_duration_seconds;
    if(input.page!==undefined)updated.page=finite(input.page);
    if(input.page_count!==undefined)updated.page_count=finite(input.page_count)||current.page_count;
    if(updated.page!==null)updated.max_page_reached=Math.max(current.max_page_reached||0,updated.page);
    updated.read_progress_percent=updated.page_count?Math.min(100,Math.round(updated.max_page_reached/updated.page_count*100)):current.read_progress_percent;
    if(input.opened===true)updated.last_opened_at=now();
    if(input.personal_note!==undefined)updated.personal_note=clean(input.personal_note,12000);
    if(input.clear_bookmark===true)updated.bookmark=null;
    if(input.bookmark!==undefined&&input.clear_bookmark!==true){const bookmark=normalizeBookmark(input.bookmark);if(!bookmark)throw new Error('phrase du marque-page absente');updated.bookmark={...bookmark,created_at:current.bookmark?.created_at||bookmark.created_at,updated_at:now()};if(bookmark.page!==null){updated.page=bookmark.page;updated.max_page_reached=Math.max(updated.max_page_reached||0,bookmark.page)}}
    if(['READ','HUMAN_VALIDATED'].includes(status))updated.read_progress_percent=100;
    if(status==='HUMAN_VALIDATED')updated.human_validated_at=now();
    store.documents[documentId]=updated;save(store);return updated;
  }
  function addMarker(input={}){
    const documentId=clean(input.document_id,2400),type=clean(input.type,40);if(!documentId||!library().some(item=>item.id===documentId))throw new Error('document introuvable');if(!READING_MARKER_TYPES.includes(type))throw new Error('type de marqueur invalide');
    const quote=clean(input.quote,12000),note=clean(input.note,6000)||quote;if(!note&&!quote)throw new Error('passage ou note du marqueur absent');
    const requestedColor=clean(input.color,20).toLowerCase(),color=READING_HIGHLIGHT_COLORS.includes(requestedColor)?requestedColor:'yellow';
    const markerId=`marker-${crypto.randomUUID()}`;const marker={id:markerId,sync_id:markerId,document_id:documentId,type,note,quote,color,page:finite(input.page),audio_seconds:finite(input.audio_seconds),episode_id:clean(input.episode_id,80)||null,origin:clean(input.origin,40)||'MANUAL',created_at:now(),updated_at:now(),evidence_handoff_at:null};
    const store=read(file);store.markers.push(marker);const current={...defaultProgress(documentId),...(store.documents[documentId]||{})};if(!['READ','HUMAN_VALIDATED'].includes(current.status))current.status='ANNOTATED';current.updated_at=now();store.documents[documentId]=current;save(store);return marker;
  }
  function decideRobotPassage(input={}){
    const documentId=clean(input.document_id,2400),passageId=clean(input.passage_id,160),status=clean(input.status,30).toUpperCase();if(!['ACCEPTED','REJECTED'].includes(status))throw new Error('décision de passage invalide');
    const document=library().find(item=>item.id===documentId);if(!document?.report_id)throw new Error('rapport documentaire introuvable');const report=reportProvider(document.report_id),passage=(report?.evidence_passages||[]).find(item=>String(item.id)===passageId);if(!passage)throw new Error('passage proposé introuvable');
    const store=read(file),progress=normalizeProgress(documentId,store.documents[documentId]||{}),page=finite(passage.page);if(!progress.last_opened_at||progress.max_page_reached<page)throw new Error(`lisez d’abord le document jusqu’à la page ${page} avant de décider`);
    store.passage_decisions=store.passage_decisions||{};store.passage_decisions[documentId]=store.passage_decisions[documentId]||{};store.passage_decisions[documentId][passageId]={status,decided_at:now(),note:clean(input.note,2000)};
    store.markers=store.markers.filter(marker=>!(marker.document_id===documentId&&marker.robot_passage_id===passageId));
    if(status==='ACCEPTED')store.markers.push({id:`marker-${crypto.randomUUID()}`,document_id:documentId,type:'RETAIN',note:clean(input.note,6000)||clean(passage.relevance,6000)||clean(passage.quote,6000),quote:clean(passage.quote,12000),quote_translation:clean(passage.localized?.fr?.quote_translation,12000),color:'yellow',page,audio_seconds:null,episode_id:null,origin:'ROBOT_ACCEPTED_HUMAN',robot_passage_id:passageId,created_at:now(),evidence_handoff_at:null});
    if(status==='ACCEPTED'&&!['READ','HUMAN_VALIDATED'].includes(progress.status))progress.status='ANNOTATED';progress.updated_at=now();store.documents[documentId]=progress;save(store);return {document_id:documentId,passage_id:passageId,status,page};
  }
  function addVoiceMarker(input={}){const parsed=parseDrivingCommand(input.transcript);return addMarker({...input,...parsed,page:parsed.page??input.page,origin:'VOICE_LOCAL_STT'})}
  function removeMarker(input={}){const id=clean(input.id,120),store=read(file),index=store.markers.findIndex(item=>item.id===id);if(index<0)throw new Error('marqueur introuvable');const [removed]=store.markers.splice(index,1);save(store);return removed}
  function prepareEvidence(input={}){
    const markerId=clean(input.marker_id,120),store=read(file),index=store.markers.findIndex(item=>item.id===markerId);if(index<0)throw new Error('marqueur introuvable');
    const marker=store.markers[index],document=library().find(item=>item.id===marker.document_id);if(!document?.report_id)throw new Error('rapport documentaire requis avant passage dans l’Atelier de preuves');
    marker.evidence_handoff_at=now();marker.evidence_status='PROPOSED';save(store);
    return {marker,target_url:`/atelier-preuves?report=${encodeURIComponent(document.report_id)}&reading_marker=${encodeURIComponent(marker.id)}`,status:'PROPOSED',warning:'Le marqueur reste une note personnelle. Le passage source doit être localisé puis validé humainement dans l’Atelier de preuves.'};
  }
  function syncRemote(input={}){
    const store=read(file),documents=library(),available=new Set(documents.map(item=>item.id)),remoteItems=Array.isArray(input.items)?input.items.slice(0,2000):[];
    const remoteToLocal={TO_READ:'UNSEEN',READING:'ORIENTED',READ:'READ',HUMAN_VERIFIED:'HUMAN_VALIDATED'};let imported=0;
    for(const remote of remoteItems){
      const documentId=clean(remote.document_id,2400);if(!available.has(documentId))continue;
      const current=normalizeProgress(documentId,store.documents[documentId]||{}),remoteUpdated=Date.parse(remote.updated_at||0)||0,currentUpdated=Date.parse(current.updated_at||0)||0;
      if(remoteUpdated>currentUpdated){const status=remoteToLocal[remote.reading_status]||current.status;store.documents[documentId]=normalizeProgress(documentId,{...current,status,page:finite(remote.last_page)??current.page,page_count:finite(remote.page_count)??current.page_count,read_progress_percent:finite(remote.progress_percent)??current.read_progress_percent,personal_note:clean(remote.researcher_note,12000)||current.personal_note,bookmark:Object.prototype.hasOwnProperty.call(remote,'bookmark')?normalizeBookmark(remote.bookmark):current.bookmark,updated_at:new Date(remoteUpdated).toISOString(),last_opened_at:clean(remote.last_opened_at,80)||current.last_opened_at});imported++}
      for(const annotation of Array.isArray(remote.annotations)?remote.annotations:[]){const syncId=clean(annotation.sync_id||annotation.id,160);if(!syncId||store.markers.some(marker=>marker.sync_id===syncId||marker.remote_annotation_id===syncId))continue;const quote=clean(annotation.quote,12000),note=clean(annotation.note,6000)||quote;if(!quote&&!note)continue;store.markers.push({id:`marker-${crypto.randomUUID()}`,sync_id:syncId,remote_annotation_id:clean(annotation.id,160)||syncId,document_id:documentId,type:READING_MARKER_TYPES.includes(annotation.type)?annotation.type:'RETAIN',note,quote,color:READING_HIGHLIGHT_COLORS.includes(annotation.color)?annotation.color:'yellow',page:finite(annotation.page),audio_seconds:null,episode_id:null,origin:'VPS_SYNC',created_at:clean(annotation.created_at,80)||now(),updated_at:clean(annotation.updated_at,80)||clean(annotation.created_at,80)||now(),evidence_handoff_at:null});imported++}
    }
    if(imported)save(store);
    const localToRemote={UNSEEN:'TO_READ',ORIENTED:'READING',LISTENING:'READING',LISTENED:'READING',READ:'READ',ANNOTATED:'READING',HUMAN_VALIDATED:'HUMAN_VERIFIED'},requested=new Set((Array.isArray(input.document_ids)?input.document_ids:remoteItems.map(item=>item.document_id)).map(value=>clean(value,2400)).filter(value=>available.has(value)));
    const items=[...requested].map(documentId=>{const progress=normalizeProgress(documentId,store.documents[documentId]||{}),document=documents.find(item=>item.id===documentId);return {document_id:documentId,title:document?.name||'Document',reading_status:localToRemote[progress.status]||'TO_READ',progress_percent:progress.read_progress_percent,last_page:progress.page||0,page_count:progress.page_count||0,researcher_note:progress.personal_note||'',bookmark:progress.bookmark,last_opened_at:progress.last_opened_at,updated_at:progress.updated_at,annotations:store.markers.filter(marker=>marker.document_id===documentId).map(marker=>({id:marker.remote_annotation_id||marker.sync_id||marker.id,sync_id:marker.sync_id||marker.id,quote:marker.quote||'',page:marker.page,note:marker.note||'',type:marker.type,color:marker.color,created_at:marker.created_at,updated_at:marker.updated_at||marker.created_at}))};});
    return {success:true,imported,items};
  }
  return {state,updateProgress,addMarker,decideRobotPassage,addVoiceMarker,removeMarker,prepareEvidence,syncRemote};
}

export const __test={episodeFor,parseDrivingCommand};
