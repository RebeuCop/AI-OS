const ACTION_WORDS = /\b(liste|propose|prépare|prepare|organise|sélectionne|selectionne|quels?|quoi|écouter|ecouter|playlist|trajet|route|voyage)\b/i;
const PODCAST_WORD = /\bpodcasts?\b/i;

function clean(value, limit = 300) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function roundMinutes(seconds) {
  return Math.max(1, Math.round(Number(seconds || 0) / 60));
}

export function requestedMinutes(text, fallback = null) {
  const value = clean(text, 2000).toLowerCase().replace(',', '.');
  const hours = value.match(/\b(\d+(?:\.\d+)?)\s*(?:h|heure|heures)\b/);
  const minutes = value.match(/\b(\d{1,3})\s*(?:min|minute|minutes)\b/);
  if (hours) return Math.max(10, Math.min(720, Math.round(Number(hours[1]) * 60 + Number(minutes?.[1] || 0))));
  if (minutes) return Math.max(10, Math.min(720, Number(minutes[1])));
  return fallback;
}

export function podcastActionIntent(text) {
  const value = clean(text, 5000);
  if (!PODCAST_WORD.test(value) || !ACTION_WORDS.test(value)) return null;
  const duration = requestedMinutes(value, /\b(route|trajet|voyage|voiture)\b/i.test(value) ? 240 : null);
  return {type: duration ? 'podcast_trip_plan' : 'podcast_catalog', duration_minutes: duration};
}

function durationMinutes(episode) {
  const measured = Number(episode.actual_duration_seconds || 0);
  if (measured > 0) return roundMinutes(measured);
  return Math.max(1, Number(episode.input?.duration_minutes || episode.estimate?.duration_minutes || 0));
}

function relevanceScore(episode) {
  let score = 0;
  if (episode.status === 'completed') score += 100;
  if (episode.files?.audio || Number(episode.audio_bytes || 0) > 0) score += 30;
  if (episode.input?.level === 'doctoral') score += 12;
  if (episode.evidence_status === 'VERIFIED') score += 12;
  else if (episode.evidence_status === 'PARTIAL') score += 7;
  score += Math.min(12, Number(episode.source_count || 0) * 2);
  const age = Date.parse(episode.updated_at || episode.created_at || 0);
  if (Number.isFinite(age)) score += Math.max(0, 8 - Math.floor((Date.now() - age) / 86400000 / 7));
  return score;
}

function playableEpisodes(podcastManager) {
  return (podcastManager.list().episodes || [])
    .filter(item => item.status === 'completed' && (Number(item.audio_bytes || 0) > 0 || Number(item.actual_duration_seconds || 0) > 0))
    .map(item => ({...item, duration_minutes: durationMinutes(item), relevance_score: relevanceScore(item)}))
    .sort((a, b) => b.relevance_score - a.relevance_score || String(b.updated_at).localeCompare(String(a.updated_at)));
}

export function selectForDuration(episodes, targetMinutes) {
  const target = Math.max(10, Number(targetMinutes || 240));
  const selected = [];
  let total = 0;
  while (total < target) {
    const remaining = target - total;
    const alternatives = episodes.filter(item => !selected.some(chosen => chosen.id === item.id));
    const best = alternatives.sort((a, b) => {
      const aFit = Math.abs(remaining - a.duration_minutes);
      const bFit = Math.abs(remaining - b.duration_minutes);
      if (remaining <= 45 && aFit !== bFit) return aFit - bFit;
      return b.relevance_score - a.relevance_score;
    })[0];
    if (!best) break;
    selected.push(best); total += best.duration_minutes;
  }
  return {selected, total_minutes: total, target_minutes: target, difference_minutes: total - target};
}

function episodeActions(episodes) {
  return episodes.map((item, index) => ({kind:'audio', label:`Écouter ${index + 1}`, url:`/voice-api/podcasts/file?id=${encodeURIComponent(item.id)}&kind=audio`}));
}

function catalogAnswer(episodes) {
  if (!episodes.length) return {answer:'Aucun podcast audio terminé n’est actuellement disponible. Ouvrez Thesis Podcast pour lancer une première génération.',actions:[{kind:'navigation',label:'Ouvrir Thesis Podcast',url:'/podcasts'}]};
  const visible = episodes.slice(0, 12);
  const lines = visible.map((item, index) => `${index + 1}. ${clean(item.title, 180)} — ${item.duration_minutes} min — statut ${item.evidence_status || 'UNVERIFIED'}`);
  return {answer:`J’ai trouvé ${episodes.length} podcast(s) prêt(s) à écouter.\n\n${lines.join('\n')}\n\nDurée de cette sélection : ${visible.reduce((sum,item)=>sum+item.duration_minutes,0)} minutes.`,actions:[...episodeActions(visible),{kind:'navigation',label:'Ouvrir la bibliothèque audio',url:'/podcasts'}]};
}

function tripAnswer(episodes, targetMinutes) {
  if (!episodes.length) return {answer:`Je ne trouve aucun podcast audio terminé. Pour préparer ${targetMinutes} minutes d’écoute, il faut d’abord générer des épisodes dans Thesis Podcast.`,actions:[{kind:'navigation',label:'Créer les podcasts manquants',url:'/podcasts'}]};
  const plan = selectForDuration(episodes, targetMinutes);
  const lines = plan.selected.map((item,index)=>`${index + 1}. ${clean(item.title,180)} — ${item.duration_minutes} min`);
  const delta = plan.difference_minutes >= 0 ? `${plan.difference_minutes} minute(s) au-delà de l’objectif` : `${Math.abs(plan.difference_minutes)} minute(s) encore à compléter`;
  return {answer:`J’ai préparé une sélection pour environ ${targetMinutes} minutes de trajet.\n\n${lines.join('\n')}\n\nTotal : ${plan.total_minutes} minutes — ${delta}. Les boutons ci-dessous ouvrent directement les fichiers audio.`,actions:[...episodeActions(plan.selected),{kind:'navigation',label:'Ouvrir Thesis Podcast',url:'/podcasts'}],data:plan};
}

export function createLiveActionAgent({podcastManager}) {
  if (!podcastManager?.list) throw new Error('gestionnaire Podcast Lab absent');
  return {execute({text, project}) {
    if (project !== 'these') return null;
    const intent = podcastActionIntent(text);
    if (!intent) return null;
    const episodes = playableEpisodes(podcastManager);
    const result = intent.type === 'podcast_trip_plan' ? tripAnswer(episodes, intent.duration_minutes) : catalogAnswer(episodes);
    return {handled:true, action:intent.type, read_only:true, ...result};
  }};
}

export const __test = {durationMinutes, relevanceScore, playableEpisodes};
