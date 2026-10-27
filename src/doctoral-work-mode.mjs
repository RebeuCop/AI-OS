import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DOCTORAL_WORK_FILE=process.env.AIOS_DOCTORAL_WORK_FILE||'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\work-mode.json';
export const WORK_MODES=Object.freeze({
  lecture:{label:'Lire et comprendre',route:'/centre-lecture',model:'qwen3.5:9b-q8_0',minimum_sources:1,heavy:false,words_per_hour:0},
  reflexion:{label:'Réfléchir à une question',route:'/analyse-doctorale',model:'qwen3.5:9b-q8_0',minimum_sources:1,heavy:false,words_per_hour:500},
  rendez_vous:{label:'Préparer un rendez-vous',route:'/session-scientifique',model:'qwen3.5:9b-q8_0',minimum_sources:1,heavy:false,words_per_hour:650},
  redaction:{label:'Préparer une section',route:'/labo-doctoral',model:'gemma3:12b-it-q8_0',minimum_sources:2,heavy:true,words_per_hour:1000},
  revision:{label:'Réviser un texte existant',route:'/validation-editoriale',model:'gemma3:12b-it-q8_0',minimum_sources:1,heavy:true,words_per_hour:850}
});
const OUTCOMES=new Set(['completed','continue','blocked']);
const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|identit(?:e|é)s? de participant|\\Donnees_brutes\\|\\Consentements\\)/i;
const now=()=>new Date().toISOString();
const clean=(value,limit=12000)=>String(value??'').replace(/\u0000/g,'').trim().slice(0,limit);
const list=value=>Array.isArray(value)?value:[];
function empty(){return {version:1,active_id:null,sessions:[],updated_at:null}}
function read(file){try{return {...empty(),...JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}}catch{return empty()}}
function atomic(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temporary=`${file}.${process.pid}.${Date.now()}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify({...value,updated_at:now()},null,2)}\n`,'utf8');fs.renameSync(temporary,file)}
function rejectSensitive(value){if(SENSITIVE.test(JSON.stringify(value||{})))throw new Error('les données brutes, consentements et identités participantes restent hors de ce mode')}
function modeOf(value){const id=clean(value,40);if(!WORK_MODES[id])throw new Error('mode de travail inconnu');return {id,...WORK_MODES[id]}}
function compactDocument(file){return {id:file.id,name:file.name||file.title||'Document sans titre',section:file.section||'',modified_at:file.modified_at||null,source_identity_status:file.source_identity_status||file.evidence_status||'UNVERIFIED',usefulness_percent:Number.isFinite(Number(file.usefulness_percent))?Number(file.usefulness_percent):null,thesis_interest:clean(file.thesis_interest||file.public_summary,900),human_verified:Boolean(file.human_verified||file.verified_human)}}
function reportStatus(report){const human=Boolean(report?.verification?.human_verified||report?.human_verified||report?.status==='VERIFIED_HUMAN');const robot=Boolean(report?.verification?.robot_verified||report?.robot_verified||report?.status==='VERIFIED_ROBOT'||report?.generated_at);return human?'VERIFIED_HUMAN':robot?'VERIFIED_ROBOT':'UNVERIFIED'}

