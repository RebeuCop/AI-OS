import {createLiveActionAgent as createReadAgent, requestedMinutes} from './live-action-agent.mjs';

function text(value,limit=5000){return String(value??'').replace(/\s+/g,' ').trim().slice(0,limit)}
function createIntent(value){
  const input=text(value);
  if(!/\b(?:crée|cree|génère|genere|lance|prépare|prepare)\b.*\bpodcast\b/iu.test(input))return null;
  const topic=input.replace(/^.*?\bpodcast\b\s*(?:sur|à propos de|pour expliquer|qui explique)?\s*/iu,'').trim();
  if(topic.length<8)return null;
  return {topic,duration:requestedMinutes(input,'AUTO')};
}
function approveIntent(value){return /\b(?:valide|autorise|approuve|lance)\b.*\b(?:audio|voix)\b.*\bpodcast\b|\b(?:valide|autorise|approuve)\b.*\bpodcast\b/iu.test(text(value))}
function latestReviewable(manager){return (manager.list().episodes||[]).find(item=>['awaiting_review','review_blocked'].includes(item.status)&&!item.audio_approved)}

export function createLiveActionAgent({podcastManager}){
  const readAgent=createReadAgent({podcastManager});
  return {execute({text:request,project,messages}){
    if(project!=='these')return null;
    if(approveIntent(request)){
      const episode=latestReviewable(podcastManager);
      if(!episode)return {handled:true,action:'podcast_audio_approval',read_only:true,answer:'Aucun podcast n’attend actuellement une validation audio. Les générations en cours doivent terminer leur script et leur audit avant cette étape.',actions:[{kind:'navigation',label:'Voir Thesis Podcast',url:'/podcasts'}]};
      if(episode.status==='review_blocked')return {handled:true,action:'podcast_audio_approval',read_only:true,answer:`Le podcast « ${episode.title} » comporte encore des réserves scientifiques. Ouvrez son audit : AIOS Live ne les contournera pas automatiquement.`,actions:[{kind:'navigation',label:'Examiner et décider',url:'/podcasts'}]};
      const approved=podcastManager.approveAudio(episode.id,{human_confirmation:true,confirm_cost:false});
      return {handled:true,action:'podcast_audio_approval',read_only:false,answer:`Votre confirmation a été enregistrée. La synthèse audio locale de « ${approved.title} » est lancée. Vous pouvez suivre sa progression dans Thesis Podcast.`,actions:[{kind:'navigation',label:'Suivre la génération',url:'/podcasts'}]};
    }
    const creation=createIntent(request);
    if(creation){
      const episode=podcastManager.create({topic:creation.topic,source_mode:'library',selected_source_ids:[],format:'comprendre',duration:creation.duration,level:'doctoral',generation_profile:'auto',speakers:2,tts_provider:'local',voices:[],confirm_cost:false,options:{citations:true,chapters:true,review_questions:true,final_summary:true,bibliography:true,speak_source_ids:false,pedagogical_reservations:true}});
      podcastManager.start(episode.id);
      return {handled:true,action:'podcast_create',read_only:false,answer:`La tâche lourde est lancée avec le moteur local : « ${episode.title} ». AIOS va rechercher les sources de la bibliothèque, préparer le plan, écrire le script et effectuer l’audit scientifique. L’audio attendra ensuite votre validation explicite.`,actions:[{kind:'navigation',label:'Suivre le podcast',url:'/podcasts'}],data:{episode_id:episode.id,status:episode.status}};
    }
    return readAgent.execute({text:request,project,messages});
  }};
}

export const __test={createIntent,approveIntent,latestReviewable};
