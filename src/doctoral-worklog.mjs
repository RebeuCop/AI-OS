import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_FILE=process.env.AIOS_DOCTORAL_WORKLOG_FILE||'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\doctoral-worklog.json';
const clean=(value,limit=600)=>String(value??'').trim().slice(0,limit);
const now=()=>new Date().toISOString();
function empty(){return{version:1,sessions:[]}}
function read(file=DEFAULT_FILE){try{const value=JSON.parse(fs.readFileSync(file,'utf8'));return{...empty(),...value,sessions:Array.isArray(value.sessions)?value.sessions:[]}}catch{return empty()}}
function atomic(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temporary=file+'.'+process.pid+'.tmp';fs.writeFileSync(temporary,JSON.stringify(value,null,2),'utf8');fs.renameSync(temporary,file)}
function day(value){const parsed=new Date(value||Date.now());return Number.isFinite(parsed.getTime())?parsed.toISOString().slice(0,10):new Date().toISOString().slice(0,10)}
function totals(sessions){const current=Date.now(),week=current-7*86400000,month=current-30*86400000,sum=items=>items.reduce((total,item)=>total+Number(item.duration_seconds||0),0);return{today_seconds:sum(sessions.filter(item=>day(item.updated_at)===day())),week_seconds:sum(sessions.filter(item=>Date.parse(item.updated_at)>=week)),month_seconds:sum(sessions.filter(item=>Date.parse(item.updated_at)>=month)),total_seconds:sum(sessions)}}
export function saveDoctoralWorkSession(input={},options={}){const file=options.file||DEFAULT_FILE,store=read(file),sessionId=clean(input.session_id,160)||crypto.randomUUID(),duration=Math.max(0,Math.min(24*3600,Math.floor(Number(input.duration_seconds)||0)));if(!duration)throw new Error('durée effective absente');const record={session_id:sessionId,title:clean(input.title,400)||'Séance doctorale',activity:clean(input.activity,100)||'doctoral_work',source:clean(input.source,100)||'bureau_doctoral',result:clean(input.result,3000),duration_seconds:duration,started_at:clean(input.started_at,60)||null,updated_at:now()};const index=store.sessions.findIndex(item=>item.session_id===sessionId);if(index>=0)store.sessions[index]={...store.sessions[index],...record};else store.sessions.push(record);store.sessions=store.sessions.sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))).slice(0,5000);atomic(file,store);return record}
export function getDoctoralWorklog(options={}){const sessions=read(options.file||DEFAULT_FILE).sessions;return{generated_at:now(),totals:totals(sessions),history:sessions.slice(0,100),count:sessions.length,policy:{effective_time_only:true,user_controlled:true,no_background_time:true}}}
export const __test={day,totals};
