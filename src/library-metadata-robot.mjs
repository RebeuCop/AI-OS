import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const MODULE_DIR=path.dirname(fileURLToPath(import.meta.url));
const SCRIPT=path.resolve(MODULE_DIR,'..','scripts','sync_bibliographic_identity.py');
const DEFAULT_INTERVAL_MS=Math.max(30*60*1000,Number(process.env.AIOS_METADATA_ROBOT_INTERVAL_MS||6*60*60*1000));
let timer=null,child=null;
let state={status:'IDLE',started_at:null,finished_at:null,last_success_at:null,error:null,stats:null,next_run_at:null};

function pythonCommand(){const candidates=[process.env.AIOS_DOCX_PYTHON,process.env.AIOS_PYTHON,'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe',process.platform==='win32'?'python.exe':'python3'].filter(Boolean);return candidates.find(item=>item==='python3'||item==='python.exe'||fs.existsSync(item))||null}
function scheduleStamp(interval=DEFAULT_INTERVAL_MS){state.next_run_at=new Date(Date.now()+interval).toISOString()}
export function getLibraryMetadataRobotState(){return {...state,script_available:fs.existsSync(SCRIPT),running:Boolean(child),policy:{additive_only:true,human_metadata_preserved:true,sources:['Crossref','HAL','GROBID'],missing_values_are_never_invented:true}}}
export function runLibraryMetadataRobot({reason='manual'}={}){if(child)return {accepted:false,reason:'ALREADY_RUNNING',state:getLibraryMetadataRobotState()};const python=pythonCommand();if(!python||!fs.existsSync(SCRIPT)){state={...state,status:'UNAVAILABLE',error:'moteur Python ou script bibliographique indisponible',finished_at:new Date().toISOString()};return {accepted:false,reason:'UNAVAILABLE',state:getLibraryMetadataRobotState()}}state={...state,status:'RUNNING',reason,started_at:new Date().toISOString(),finished_at:null,error:null};let stdout='',stderr='';child=spawn(python,[SCRIPT,'--apply','--quiet'],{windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',chunk=>{if(stdout.length<2_000_000)stdout+=chunk});child.stderr.on('data',chunk=>{if(stderr.length<50_000)stderr+=chunk});child.once('error',error=>{child=null;state={...state,status:'ERROR',finished_at:new Date().toISOString(),error:String(error.message||error).slice(0,1000)};scheduleStamp()});child.once('close',code=>{child=null;let result=null;try{result=JSON.parse(stdout.trim())}catch{}const ok=code===0&&result?.stats;state={...state,status:ok?'COMPLETE':'ERROR',finished_at:new Date().toISOString(),last_success_at:ok?new Date().toISOString():state.last_success_at,stats:result?.stats||null,error:ok?null:(stderr.trim()||'sortie du robot illisible').slice(0,1000)};scheduleStamp()});return {accepted:true,state:getLibraryMetadataRobotState()}}
export function startLibraryMetadataRobot({intervalMs=DEFAULT_INTERVAL_MS}={}){if(timer)return timer;const interval=Math.max(30*60*1000,Number(intervalMs)||DEFAULT_INTERVAL_MS);setTimeout(()=>runLibraryMetadataRobot({reason:'startup'}),90_000).unref?.();timer=setInterval(()=>runLibraryMetadataRobot({reason:'scheduled'}),interval);timer.unref?.();scheduleStamp(90_000);return timer}
export const __test={pythonCommand,script:SCRIPT,interval:DEFAULT_INTERVAL_MS};
