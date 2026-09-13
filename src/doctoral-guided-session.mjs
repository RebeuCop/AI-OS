import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {completeWeeklySession,getWeeklyPlanState} from './doctoral-weekly-plan.mjs';
import {getThesisLinkState} from './thesis-links.mjs';

export const GUIDED_SESSION_FILE=process.env.AIOS_GUIDED_SESSION_FILE||'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\guided-sessions.json';
const OUTCOMES=new Set(['completed','continue','blocked']);
const SENSITIVE=/(?:donnees[_ -]?brutes|données[_ -]?brutes|consentements?|participant(?:e|s)?[_ -]?(?:identifi|nom)|\\\\Donnees_brutes\\\\|\\\\Consentements\\\\)/i;
const CHAPTER_BY_PHASE={lecture:'cadre-theorique',cadre_theorique:'cadre-theorique',methodologie:'methodologie',terrain:'methodologie',analyse:'resultats',redaction:'introduction',administratif:null,autre:null};
const STOP=new Set(['avec','dans','pour','sans','cette','aussi','faire','mettre','travail','thèse','these','doctorat','doctoral','article','chapitre','séance','seance']);

function text(value,limit=12000){return String(value??'').trim().slice(0,limit)}
function empty(){return {version:1,sessions:[],updated_at:null}}
function read(){try{const value=JSON.parse(fs.readFileSync(GUIDED_SESSION_FILE,'utf8').replace(/^\uFEFF/,''));return {version:1,sessions:Array.isArray(value.sessions)?value.sessions:[],updated_at:value.updated_at||null}}catch{return empty()}}
function write(store){fs.mkdirSync(path.dirname(GUIDED_SESSION_FILE),{recursive:true});const value={...store,updated_at:new Date().toISOString()};const temporary=GUIDED_SESSION_FILE+'.tmp-'+process.pid;fs.writeFileSync(temporary,JSON.stringify(value,null,2),'utf8');fs.renameSync(temporary,GUIDED_SESSION_FILE);return value}
function rejectSensitive(value){if(SENSITIVE.test(JSON.stringify(value||{})))throw new Error('les notes de séance ne doivent contenir ni données brutes, ni consentements, ni identité de participant')}
function normalize(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ')}
function keywords(session){return [...new Set(normalize(session.title+' '+session.description).split(/\s+/).filter(word=>word.length>=4&&!STOP.has(word)))].slice(0,16)}
function selectedPlan(planId,sessionId){const weekly=getWeeklyPlanState(),plan=weekly.current;if(!plan||plan.id!==text(planId,300))throw new Error('planning actif introuvable');const session=plan.sessions.find(item=>item.id===text(sessionId,300));if(!session)throw new Error('séance planifiée introuvable');return {weekly,plan,session}}
function relatedEntities(session){
  let state;try{state=getThesisLinkState()}catch{return []}
  const terms=keywords(session),explicitHypotheses=[...normalize(session.title+' '+session.description).matchAll(/\bh([1-4])\b/g)].map(match=>'hypothesis:h'+match[1]);
  return state.entities.map(entity=>{const hay=normalize(entity.label+' '+(entity.description||'')),hits=terms.filter(term=>hay.includes(term)).length,phaseBoost=session.phase==='methodologie'&&entity.kind==='method'?4:session.phase==='cadre_theorique'&&['concept','hypothesis'].includes(entity.kind)?2:session.phase==='lecture'&&['article','document'].includes(entity.kind)?2:0,explicit=explicitHypotheses.includes(entity.id)?6:0;return {...entity,_score:hits*3+phaseBoost+explicit}}).filter(entity=>entity._score>0).sort((a,b)=>b._score-a._score||a.label.localeCompare(b.label,'fr')).slice(0,8).map(({_score,...entity})=>entity)
}
function resources(session){
  const chapter=CHAPTER_BY_PHASE[session.phase],topic=encodeURIComponent('Séance doctorale : '+session.title+'. Aide-moi à avancer, questionne mon raisonnement et distingue les sources, les inférences et mes idées.');
  return {manuscript:chapter?{label:'Ouvrir le chapitre conseillé',url:'/manuscrit?chapter='+encodeURIComponent(chapter),chapter_id:chapter}:null,library:{label:'Consulter la bibliothèque',url:'/bibliotheque'},network:{label:'Explorer le réseau cognitif',url:'/aios-3d'},conversation:{label:'Discuter avec le Directeur AIOS',url:'/aios-live?project=these&topic='+topic},evidence:{label:'Ouvrir l’atelier de preuves',url:'/atelier-preuves'},related_entities:relatedEntities(session)}
}
function publicRecord(record){return record?{...record}:null}
function findRecord(store,id){const record=store.sessions.find(item=>item.id===text(id,300));if(!record)throw new Error('séance de travail introuvable');return record}

export function getGuidedSessionState(input={}){
  const weekly=getWeeklyPlanState(),store=read(),plan=weekly.current,sessionId=text(input.session_id,300),planId=text(input.plan_id,300),selected=plan&&(!planId||plan.id===planId)?plan.sessions.find(item=>item.id===sessionId)||null:null,planRecords=plan&&(!planId||plan.id===planId)?store.sessions.filter(item=>item.plan_id===plan.id).slice().reverse():[],records=selected?planRecords.filter(item=>item.weekly_session_id===selected.id):planRecords;
  return {generated_at:new Date().toISOString(),plan,selected_session:selected,work_session:publicRecord(selected?(records.find(item=>item.status==='IN_PROGRESS')||records[0]||null):null),history:records.map(publicRecord),resources:selected?resources(selected):null,counts:{records:store.sessions.length,plan_records:planRecords.length,available_sessions:plan?.sessions?.length||0},policy:{approved_plan_required:true,human_confirmation_required:true,automatic_task_completion:false,automatic_manuscript_write:false,raw_participant_data_forbidden:true,local_notes:true}}
}
export function startGuidedSession(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');const {plan,session}=selectedPlan(input.plan_id,input.session_id);if(!['APPROVED_LOCAL','CALENDAR_PROPOSED'].includes(plan.state))throw new Error('validez d’abord le planning hebdomadaire');if(session.status==='COMPLETED')throw new Error('cette séance est déjà terminée');
  const store=read(),existing=store.sessions.find(item=>item.plan_id===plan.id&&item.weekly_session_id===session.id&&item.status==='IN_PROGRESS');if(existing)return publicRecord(existing);const now=new Date().toISOString(),record={id:'guided-session:'+crypto.randomUUID(),plan_id:plan.id,weekly_session_id:session.id,task_id:session.task_id,title:session.title,phase:session.phase,status:'IN_PROGRESS',notes:'',progress_note:'',next_action:'',outcome:null,started_at:now,updated_at:now,finished_at:null,weekly_session_completed:false,task_completed:false};store.sessions.push(record);write(store);return publicRecord(record)
}
export function saveGuidedSession(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');rejectSensitive(input);const store=read(),record=findRecord(store,input.work_session_id);if(record.status!=='IN_PROGRESS')throw new Error('cette séance est déjà clôturée');record.notes=text(input.notes,30000);record.progress_note=text(input.progress_note,5000);record.next_action=text(input.next_action,5000);record.updated_at=new Date().toISOString();write(store);return publicRecord(record)
}
export function finishGuidedSession(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');rejectSensitive(input);const store=read(),record=findRecord(store,input.work_session_id);if(record.status!=='IN_PROGRESS')throw new Error('cette séance est déjà clôturée');const outcome=OUTCOMES.has(input.outcome)?input.outcome:null;if(!outcome)throw new Error('bilan de séance obligatoire');record.notes=text(input.notes,30000);record.progress_note=text(input.progress_note,5000);record.next_action=text(input.next_action,5000);record.outcome=outcome;record.status='FINISHED';record.finished_at=new Date().toISOString();record.updated_at=record.finished_at;
  if(input.complete_weekly_session===true){const result=completeWeeklySession({plan_id:record.plan_id,session_id:record.weekly_session_id,complete_task:input.complete_task===true,human_confirmation:true});record.weekly_session_completed=result.completed;record.task_completed=result.task_completed}
  write(store);return {finished:true,record:publicRecord(record),note:record.weekly_session_completed?'Séance hebdomadaire mise à jour après confirmation.':'Bilan enregistré; planning et tâche inchangés.'}
}
export const __test={normalize,keywords,rejectSensitive,resources};
