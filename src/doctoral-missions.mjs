import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.AIOS_DOCTORAL_MISSIONS_ROOT || 'Z:\\AIOS\\04_ANALYSES\\PILOTAGE_DOCTORAL';
const FILE = process.env.AIOS_DOCTORAL_MISSIONS_FILE || path.join(ROOT, 'missions-doctorales.json');

export const DOCTORAL_MISSION_MODES = Object.freeze({
  reflection: {label:'Réfléchir sur une question', description:'Discuter, préciser les présupposés et ouvrir des pistes.', tool:'director', destination:'Directeur AIOS', route:'/aios-live', target_mode:'discussion'},
  document_analysis: {label:'Analyser des documents', description:'Lire fidèlement, comparer et relier les sources.', tool:'analysis', destination:'Atelier d’analyse doctorale', route:'/analyse-doctorale', target_mode:'architecture'},
  contradictions: {label:'Chercher des contradictions', description:'Éprouver les raisonnements, limites et contre-arguments.', tool:'analysis', destination:'Atelier d’analyse doctorale', route:'/analyse-doctorale', target_mode:'critique'},
  outline: {label:'Préparer un plan', description:'Construire une architecture argumentative avant rédaction.', tool:'mirror', destination:'Miroir doctoral', route:'/labo-doctoral', target_mode:'problematique'},
  section: {label:'Préparer une section', description:'Cadrer une section sourcée sans toucher au manuscrit réel.', tool:'mirror', destination:'Miroir doctoral', route:'/labo-doctoral', target_mode:'exploration'},
  draft: {label:'Rédiger un brouillon', description:'Produire un brouillon doctoral isolé et contrôlable.', tool:'mirror', destination:'Miroir doctoral', route:'/labo-doctoral', target_mode:'ecriture'},
  revise: {label:'Réviser un texte existant', description:'Clarifier et renforcer un texte en conservant le sens.', tool:'analysis', destination:'Copilote d’écriture', route:'/analyse-doctorale', target_mode:'architecture'},
  meeting: {label:'Préparer un rendez-vous', description:'Préparer les questions, décisions et points de vigilance.', tool:'director', destination:'Directeur AIOS', route:'/aios-live', target_mode:'meeting'},
  bibliography: {label:'Construire une bibliographie', description:'Identifier et organiser les références à contrôler.', tool:'analysis', destination:'Atelier d’analyse doctorale', route:'/analyse-doctorale', target_mode:'comparaison'},
  podcast: {label:'Lancer un podcast', description:'Préparer un épisode pédagogique fondé sur les sources.', tool:'podcast', destination:'Thesis Podcast', route:'/podcasts', target_mode:'doctoral'}
});

const clean = (value, limit=6000) => String(value || '').replace(/\u0000/g, '').trim().slice(0, limit);
const list = (value, limit=80) => [...new Set((Array.isArray(value) ? value : []).map(item => clean(item, 240)).filter(Boolean))].slice(0, limit);
function empty(){return {version:1,items:[],updated_at:null}}
function read(){try{const value=JSON.parse(fs.readFileSync(FILE,'utf8').replace(/^\uFEFF/,''));return {version:1,items:Array.isArray(value.items)?value.items:[],updated_at:value.updated_at||null}}catch{return empty()}}
function write(store){fs.mkdirSync(path.dirname(FILE),{recursive:true});const tmp=FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(store,null,2)+'\n','utf8');fs.renameSync(tmp,FILE)}
function publicMode(id){const mode=DOCTORAL_MISSION_MODES[id];return mode?{id,...mode}:null}
function launchUrl(mission){
  const mode=DOCTORAL_MISSION_MODES[mission.mode];
  const params=new URLSearchParams({mission:mission.id});
  if(mode.tool==='director'){params.set('project','these');params.set('topic',mission.objective)}
  else if(mode.tool==='podcast')params.set('topic',mission.objective);
  else params.set('mode',mode.target_mode);
  return mode.route+'?'+params.toString();
}
export function listDoctoralMissionModes(){return Object.keys(DOCTORAL_MISSION_MODES).map(publicMode)}
export function listDoctoralMissions({limit=60}={}){const store=read();return {generated_at:new Date().toISOString(),modes:listDoctoralMissionModes(),missions:[...store.items].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,Math.min(200,Math.max(1,Number(limit)||60))),counts:{total:store.items.length,prepared:store.items.filter(x=>x.status==='PREPARED').length,in_progress:store.items.filter(x=>x.status==='IN_PROGRESS').length,completed:store.items.filter(x=>x.status==='COMPLETED').length},policy:{preparation_only:true,automatic_execution:false,automatic_manuscript_insertion:false,human_launch_required:true,model_consensus_is_evidence:false,raw_participant_data_forbidden:true}}}
export function createDoctoralMission(input={}){
  const modeId=clean(input.mode,60),mode=DOCTORAL_MISSION_MODES[modeId];
  if(!mode)throw new Error('mode doctoral inconnu');
  const objective=clean(input.objective,8000);
  if(objective.length<12)throw new Error('consigne trop courte');
  const now=new Date().toISOString();
  const mission={id:'doctoral-mission:'+crypto.randomUUID(),mode:modeId,mode_label:mode.label,objective,title:clean(input.title,240)||mode.label,notes:clean(input.notes,4000),document_ids:list(input.document_ids),use_library:input.use_library!==false,status:'PREPARED',destination:mode.destination,target_mode:mode.target_mode,created_at:now,updated_at:now,scientific_status:'INFERENCE',human_launch_required:true,automatic_execution:false};
  mission.launch_url=launchUrl(mission);
  const store=read();store.items.push(mission);store.updated_at=now;write(store);return mission;
}
export function updateDoctoralMission(input={}){
  const store=read(),index=store.items.findIndex(item=>item.id===clean(input.id,160));
  if(index<0)throw new Error('mission introuvable');
  const allowed=new Set(['PREPARED','IN_PROGRESS','COMPLETED','ARCHIVED']);
  const status=clean(input.status,40).toUpperCase();
  if(!allowed.has(status))throw new Error('statut non autorisé');
  store.items[index]={...store.items[index],status,updated_at:new Date().toISOString()};
  store.updated_at=store.items[index].updated_at;write(store);return store.items[index];
}
export const __test={launchUrl,read};

