import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {retrievePassages,ragContext} from './provenance-rag.mjs';

const ROOT='Z:\\AIOS\\04_ANALYSES\\MODEL_LAB';
export const BENCHMARK_MODELS=['qwen3.5:9b-q8_0','gemma3:12b-it-q8_0','mistral-nemo:latest','mistral-small3.2:24b-instruct-2506-q4_K_M','nemotron-3.5-lightning:30b-a3b-q4_K_M','gemma3:27b-it-q4_K_M','qwen3:30b-a3b-q4_K_M'];
function clean(value,limit=6000){return String(value??'').trim().slice(0,limit)}
function atomic(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=`${file}.${process.pid}.tmp`;fs.writeFileSync(tmp,`${JSON.stringify(value,null,2)}\n`,'utf8');fs.renameSync(tmp,file)}
function sentences(text){return clean(text,50000).toLowerCase().split(/[.!?\n]+/).map(x=>x.replace(/\s+/g,' ').trim()).filter(x=>x.length>35)}
export function scoreModelAnswer(answer,validMarkers=[]){
  const text=clean(answer,50000);const found=[...text.matchAll(/RAG-\d+/gi)].map(match=>match[0].toUpperCase());const invalid=[...new Set(found.filter(marker=>!validMarkers.includes(marker)))];
  const rows=sentences(text);const repetition=rows.length?1-new Set(rows).size/rows.length:1;
  const structure=['SOURCE','INFERENCE','LIMITE'].filter(label=>text.toUpperCase().includes(label)).length;
  const score=Math.max(0,Math.min(100,Math.round((text.length>=900?25:text.length/900*25)+(found.length?25:0)+(invalid.length?0:20)+(structure/3*20)+(repetition<.08?10:Math.max(0,10-repetition*50)))));
  return {score,characters:text.length,markers_used:[...new Set(found)],invalid_markers:invalid,repetition_ratio:Number(repetition.toFixed(3)),structure_labels:structure,warning:'Indicateur technique uniquement : ce score ne mesure ni la vérité ni la valeur scientifique.'};
}
export async function runModelBenchmark(input={},dependencies={}){
  if(typeof dependencies.chat!=='function')throw new Error('moteur de comparaison absent');
  const question=clean(input.question);if(!question)throw new Error('question obligatoire');
  const sourcePaths=Array.isArray(input.source_paths)?input.source_paths.map(x=>clean(x,1800)).filter(Boolean):[];
  if(!sourcePaths.length)throw new Error('document obligatoire');
  const requested=Array.isArray(input.models)?input.models:BENCHMARK_MODELS;const models=[...new Set(requested)].filter(model=>BENCHMARK_MODELS.includes(model));
  if(models.length<2)throw new Error('sélectionnez au moins deux modèles autorisés');
  const retrieve=dependencies.retrieve||retrievePassages;const retrieval=await retrieve(question,{endpoint:dependencies.endpoint,sourcePaths,limit:Math.max(4,Math.min(Number(input.limit)||12,20))});
  if(!retrieval.results.length)throw new Error('aucun passage RAG disponible pour ce document');
  const validMarkers=retrieval.results.map((_,index)=>`RAG-${index+1}`);const results=[];
  const system='Réponds en français à partir des seuls passages RAG fournis. Structure obligatoirement avec SOURCE, INFERENCE et LIMITES. Chaque affirmation documentaire porte un marqueur RAG-n existant. N’invente ni auteur, page, DOI, citation ou résultat. Un rapprochement proposé est INFERENCE.';
  for(const model of models){const started=Date.now();try{const answer=await dependencies.chat({model,system,user:`QUESTION : ${question}${ragContext(retrieval)}`});results.push({model,success:true,latency_ms:Date.now()-started,answer,audit:scoreModelAnswer(answer,validMarkers)});}catch(error){results.push({model,success:false,latency_ms:Date.now()-started,error:error.message,audit:{score:0,warning:'Échec technique.'}})}
  }
  const ranked=results.slice().sort((a,b)=>(b.audit.score-a.audit.score)||(a.latency_ms-b.latency_ms));const id=`BENCH-${new Date().toISOString().replace(/[-:.TZ]/g,'').slice(0,14)}-${crypto.randomUUID().slice(0,8)}`;
  const output={id,created_at:new Date().toISOString(),question,models,source_paths:sourcePaths,retrieval:{method:retrieval.method,count:retrieval.results.length},results,ranking:ranked.map((item,index)=>({rank:index+1,model:item.model,score:item.audit.score,latency_ms:item.latency_ms,success:item.success})),policy:{score_is_not_truth:true,model_consensus_is_not_evidence:true,no_automatic_routing_change:true,human_validation_required:true}};
  atomic(path.join(dependencies.root||ROOT,`${id}.json`),output);return output;
}
export function listModelBenchmarks({root=ROOT,limit=30}={}){if(!fs.existsSync(root))return{benchmarks:[]};return{benchmarks:fs.readdirSync(root).filter(x=>/^BENCH-.*\.json$/.test(x)).map(name=>{try{const v=JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));return{id:v.id,created_at:v.created_at,question:v.question,ranking:v.ranking}}catch{return null}}).filter(Boolean).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,limit)}}
