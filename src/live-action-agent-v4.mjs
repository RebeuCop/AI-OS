import {createLiveActionAgent as createBaseAgent} from './live-action-agent-v3.mjs';

const clean=(value,limit=5000)=>String(value??'').replace(/\s+/gu,' ').trim().slice(0,limit);
const EXPLICIT=/\b(?:crée|cree|génère|genere|lance|prépare|prepare|fabrique|produis|rédige|redige)\b/iu;
function requestedDuration(value,fallback='AUTO'){const hit=clean(value).match(/\b(5|10|15|20|30|45|60|90|120)\s*(?:min|minutes?)\b/iu);return hit?hit[1]:fallback}
function requestedWords(value,fallback=3500){const hit=clean(value).match(/\b(\d{3,5})\s*mots?\b/iu);return Math.max(500,Math.min(18000,Number(hit?.[1]||fallback)))}
function subjectAfter(value,kind){const input=clean(value);const pattern=new RegExp(`^.*?\\b${kind}\\b\\s*(?:sur|à propos de|pour|qui explique|afin d'expliquer)?\\s*`,'iu');return clean(input.replace(pattern,''),4000)||input}
function videoIntent(value){const input=clean(value);if(!EXPLICIT.test(input)||!/\b(?:vid[eé]o|capsule)\b/iu.test(input))return null;return {prompt:subjectAfter(input,'(?:vid[eé]o|capsule)'),duration:requestedDuration(input,'10'),orientation:/\bvertical(?:e)?\b/iu.test(input)?'vertical':'horizontal',style:/\bpixel\b/iu.test(input)?'pixel':/\btableau|craie|whiteboard\b/iu.test(input)?'whiteboard':/\bwan|cin[eé]matique\b/iu.test(input)?'wan':'motion'} }
function slideIntent(value){const input=clean(value);if(!EXPLICIT.test(input)||!/\b(?:diaporama|slides?|pr[eé]sentation)\b/iu.test(input))return null;return {prompt:subjectAfter(input,'(?:diaporama|slides?|pr[eé]sentation)')}}
function writingIntent(value){const input=clean(value);if(!EXPLICIT.test(input)||!/(?:\br[eé]dig|\bchapitre\b|\bsection\b|\bintroduction\b|\bconclusion\b|\bmanuscrit\b)/iu.test(input))return null;return {objective:input,target_words:requestedWords(input),section_type:/\bintroduction\b/iu.test(input)?'introduction':/\bconclusion\b/iu.test(input)?'conclusion':/\bméthodologie\b/iu.test(input)?'methodologie':/\bchapitre\b/iu.test(input)?'chapitre_theorique':'section'} }
function documentIntent(value){
  const input=clean(value);
  const request=/\b(?:il\s+me\s+faut|je\s+veux|j['’]aimerais|fais|faire|prépare|prepare|crée|cree|génère|genere|produis|fournis|rédige|redige)\b/iu.test(input);
  const output=/\b(?:pdf|word|docx|document\s+(?:téléchargeable|telechargeable))\b/iu.test(input);
  const analytical=/\b(?:analyse|résumé|resume|chapitre|citation|explication|ouvrage|article|rapport)\b/iu.test(input);
  return request&&output&&analytical?{request:input,formats:['docx','pdf']}:null;
}
function libraryHygieneIntent(value){const input=clean(value);return /\b(?:nettoie|nettoyer|supprime|retire|corrige)\b/iu.test(input)&&/\b(?:oceanofpdf|artefacts?|m[eé]tadonn[eé]es?|titres?)\b/iu.test(input)&&/\b(?:biblioth[eè]que|documents?|ouvrages?)\b/iu.test(input)}

export function createLiveActionAgent({podcastManager,libraryProvider,pixelCapsuleManager,diaporamaManager,queueWriting,documentFactory,libraryMaintenance}){
  const base=createBaseAgent({podcastManager,libraryProvider});
  return {async execute(context){
    const inherited=await base.execute(context);if(inherited?.handled)return inherited;
    if(libraryHygieneIntent(context.text)){
      const result=libraryMaintenance?libraryMaintenance():{affected:0};
      return {handled:true,action:'library_metadata_hygiene',read_only:false,answer:`Nettoyage logique appliqué à la bibliothèque : ${Number(result.affected||0)} titre(s) technique(s) sont désormais présentés sans les artefacts de fournisseur. Les fichiers sources et leurs chemins restent inchangés pour ne casser ni les rapports, ni les citations, ni les index.`,actions:[{kind:'navigation',label:'Vérifier la bibliothèque',url:'/bibliotheque'}],data:result};
    }
    const document=documentIntent(context.text);
    if(document){
      if(context.project!=='these')return {handled:true,action:'document_factory_open',read_only:true,answer:'La demande de document est prête. Passez dans l’espace Doctorat pour utiliser la bibliothèque scientifique, ou ouvrez le Studio d’écriture pour un document non doctoral.',actions:[{kind:'navigation',label:'Ouvrir le Studio d’écriture',url:'/ecriture?prompt='+encodeURIComponent(document.request)}]};
      if(!documentFactory)return {handled:true,action:'document_factory_unavailable',read_only:true,answer:'La fabrique documentaire est temporairement indisponible. Votre demande reste dans la conversation et peut être relancée sans la reformuler.'};
      const job=documentFactory.create(document);
      return {handled:true,action:'conversation_document_create',read_only:false,answer:`J’ai retrouvé « ${job.source_name} » dans votre bibliothèque et lancé une véritable production documentaire. AIOS va lire l’ouvrage chapitre par chapitre, conserver les citations avec leurs pages, expliquer les concepts, puis distinguer les liens possibles avec votre thèse. Le Word et le PDF apparaîtront ici dès qu’ils auront été contrôlés. Vous pouvez continuer à discuter pendant le traitement.`,actions:[{kind:'navigation',label:'Voir la source',url:`/bibliotheque?document=${encodeURIComponent(job.source?.id||'')}`}],data:{id:job.id,status:job.status,kind:'conversation_document',status_url:`/voice-api/conversation-documents?id=${encodeURIComponent(job.id)}`}};
    }
    const video=videoIntent(context.text);
    if(video){const meta=await pixelCapsuleManager.render('',{...video,subtitles:true,instruction:'Production demandée depuis Conversation AIOS. Contenu en français, fidèle au sujet et visuellement explicatif.'});return {handled:true,action:'video_create',read_only:false,answer:`La vidéo « ${meta.title} » est placée dans le moteur de rendu. Elle sera produite en ${video.orientation}, style ${video.style}, avec sous-titres français. Le traitement reste protégé par le gestionnaire de ressources AIOS.`,actions:[{kind:'navigation',label:'Suivre la vidéo',url:'/studio'}],data:{id:meta.id,status:meta.status}}}
    const slides=slideIntent(context.text);
    if(slides){const meta=diaporamaManager.render('',{prompt:slides.prompt,instruction:'Diaporama pédagogique en français, progressif, lisible et fondé sur la demande formulée dans Conversation AIOS.',palette:'academic',autoAdvanceSeconds:0});return {handled:true,action:'diaporama_create',read_only:false,answer:`Le diaporama « ${meta.title} » est prêt. Vous pouvez l’ouvrir, le relire et revenir ici pour demander une modification.`,actions:[{kind:'navigation',label:'Ouvrir le diaporama',url:`/voice-api/diaporamas/${encodeURIComponent(meta.id)}/file`}],data:{id:meta.id,status:meta.status}}}
    const writing=writingIntent(context.text);
    if(writing){if(context.project!=='these')return {handled:true,action:'writing_studio_open',read_only:true,answer:'La demande est préparée sans la mélanger à la mémoire doctorale. Ouvrez le Studio d’écriture pour choisir le format et relire le texte avant production.',actions:[{kind:'navigation',label:'Ouvrir le Studio d’écriture',url:'/ecriture?prompt='+encodeURIComponent(writing.objective)}]};const job=queueWriting(writing);return {handled:true,action:'doctoral_writing_create',read_only:false,answer:`La rédaction expérimentale est mise en file dans le laboratoire doctoral (${writing.target_words.toLocaleString('fr-FR')} mots cibles). Elle utilisera la bibliothèque et restera isolée du manuscrit réel jusqu’à votre validation.`,actions:[{kind:'navigation',label:'Suivre la rédaction',url:'/labo-doctoral'}],data:{id:job.id,status:job.status}}}
    return null;
  }};
}

export const __test={requestedDuration,requestedWords,videoIntent,slideIntent,writingIntent,documentIntent,libraryHygieneIntent};
