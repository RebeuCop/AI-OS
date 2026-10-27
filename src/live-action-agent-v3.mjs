import {createLiveActionAgent as createBaseAgent} from './live-action-agent-v2.mjs';

function clean(value,limit=5000){return String(value??'').replace(/\s+/g,' ').trim().slice(0,limit)}
function batchCount(value){const match=clean(value).match(/\b(\d{1,2})\s+podcasts?\b/iu);return Math.max(1,Math.min(12,Number(match?.[1]||8)))}
function batchCreateIntent(value){const input=clean(value);return /\b(?:prépare(?:s)?|prepare(?:s)?|crée(?:s)?|cree(?:s)?|lance(?:s)?|organise(?:s)?)\b.*\b(?:\d{1,2}\s+podcasts?|file nocturne)\b/iu.test(input)?{count:batchCount(input)}:null}
function batchApproveIntent(value){return /\b(?:valide|autorise|approuve|lance)\b.*\b(?:audios?|voix)\b.*\b(?:file|podcasts?)\b|\b(?:valide|autorise|approuve)\b.*\b(?:tous|toutes)\b.*\bpodcasts?\b/iu.test(clean(value))}
function score(item){let value=Number(item.usefulness_percent||0);if(item.priority==='high')value+=30;else if(item.priority==='medium')value+=15;if(item.section==='thesis_corpus')value+=12;value+=Math.min(12,(item.linked_concepts||[]).length*2);value+=Math.min(8,(item.linked_hypotheses||[]).length*2);return value}
function candidates(library,manager,count){
  const used=new Set((manager.list().episodes||[]).flatMap(item=>item.input?.selected_source_ids||[]));
  const seen=new Set();
  return (library.files||[]).filter(item=>item.canonical_source===true&&item.document_role==='source'&&!item.virtual_reference&&/^\.(pdf|docx|epub|md|txt)$/iu.test(item.extension||'')&&item.rag_index_status==='COMPLETE'&&Number(item.rag_chunk_count||0)>0&&!used.has(item.id)&&!/(\\|\/)(?:02_)?TRADUCTIONS?|_FR\.pdf$/iu.test(item.relative_path||item.name||''))
    .sort((a,b)=>score(b)-score(a)||String(b.modified_at).localeCompare(String(a.modified_at)))
    .filter(item=>{const key=clean(item.name,240).toLocaleLowerCase('fr-FR').replace(/[^a-z0-9à-ÿ]+/giu,' ').replace(/\b(?:pdf|docx|epub)\b/gu,'').trim();if(seen.has(key))return false;seen.add(key);return true})
    .slice(0,count);
}
function topicFor(item){const title=clean(item.name,300).replace(/\.(?:pdf|docx?|epub|md|txt)$/iu,'').replace(/[-_]+/gu,' ');return `Explique intégralement « ${title} » comme si Elyes ne l’avait pas encore lu. Première partie : contexte, question, concepts, méthode, données, raisonnement, résultats, citations et limites. Deuxième partie : apports possibles pour sa thèse, hypothèses, concepts, méthodologie, contradictions et passages à relire. Distingue strictement SOURCE et INFERENCE.`}

export function createLiveActionAgent({podcastManager,libraryProvider}){
  const base=createBaseAgent({podcastManager});
  return {execute(context){
    if(context.project!=='these')return null;
    if(batchApproveIntent(context.text)){
      const episodes=podcastManager.list().episodes||[],ready=episodes.filter(item=>item.status==='awaiting_review'&&!item.audio_approved&&item.input?.tts_provider==='local'),blocked=episodes.filter(item=>item.status==='review_blocked'&&!item.audio_approved);const launched=[];const errors=[];
      for(const item of ready){try{podcastManager.approveAudio(item.id,{human_confirmation:true,confirm_cost:false});launched.push(item)}catch(error){errors.push({title:item.title,error:error.message})}}
      return {handled:true,action:'podcast_batch_audio_approval',read_only:false,answer:`Validation groupée terminée : ${launched.length} synthèse(s) audio locale(s) placée(s) dans la file, ${blocked.length} podcast(s) conservé(s) pour examen scientifique${errors.length?`, ${errors.length} erreur(s)`:''}. Les traitements restent séquentiels pour protéger le PC.`,actions:[{kind:'navigation',label:'Suivre la file audio',url:'/podcasts'}],data:{launched:launched.map(item=>item.id),blocked:blocked.map(item=>item.id),errors}};
    }
    const batch=batchCreateIntent(context.text);
    if(batch){
      const selected=candidates(libraryProvider(),podcastManager,batch.count);if(!selected.length)return {handled:true,action:'podcast_batch_create',read_only:true,answer:'Aucun nouveau document canonique, indexé et prioritaire n’est disponible pour cette file.',actions:[{kind:'navigation',label:'Ouvrir la bibliothèque',url:'/bibliotheque'}]};
      const created=[];for(const item of selected){const episode=podcastManager.create({topic:topicFor(item),source_mode:'selected',selected_source_ids:[item.id],format:'article',duration:'45',level:'doctoral',generation_profile:'doctoral',speakers:2,tts_provider:'local',voices:[],confirm_cost:false,options:{citations:true,chapters:true,review_questions:true,final_summary:true,bibliography:true,speak_source_ids:false,pedagogical_reservations:true,auto_generate_audio_after_audit:true}});podcastManager.start(episode.id);created.push({id:episode.id,title:episode.title,source:item.name})}
      return {handled:true,action:'podcast_batch_create',read_only:false,answer:`File pédagogique automatique lancée : ${created.length} podcast(s) doctoraux de 45 minutes cibles, chacun fondé sur un document distinct et indexé. Les scripts, audits et audios locaux seront traités séquentiellement. Les réserves interprétatives seront annoncées oralement ; toute erreur factuelle, contradiction ou source manquante restera bloquée.`,actions:[{kind:'navigation',label:'Suivre la file nocturne',url:'/podcasts'}],data:{created}};
    }
    return base.execute(context);
  }};
}

export const __test={batchCount,batchCreateIntent,batchApproveIntent,score,candidates,topicFor};
