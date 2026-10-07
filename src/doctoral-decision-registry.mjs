import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_FILE=process.env.AIOS_DOCTORAL_DECISIONS_FILE||'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\doctoral-decisions.json';
export const DECISION_STATUSES=Object.freeze(['PROPOSED','TO_DISCUSS','VALIDATED','REPLACED','ABANDONED']);
export const DECISION_KINDS=Object.freeze(['PROBLEMATIQUE','HYPOTHESIS','CONCEPT','METHODOLOGY','FIELD','POPULATION','PLAN','WRITING','ADMINISTRATION','OTHER']);
export const SOURCE_TYPES=Object.freeze(['ELYÈS','DIRECTOR_MEETING','DOCUMENT','CONVERSATION','FIELD_NOTE','OTHER']);
const clean=(value,max=4000)=>String(value??'').trim().slice(0,max);
const list=(value,max=30)=>Array.isArray(value)?[...new Set(value.map(item=>clean(item,300)).filter(Boolean))].slice(0,max):[];
const now=()=>new Date().toISOString();
function initial(){return {version:1,updated_at:null,decisions:[],audit:[]}}
function read(file=DEFAULT_FILE){try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}catch{return initial()}}
function write(state,file=DEFAULT_FILE){fs.mkdirSync(path.dirname(file),{recursive:true});const temp=`${file}.${process.pid}.tmp`;fs.writeFileSync(temp,JSON.stringify(state,null,2),'utf8');fs.renameSync(temp,file)}
function publicDecision(item){return {...item}}
function requireConfirmation(input){if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire')}
function validate(input,current={}){
  const statement=clean(input.statement??current.statement,5000);if(statement.length<12)throw new Error('décision trop courte');
  const status=DECISION_STATUSES.includes(input.status)?input.status:(current.status||'PROPOSED');
  const kind=DECISION_KINDS.includes(input.kind)?input.kind:(current.kind||'OTHER');
  const source_type=SOURCE_TYPES.includes(input.source_type)?input.source_type:(current.source_type||'ELYÈS');
  const source_reference=clean(input.source_reference??current.source_reference,1600);
  const source_excerpt=clean(input.source_excerpt??current.source_excerpt,5000);
  if(status==='VALIDATED'&&!source_reference)throw new Error('origine identifiable obligatoire pour une décision validée');
  return {statement,status,kind,source_type,source_reference,source_excerpt,rationale:clean(input.rationale??current.rationale,5000),supersedes_id:clean(input.supersedes_id??current.supersedes_id,120)||null,affected_hypotheses:list(input.affected_hypotheses??current.affected_hypotheses,8),affected_chapters:list(input.affected_chapters??current.affected_chapters,20),affected_tasks:list(input.affected_tasks??current.affected_tasks,30),affected_concepts:list(input.affected_concepts??current.affected_concepts,30),tags:list(input.tags??current.tags,30)};
}
function appendAudit(state,action,item,before=null){state.audit.push({id:`audit:${crypto.randomUUID()}`,at:now(),action,decision_id:item.id,before,after:publicDecision(item)});state.audit=state.audit.slice(-1000)}
export function listDoctoralDecisions({file=DEFAULT_FILE,status,kind,includeAudit=false}={}){const state=read(file);let items=state.decisions;if(status)items=items.filter(item=>item.status===status);if(kind)items=items.filter(item=>item.kind===kind);items=[...items].sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));return {generated_at:now(),decisions:items.map(publicDecision),counts:Object.fromEntries(DECISION_STATUSES.map(value=>[value,state.decisions.filter(item=>item.status===value).length])),options:{statuses:DECISION_STATUSES,kinds:DECISION_KINDS,source_types:SOURCE_TYPES},audit:includeAudit?state.audit:undefined,policy:{decision_is_not_scientific_evidence:true,human_confirmation_required:true,validated_requires_identifiable_origin:true,automatic_validation:false}}}
export function createDoctoralDecision(input,{file=DEFAULT_FILE}={}){requireConfirmation(input);const state=read(file),data=validate(input),stamp=now(),item={id:`decision:${crypto.randomUUID()}`,created_at:stamp,updated_at:stamp,...data};if(item.supersedes_id){const previous=state.decisions.find(value=>value.id===item.supersedes_id);if(!previous)throw new Error('décision remplacée introuvable');previous.status='REPLACED';previous.replaced_by_id=item.id;previous.updated_at=stamp;appendAudit(state,'REPLACED',previous)}state.decisions.push(item);state.updated_at=stamp;appendAudit(state,'CREATED',item);write(state,file);return publicDecision(item)}
export function updateDoctoralDecision(input,{file=DEFAULT_FILE}={}){requireConfirmation(input);const state=read(file),item=state.decisions.find(value=>value.id===clean(input.id,120));if(!item)throw new Error('décision introuvable');const before=publicDecision(item),data=validate(input,item);Object.assign(item,data,{updated_at:now()});if(item.supersedes_id&&item.supersedes_id!==item.id){const previous=state.decisions.find(value=>value.id===item.supersedes_id);if(previous&&previous.status!=='REPLACED'){previous.status='REPLACED';previous.replaced_by_id=item.id;previous.updated_at=item.updated_at;appendAudit(state,'REPLACED',previous)}}state.updated_at=item.updated_at;appendAudit(state,'UPDATED',item,before);write(state,file);return publicDecision(item)}
export function doctoralDecisionContext({file=DEFAULT_FILE,max=30}={}){const state=read(file),active=state.decisions.filter(item=>item.status==='VALIDATED').sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))).slice(0,max);if(!active.length)return '';return ['REGISTRE DES DÉCISIONS DOCTORALES VALIDÉES — gouvernance du projet, jamais preuve scientifique :',...active.map(item=>`- [${item.kind}] ${item.statement} | origine: ${item.source_type} — ${item.source_reference} | impacts: ${[...item.affected_hypotheses,...item.affected_chapters,...item.affected_concepts].join(', ')||'non renseignés'}`),'Toute contradiction avec ces décisions doit être signalée, jamais corrigée silencieusement.'].join('\n')}
export const __test={validate,initial};