export function createDoctoralWorkMode({file=DOCTORAL_WORK_FILE,libraryProvider=()=>({files:[]}),reportProvider=()=>null,resourceProvider=()=>({mode:'NORMAL',scheduler:{active:null,queue:[]}})}={}){
  function prepare(input={}){
    rejectSensitive(input);const mode=modeOf(input.mode||'reflexion'),objective=clean(input.objective,6000);if(objective.length<12)throw new Error('précisez l’objectif en une phrase complète');
    const duration=Math.max(15,Math.min(240,Number(input.duration_minutes)||45)),library=list(libraryProvider()?.files),ids=[...new Set(list(input.document_ids).map(value=>clean(value,2400)).filter(Boolean))].slice(0,40),found=ids.map(id=>library.find(item=>item.id===id)).filter(Boolean),missing=ids.filter(id=>!found.some(item=>item.id===id));
    const documents=found.map(compactDocument),reports=[];for(const document of documents){try{const report=reportProvider(document.id);reports.push({document_id:document.id,status:reportStatus(report)})}catch{reports.push({document_id:document.id,status:'UNVERIFIED'})}}
    const verifiedHuman=reports.filter(item=>item.status==='VERIFIED_HUMAN').length,verifiedRobot=reports.filter(item=>item.status==='VERIFIED_ROBOT').length,warnings=[];
    if(documents.length<mode.minimum_sources)warnings.push(`${mode.minimum_sources} source(s) au minimum recommandée(s) pour ce mode; ${documents.length} sélectionnée(s).`);
    if(missing.length)warnings.push(`${missing.length} document(s) sélectionné(s) ne sont plus disponibles.`);
    if(documents.length&&verifiedHuman===0)warnings.push('Aucune source sélectionnée n’est encore validée humainement : les résultats resteront des propositions à contrôler.');
    const requestedWords=Math.max(0,Math.min(30000,Number(input.target_words)||0)),suggestedWords=mode.words_per_hour?Math.max(350,Math.round(mode.words_per_hour*duration/60/50)*50):0,targetWords=requestedWords||suggestedWords;
    const resource=resourceProvider()||{},scheduler=resource.scheduler||{},ready=documents.length>=mode.minimum_sources&&missing.length===0;
    return {token:crypto.createHash('sha256').update(JSON.stringify({mode:mode.id,objective,duration,ids,targetWords})).digest('hex').slice(0,24),created_at:now(),mode,objective,duration_minutes:duration,deliverable:clean(input.deliverable,300)||`${mode.label} · résultat de séance`,target_words:targetWords,documents,reports,source_summary:{selected:documents.length,verified_human:verifiedHuman,verified_robot:verifiedRobot,unverified:reports.length-verifiedHuman-verifiedRobot},scientific_status:ready?'READY_WITH_HUMAN_REVIEW':'SOURCES_INCOMPLETE',ready,warnings,resource_plan:{heavy_work_required:mode.heavy,policy:mode.heavy?'La charge sera réservée par l’ordonnanceur à l’ouverture de la production.':'Aucune charge GPU lourde réservée par cette séance.',current_mode:resource.mode||'NORMAL',active:scheduler.active||null,queued:list(scheduler.queue).length},estimated_time_minutes:duration,policy:{preflight_required:true,human_confirmation_required:true,automatic_manuscript_write:false,scientific_validation_remains_human:true,raw_participant_data_forbidden:true}};
  }
  function state(){const store=read(file),active=store.sessions.find(item=>item.id===store.active_id&&item.status==='IN_PROGRESS')||null;return {generated_at:now(),active,history:store.sessions.slice().reverse().slice(0,40),modes:Object.entries(WORK_MODES).map(([id,value])=>({id,...value})),policy:{one_active_session:true,preflight_required:true,automatic_manuscript_write:false,human_validation:true}}}
  function start(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');const preflight=prepare(input);if(!preflight.ready&&input.accept_source_warning!==true)throw new Error('sources insuffisantes : confirmez explicitement le démarrage avec avertissement');const store=read(file),active=store.sessions.find(item=>item.id===store.active_id&&item.status==='IN_PROGRESS');if(active)throw new Error('une séance est déjà en cours');const record={id:`work:${crypto.randomUUID()}`,status:'IN_PROGRESS',started_at:now(),updated_at:now(),finished_at:null,preflight,checkpoints:[],notes:'',outcome:null,next_action:'',human_validated:false};store.sessions.push(record);store.active_id=record.id;atomic(file,store);return record}
  function checkpoint(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');rejectSensitive(input);const store=read(file),record=store.sessions.find(item=>item.id===clean(input.session_id,120));if(!record||record.status!=='IN_PROGRESS')throw new Error('séance active introuvable');const note=clean(input.note,10000);if(!note)throw new Error('point d’étape vide');record.checkpoints.push({id:`checkpoint:${crypto.randomUUID()}`,created_at:now(),note});record.notes=clean(input.notes||record.notes,30000);record.updated_at=now();atomic(file,store);return record}
  function finish(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');rejectSensitive(input);const outcome=OUTCOMES.has(input.outcome)?input.outcome:null;if(!outcome)throw new Error('bilan obligatoire');const store=read(file),record=store.sessions.find(item=>item.id===clean(input.session_id,120));if(!record||record.status!=='IN_PROGRESS')throw new Error('séance active introuvable');record.status='FINISHED';record.outcome=outcome;record.notes=clean(input.notes||record.notes,30000);record.next_action=clean(input.next_action,5000);record.human_validated=Boolean(input.human_validated);record.finished_at=now();record.updated_at=record.finished_at;store.active_id=null;atomic(file,store);return record}
  return {prepare,state,start,checkpoint,finish};
}

export const __test={modeOf,compactDocument,reportStatus,rejectSensitive};
