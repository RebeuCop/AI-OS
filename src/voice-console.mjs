import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAgentContext } from './agent-router.mjs';
import { AGENT_CATALOG } from './agent-catalog.mjs';
import { orchestrateThesisTask } from './director-orchestrator.mjs';
import { describeKnowledgeLibraryItem, extendKnowledgeLibrary, getKnowledgeLibraryItem } from './knowledge-library.mjs';
import {attachLibraryReferenceUpload, libraryIdForPath, listArchives, listLibrary, resolveLibraryFile, storeLibraryUpload, upsertLibraryReferences} from './portal-data.mjs';
import {classifyLibraryDocument} from './library-classification.mjs';
import {getDocumentReport, getLibraryRagStatus, queuePendingRagIndexes, queuePendingReports, requestDocumentReport, setHumanDocumentVerification, startDocumentReportWatcher} from './document-reports.mjs';
import {addArticles, applyArticleAcquisitions, articleKeyFor, createTask, getPilotageState, updateArticle, updateTask} from './doctoral-pilotage.mjs';
import {acquireWatchDocuments} from './watch-acquisition.mjs';
import {rewriteText} from './writing-studio.mjs';
import {getManuscriptState, getManuscriptChapter, saveManuscriptChapter, renderManuscript, resolveManuscriptOutput} from './manuscript-studio.mjs';
import {getLearningState, upsertLearningConcept, recordLearningReview} from './doctoral-learning.mjs';
import {createThesisRelation, extendThesisLinks, getThesisLinkDetail, getThesisLinkState, updateThesisRelation, upsertThesisEntity} from './thesis-links.mjs';
import {getEvidenceWorkshopState, listEvidenceCandidates, prepareEvidenceForManuscript, saveEvidenceDecision} from './evidence-workshop.mjs';
import {acceptCoverageSuggestion, createManuscriptProposal, dismissCoverageSuggestion, getCoverageSuggestions, getManuscriptBasketState, getManuscriptCoverageState, insertManuscriptProposal, undoManuscriptInsertion} from './manuscript-basket.mjs';
import {approveWeeklyPlan, completeWeeklySession, generateWeeklyPlan, getWeeklyPlanState} from './doctoral-weekly-plan.mjs';
import {finishGuidedSession, getGuidedSessionState, saveGuidedSession, startGuidedSession} from './doctoral-guided-session.mjs';
import {approveWeeklyReview, generateWeeklyReview, getWeeklyReviewState, saveWeeklyReview} from './doctoral-weekly-review.mjs';
import {getDoctoralReminderState, updateDoctoralReminderSettings} from './doctoral-telegram-reminders.mjs';
import {getDoctoralCalendarState, markDoctoralCalendarEvent, prepareDoctoralCalendar, resolveDoctoralCalendarExport} from './doctoral-calendar.mjs';
import {buildControlCenterState} from './system-control-center.mjs';
import {buildQualityCenterState} from './quality-center.mjs';
import {createTtsRegistry} from './tts-providers.mjs';
import {createPodcastManager, PODCAST_DURATIONS, PODCAST_FORMATS, PODCAST_GENERATION_PROFILES, PODCAST_LEVELS} from './thesis-podcast.mjs';
import {resolvePodcastSources} from './podcast-sources.mjs';
import {createConversationMemory} from './conversation-memory.mjs';
import {createLongTermMemory} from './long-term-memory.mjs';
import {archiveClaim, createClaim, getClaimDetail, getClaimRegistryState, restoreClaim, updateClaim} from './claim-registry.mjs';
import {generateClaimCandidates} from './claim-candidates.mjs';
import {buildScientificReviewQueue} from './scientific-review-queue.mjs';
import {createMobileSyncManager} from './mobile-sync.mjs';
import {buildDoctoralCoherence} from './doctoral-coherence.mjs';
import {createDoctoralDecision,listDoctoralDecisions,updateDoctoralDecision} from './doctoral-decision-registry.mjs';
import {createZoteroHttpHandler} from './zotero-http-routes.mjs';
import {generateDoctoralWritingProposal,getDoctoralAnalysis,listDoctoralAnalyses,runDoctoralAnalysis} from './doctoral-analysis-workshop.mjs';
import {getDoctoralSandboxRun,listDoctoralSandboxRuns,queueDoctoralSandboxRun,resolveDoctoralSandboxDocument,startDoctoralSandboxAutomation,stopDoctoralSandboxRun,updateDoctoralSandboxSettings} from './doctoral-sandbox-agent.mjs';
import {getEditorialOutline,getEditorialReviewState,decideEditorialParagraph,insertEditorialParagraph,undoEditorialInsertion} from './editorial-review.mjs';
import {addLongProjectContribution,createLongProject,getLongProject,getLongProjectOutline,listLongProjects,replanLongProject,resumeLongProject,resolveLongProjectDocument,startLongProjectAutomation} from './doctoral-long-project.mjs';
import {getCoherenceReport,listCoherenceReports,resolveCoherenceReport,runCoherenceAudit} from './doctoral-manuscript-coherence.mjs';
import {listModelBenchmarks,runModelBenchmark} from './model-lab.mjs';
import {createRobustnessLab} from './detector-robustness-lab.mjs';
import {createSynthidBenchmarkLab} from './synthid-benchmark-lab.mjs';
import {createPassageTranslator} from './passage-translation.mjs';
import {createGatewayRestart} from './gateway-restart.mjs';
import {createThesisHypotheses} from './thesis-hypotheses.mjs';
import {getDoctoralModelCouncil,listDoctoralModelCouncils,queueDoctoralModelCouncil,resolveDoctoralModelCouncilDocument} from './doctoral-model-council.mjs';
import {createThesisOutlineStudio} from './thesis-outline-studio.mjs';
import {readSystemVersion} from './system-version.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'voice-console');
const CONNECTOR_POLICY = path.join(ROOT, 'config', 'connectors.policy.json');
const COGNITIVE_GRAPH_PAGE = path.join(ROOT, 'design', 'claude-proposals', 'propositions-accueil', 'reseau-3d-webgl-v2-avec-repli.html');
const EXTERNAL_ACCESS_PAGE = 'Z:\\AIOS\\06_ASSISTANTS\\00_CORE\\AIOS_ACCES_EXTERNE.html';
const PORT = Number(process.env.AIOS_VOICE_CONSOLE_PORT || 8787);
const OLLAMA = 'http://127.0.0.1:11434/api/chat';
const CONVERSATION_MODEL = process.env.AIOS_CONVERSATION_MODEL || 'gemma3:12b-it-q4_K_M';
const WRITING_MODEL = process.env.AIOS_WRITING_MODEL || 'gemma3:12b-it-q8_0';
const ENGLISH_CONVERSATION_MODEL = process.env.AIOS_ENGLISH_CONVERSATION_MODEL || 'mistral-nemo:latest';
const TTS_ENDPOINT = process.env.AIOS_TTS_ENDPOINT || 'http://127.0.0.1:5050/v1/audio/speech';
const THESIS_KNOWLEDGE_MAP = 'Z:\\AIOS\\01_RECHERCHE\\THESE\\THESE_KNOWLEDGE_MAP.md';
const CONVERSATION_ARCHIVE = 'Z:\\AIOS\\07_MEMOIRE\\CONVERSATIONS\\VOICE_CONSOLE';
const NATIVE_SESSION_STATE = path.join(CONVERSATION_ARCHIVE, 'native-active-sessions.json');
const MAX_BODY = 9 * 1024 * 1024;
const ttsRegistry = createTtsRegistry();
const nativeConversationMemory = createConversationMemory({
  root: CONVERSATION_ARCHIVE,
  channel: 'native',
  instance: 'aios-app',
  maxTurns: 20
});
const longTermMemory = createLongTermMemory({
  root: process.env.AIOS_LONG_TERM_MEMORY || 'Z:\\AIOS\\07_MEMOIRE\\LONG_TERM'
});

function safeConversationProject(value) {
  return ['these','enseignement','personnel','anglais'].includes(value) ? value : 'personnel';
}

function readNativeSessionState() {
  try {
    const value = JSON.parse(fs.readFileSync(NATIVE_SESSION_STATE, 'utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

function writeNativeSessionState(state) {
  fs.mkdirSync(path.dirname(NATIVE_SESSION_STATE), {recursive:true});
  const temporary = NATIVE_SESSION_STATE + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.renameSync(temporary, NATIVE_SESSION_STATE);
}

function nativeSessionFor(project, requested = '', reset = false) {
  const safeProject = safeConversationProject(project);
  const state = readNativeSessionState();
  const supplied = String(requested || '').trim();
  const valid = /^[a-z0-9][a-z0-9_-]{5,80}$/i.test(supplied) ? supplied : '';
  if (reset || valid || !state[safeProject]) {
    state[safeProject] = reset
      ? 'session-' + new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14) + '-' + crypto.randomUUID().slice(0, 8)
      : valid || nativeConversationMemory.latestSession({project:safeProject, userId:'owner'}) || 'session-' + crypto.randomUUID();
    writeNativeSessionState(state);
  }
  return state[safeProject];
}

async function podcastChat({system, user, maxTokens = 1800, purpose = 'generation', profile = 'equilibre'}) {
  const audit = purpose === 'audit'; const learning = purpose === 'learning'; const structured = audit || learning;
  const profileConfig = PODCAST_GENERATION_PROFILES[profile] || PODCAST_GENERATION_PROFILES.equilibre;
  const generationModel = process.env.AIOS_PODCAST_MODEL || profileConfig.generation_model;
  const structuredModel = process.env.AIOS_PODCAST_STRUCTURED_MODEL || profileConfig.structured_model;
  const contextLength = structured ? Math.min(4096, profileConfig.context_length) : profileConfig.context_length;
  const response = await fetch(OLLAMA, {
    method:'POST', signal:AbortSignal.timeout(Number(structured ? (process.env.AIOS_PODCAST_STRUCTURED_TIMEOUT_MS || 90000) : (process.env.AIOS_PODCAST_LLM_TIMEOUT_MS || 300000))),
    headers:{'content-type':'application/json'},
    body:JSON.stringify({
      model:structured ? structuredModel : generationModel, stream:false, think:false, keep_alive:'5m',
      options:{num_ctx:contextLength,num_predict:Math.max(400, Math.min(Number(maxTokens || 1800), profile==='rapide'?2600:4096))},
      messages:[{role:'system',content:system},{role:'user',content:user}]
    })
  });
  if (!response.ok) throw new Error(`moteur Podcast HTTP ${response.status}`);
  const body = await response.json();
  return String(body?.message?.content || '').trim();
}

async function claimCandidateChat({system,user,maxTokens=2200}) {
  const response=await fetch(OLLAMA,{
    method:'POST',
    signal:AbortSignal.timeout(Number(process.env.AIOS_CLAIM_CANDIDATE_TIMEOUT_MS||180000)),
    headers:{'content-type':'application/json'},
    body:JSON.stringify({
      model:process.env.AIOS_CLAIM_CANDIDATE_MODEL||'qwen3.5:9b-q8_0',
      stream:false,think:false,format:'json',keep_alive:'5m',
      options:{num_ctx:8192,num_predict:Math.max(600,Math.min(Number(maxTokens||2200),3000))},
      messages:[{role:'system',content:system},{role:'user',content:user}]
    })
  });
  if(!response.ok)throw new Error(`moteur local HTTP ${response.status}`);
  const body=await response.json();
  const content=String(body?.message?.content||'').trim();
  if(!content)throw new Error('réponse vide du moteur local');
  return content;
}

async function modelLabChat({model,system,user}) {
  const started=Date.now();
  const response=await fetch(OLLAMA,{method:'POST',signal:AbortSignal.timeout(Number(process.env.AIOS_MODEL_LAB_TIMEOUT_MS||300000)),headers:{'content-type':'application/json'},body:JSON.stringify({model,stream:false,think:false,keep_alive:'0',options:{num_ctx:8192,num_predict:1400,temperature:.2},messages:[{role:'system',content:system},{role:'user',content:user}]})});
  if(!response.ok)throw new Error(`Ollama HTTP ${response.status}`);const body=await response.json();const content=String(body?.message?.content||'').trim();if(!content)throw new Error('réponse vide');return content;
}
async function doctoralAnalysisChat({system,user,maxTokens=3200,purpose='synthesis',signal}) {
  const model=purpose==='synthesis'
    ? (process.env.AIOS_DOCTORAL_SYNTHESIS_MODEL||'gemma3:12b-it-q4_K_M')
    : purpose==='critique'
      ? (process.env.AIOS_DOCTORAL_CRITIQUE_MODEL||'gemma3:12b-it-q4_K_M')
      : purpose==='writing'
        ? (process.env.AIOS_DOCTORAL_WRITING_MODEL||'gemma3:12b-it-q4_K_M')
        : (process.env.AIOS_DOCTORAL_ANALYSIS_MODEL||'gemma3:12b-it-q4_K_M');
  let lastError=null;
  for(let attempt=0;attempt<3;attempt++){
    const retry=attempt>0,activeModel=attempt===2?(process.env.AIOS_DOCTORAL_FALLBACK_MODEL||'qwen3.5:9b-q4_K_M'):model,tokenBudget=retry?Math.max(700,Math.min(Number(maxTokens||2400),1800)):Math.max(700,Math.min(Number(maxTokens||2400),3000));
    const retryInstruction=retry?'\n\nIMPORTANT : la tentative précédente a produit une répétition. Réponds une seule fois, sans recopier une phrase, ferme correctement le JSON et limite chaque paragraphe à une idée. '+(attempt===2?'Tu es le modèle de secours chargé de poursuivre fidèlement sans changer le sujet ni inventer de source.':''):'';
    const response=await fetch(OLLAMA,{
      method:'POST',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(Number(process.env.AIOS_DOCTORAL_ANALYSIS_TIMEOUT_MS||300000))]):AbortSignal.timeout(Number(process.env.AIOS_DOCTORAL_ANALYSIS_TIMEOUT_MS||300000)),
      headers:{'content-type':'application/json'},
      body:JSON.stringify({model:activeModel,stream:false,think:false,format:'json',keep_alive:'2m',options:{num_ctx:purpose==='writing'?6144:8192,num_predict:tokenBudget,num_gpu:-1,temperature:retry?.12:.25,repeat_penalty:retry?1.25:1.1,repeat_last_n:512},messages:[{role:'system',content:system+retryInstruction},{role:'user',content:user}]})
    });
    if(response.ok){const body=await response.json();const content=String(body?.message?.content||'').trim();if(content)return content;lastError=new Error('réponse doctorale vide');continue}
    const detail=String(await response.text()).trim().slice(0,1200);lastError=new Error(`moteur doctoral HTTP ${response.status}${detail?`: ${detail}`:''}`);
    if(!(response.status>=500&&/repeat|prediction aborted|runner/i.test(detail)))throw lastError;
  }
  throw lastError||new Error('moteur doctoral indisponible');
}
const thesisOutlineStudio = createThesisOutlineStudio({storagePath:'Z:\\AIOS\\05_PRODUCTIONS\\Manuscrit\\plan-interactif.json'});
const robustnessLab = createRobustnessLab();
const synthidBenchmarkLab = createSynthidBenchmarkLab();
const passageTranslator = createPassageTranslator();
const gatewayRestart = createGatewayRestart();
const thesisHypotheses = createThesisHypotheses();
const podcastManager = createPodcastManager({
  chat:podcastChat,
  sourceResolver:input => resolvePodcastSources(input, {endpoint:OLLAMA}),
  ttsRegistry,
  libraryProvider:listLibrary
});
const mobileSyncManager = createMobileSyncManager({
  libraryProvider:listLibrary,
  podcastProvider:()=>podcastManager.list()
});

function conversationModelFor(project, image = false) {
  if (image) return 'gemma3:12b-it-q4_K_M';
  if (project === 'anglais') return ENGLISH_CONVERSATION_MODEL;
  return CONVERSATION_MODEL;
}

const baseRules = `Tu es le Directeur AIOS, un interlocuteur local, chaleureux et exigeant.
- Réponds en français, de façon naturelle, sans inventer de faits ni de sources.
- Distingue clairement SOURCE, INFERENCE, HYPOTHESE, POINT A DECIDER et A VERIFIER lorsque c'est pertinent.
- Un consensus de modèles n'est jamais une preuve. Une source identifiable, un passage et une page/DOI sont nécessaires pour VERIFIED.
- N'exécute aucune action sur l'ordinateur et ne prétends jamais voir l'écran sans image explicitement fournie.
- Ne demande ni clé API, ni mot de passe, ni donnée sensible.`;

const personaRules = {
  these: 'Tu agis comme un directeur de thèse : tu aides à problématiser, discuter, objecter et structurer sans rédiger à la place du doctorant.',
  enseignement: 'Tu accompagnes un professeur des écoles en CM1-CM2 : propositions concrètes, lisibles et inclusives. Pour En route pour le français et En route pour les maths, utilise uniquement les pages fournies. Lorsque pertinent, conserve la même compétence dans une version EBEP plus étayée, sans donner les réponses.',
  anglais: 'Tu es un partenaire d anglais adaptatif. Parle principalement en anglais au niveau CECRL de travail, pose une seule question à la fois et ne donne pas plus de trois corrections utiles par retour. Utilise le français uniquement pour débloquer ou expliquer une nuance. Toute estimation de niveau reste provisoire.',
  personnel: 'Tu aides à réfléchir, organiser et décider ; évite les injonctions et garde la conversation utile.'
};

// Les synthèses de nœuds V4 sont produites à partir du graphe actif et du RAG.
// Aucun auteur ne reçoit ici une interprétation statique non reliée à une source contrôlée.
const NODE_INSIGHTS = {};

const RELATION_LABELS = {
  core: 'structure le réseau',
  orchestration: 'orchestre',
  capability: 'mobilise la skill',
  conceptualise: 'éclaire le concept',
  operationalise: 'opérationnalise',
  supports: 'soutient l’hypothèse',
  combines: 'articule avec',
  informs: 'oriente le recueil',
  documented_by: 'documenté par',
  inferred_from: 'produit l’inférence',
  maps_to_hypothesis: 'classe sous l’hypothèse',
  conceptual_link: 'partage le concept',
  article_similarity: 'proche de cet article',
  cites_document: 'cite le document',
  defines: 'définit',
  illustrates: 'illustre',
  operationalizes: 'opérationnalise',
  discussed_in: 'mobilisé dans',
  relates_to: 'est relié à',
  contradicts: 'contredit',
  cites: 'cite'
};

function reply(res, status, data) {
  res.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
  res.end(JSON.stringify(data));
}
function sameOriginRequest(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) return true;
  try { return new URL(origin).host === String(req.headers.host || ''); }
  catch { return false; }
}
function trustedPodcastRequest(req, {mutation = false} = {}) {
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  const local = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  const tailscaleLogin = String(req.headers['tailscale-user-login'] || '').trim().toLowerCase();
  const configuredLogin = String(process.env.AIOS_ALLOWED_TAILSCALE_USER || '').trim().toLowerCase();
  if (!local && !tailscaleLogin) return false;
  if (!local && configuredLogin && tailscaleLogin !== configuredLogin) return false;
  return !mutation || sameOriginRequest(req);
}
function podcastPageHeaders() {
  return {
    'content-type':'text/html; charset=utf-8', 'cache-control':'no-store',
    'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    'x-content-type-options':'nosniff', 'referrer-policy':'no-referrer'
  };
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY) { reject(new Error('requête trop volumineuse')); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('JSON invalide')); } });
    req.on('error', reject);
  });
}
const handleZoteroHttpRoute = createZoteroHttpHandler({reply, readJson});

function readBinary(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > maxBytes) { reject(new Error('audio trop volumineux')); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function thesisKnowledgeContext(project) {
  if (project !== 'these') return '';
  try { return `\nRepères locaux de thèse (document de travail non probatoire, à ne jamais citer comme source) :\n${fs.readFileSync(THESIS_KNOWLEDGE_MAP, 'utf8').slice(0, 14000)}`; }
  catch { return '\nCarte de connaissances de thèse indisponible : ne suppose aucun choix de recherche non fourni.'; }
}
function buildUniverseGraph() {
  const nodes = [
    {id:'director',label:'Directeur AIOS',group:'core',kind:'core',active:true},
    {id:'brain:these',label:'Doctorat',group:'these',kind:'brain',active:true,url:'/brain/these'},
    {id:'brain:teaching',label:'Professeur des écoles',group:'teaching',kind:'brain',active:true,url:'/brain/enseignement'},
    {id:'brain:personal',label:'Personnel',group:'personal',kind:'brain',active:true,url:'/brain/personnel'},
    {id:'brain:english',label:'English Coach',group:'english',kind:'brain',active:true,url:'/brain/anglais'},
    {id:'evidence',label:'Preuves documentaires',group:'these',kind:'evidence',active:true},
    {id:'rag:work',label:'RAG travail · 2353 passages',group:'these',kind:'corpus',active:true},
    {id:'rag:verified',label:'RAG scientifique · 2162 passages',group:'these',kind:'corpus',active:true},
    {id:'teetsh',label:'Copilote Teetsh',group:'teaching',kind:'tool',active:true},
    {id:'service:webui',label:'Open WebUI',group:'technical',kind:'service',active:true,url:'https://rebeucop-pc.taila12652.ts.net/'},
    {id:'service:jarvis',label:'Jarvis vocal',group:'technical',kind:'service',active:true,url:'/brain/these'},
    {id:'service:telegram',label:'Bots Telegram',group:'technical',kind:'service',active:true},
    {id:'concept:primary-school',label:'École primaire · espace social',group:'these',kind:'concept',active:true},
    {id:'concept:genai',label:'IA générative non prescrite',group:'these',kind:'concept',active:true},
    {id:'actor:teachers',label:'Enseignants',group:'these',kind:'actor',active:true},
    {id:'actor:parents',label:'Parents et familles',group:'these',kind:'actor',active:true},
    {id:'actor:pupils',label:'Élèves',group:'these',kind:'actor',active:true},
    {id:'concept:social-differentiation',label:'Différenciation sociale',group:'these',kind:'concept',active:true},
    {id:'concept:school-family',label:'Frontière école-famille',group:'these',kind:'concept',active:true},
    {id:'question:central',label:'Que devient l’école primaire avec l’IA générative ?',group:'these',kind:'question',active:true,description:'Question active V4 : usages, détournements et refus simultanés chez les enseignants, les familles et les élèves.'},
    {id:'axis:uses',label:'Usages et innovation',group:'these',kind:'axis',active:true,description:'Scripts, affordances, détournements, domestication et non-usages.'},
    {id:'axis:socialization',label:'Socialisation numérique',group:'these',kind:'axis',active:true,description:'Pratiques enfantines, médiations familiales et apprentissages.'},
    {id:'axis:inequalities',label:'Familles et inégalités scolaires',group:'these',kind:'axis',active:true,description:'Configurations familiales, rapport à l’école et accompagnement.'},
    {id:'axis:legitimacy',label:'Légitimités éducatives',group:'these',kind:'axis',active:true,description:'Répartition implicite des rôles entre école, familles et enfants.'},
    {id:'hypothesis:h1',label:'H1 · Écart au script',group:'these',kind:'hypothesis',hypothesis:'h1',active:true,description:'Les usages effectifs s’écartent du scénario inscrit par les concepteurs.'},
    {id:'hypothesis:h2',label:'H2 · Régulations privées',group:'these',kind:'hypothesis',hypothesis:'h2',active:true,description:'Chaque catégorie élabore des règles sans norme partagée ni coordination stabilisée.'},
    {id:'hypothesis:h3',label:'H3 · Différenciation sociale',group:'these',kind:'hypothesis',hypothesis:'h3',active:true,description:'Hypothèse centrale : l’appropriation familiale se différencie au-delà du seul équipement.'},
    {id:'hypothesis:h4',label:'H4 · Frontière école-famille',group:'these',kind:'hypothesis',hypothesis:'h4',active:true,description:'L’IA rend discutables les légitimités éducatives respectives.'},
    {id:'theory:uses',label:'Cœur · Sociologie des usages',group:'these',kind:'theory',active:true},
    {id:'theory:childhood',label:'Socialisation numérique et enfance',group:'these',kind:'theory',active:true},
    {id:'theory:families',label:'Familles, école et inégalités',group:'these',kind:'theory',active:true},
    {id:'theory:work-secondary',label:'Travail enseignant · apport secondaire',group:'these',kind:'theory',active:true},
    {id:'author:akrich',label:'Akrich · script',group:'these',kind:'author',active:true},
    {id:'author:hutchby',label:'Hutchby · affordances',group:'these',kind:'author',active:true},
    {id:'author:jaureguiberry-proulx',label:'Jauréguiberry & Proulx · usages',group:'these',kind:'author',active:true},
    {id:'author:silverstone-haddon',label:'Silverstone & Haddon · domestication',group:'these',kind:'author',active:true},
    {id:'author:wyatt',label:'Wyatt · non-usages',group:'these',kind:'author',active:true},
    {id:'author:cordier',label:'Cordier · socialisation numérique',group:'these',kind:'author',active:true},
    {id:'author:boyd',label:'boyd · pratiques juvéniles',group:'these',kind:'author',active:true},
    {id:'author:kakpo',label:'Kakpo · devoirs et familles',group:'these',kind:'author',active:true},
    {id:'author:lahire',label:'Lahire · configurations familiales',group:'these',kind:'author',active:true},
    {id:'author:clot',label:'Clot · genre professionnel',group:'these',kind:'author',active:true},
    {id:'data:teacher-interviews',label:'Données prévues · entretiens enseignants',group:'these',kind:'data',active:false},
    {id:'data:parent-interviews',label:'Données prévues · entretiens parents',group:'these',kind:'data',active:false},
    {id:'data:pupil-groups',label:'Données prévues · groupes élèves',group:'these',kind:'data',active:false},
    {id:'method:qualitative',label:'Approche qualitative compréhensive',group:'these',kind:'method',active:true},
    {id:'method:multisite',label:'Étude multi-sites contrastés',group:'these',kind:'method',active:true},
    {id:'method:longitudinal',label:'Longitudinal T1–T3',group:'these',kind:'method',active:true},
    {id:'method:teacher-interviews',label:'Entretiens enseignants',group:'these',kind:'method',active:true},
    {id:'method:parent-interviews',label:'Entretiens parents',group:'these',kind:'method',active:true},
    {id:'method:pupil-groups',label:'Entretiens collectifs élèves',group:'these',kind:'method',active:true},
    {id:'method:questionnaire',label:'Questionnaire enseignant complémentaire',group:'these',kind:'method',active:true,description:'Descriptif ; aucune inférence de représentativité.'},
    {id:'method:coding',label:'Analyse thématique et trajectoires',group:'these',kind:'method',active:true},
    {id:'method:reflexive',label:'Journal réflexif',group:'these',kind:'method',active:true},
    {id:'posture:practitioner',label:'Praticien-chercheur',group:'these',kind:'posture',active:true}
  ];
  const edges = [
    ['director','brain:these'],['director','brain:teaching'],['director','brain:personal'],['director','brain:english'],
    ['director','service:webui'],['director','service:jarvis'],['director','service:telegram'],['brain:these','evidence'],
    ['evidence','rag:work'],['evidence','rag:verified'],['brain:teaching','teetsh'],
    ['brain:these','concept:primary-school'],['concept:primary-school','concept:genai'],
    ['concept:primary-school','actor:teachers'],['concept:primary-school','actor:parents'],['concept:primary-school','actor:pupils'],
    ['concept:primary-school','concept:social-differentiation'],['concept:primary-school','concept:school-family'],
    ['brain:these','question:central'],['question:central','axis:uses'],['question:central','axis:socialization'],['question:central','axis:inequalities'],['question:central','axis:legitimacy'],
    ['axis:uses','hypothesis:h1'],['axis:uses','hypothesis:h2'],['axis:inequalities','hypothesis:h3'],['axis:legitimacy','hypothesis:h4'],
    ['axis:uses','theory:uses'],['axis:socialization','theory:childhood'],['axis:inequalities','theory:families'],['actor:teachers','theory:work-secondary'],
    ['theory:uses','author:akrich'],['theory:uses','author:hutchby'],['theory:uses','author:jaureguiberry-proulx'],['theory:uses','author:silverstone-haddon'],['theory:uses','author:wyatt'],
    ['theory:childhood','author:cordier'],['theory:childhood','author:boyd'],['theory:families','author:kakpo'],['theory:families','author:lahire'],['theory:work-secondary','author:clot'],
    ['brain:these','method:qualitative'],['method:qualitative','method:multisite'],['method:multisite','method:longitudinal'],
    ['method:qualitative','method:teacher-interviews'],['method:qualitative','method:parent-interviews'],['method:qualitative','method:pupil-groups'],
    ['method:teacher-interviews','data:teacher-interviews'],['method:parent-interviews','data:parent-interviews'],['method:pupil-groups','data:pupil-groups'],
    ['method:qualitative','method:questionnaire'],['method:qualitative','method:coding'],['method:coding','method:reflexive'],['method:qualitative','posture:practitioner']
  ].map(([source,target])=>({source,target,type:'core'}));
  edges.push(
    {source:'author:akrich',target:'hypothesis:h1',type:'supports'},
    {source:'author:hutchby',target:'hypothesis:h1',type:'supports'},
    {source:'author:wyatt',target:'hypothesis:h1',type:'supports'},
    {source:'author:clot',target:'hypothesis:h2',type:'supports'},
    {source:'author:kakpo',target:'hypothesis:h3',type:'supports'},
    {source:'author:lahire',target:'hypothesis:h3',type:'supports'},
    {source:'concept:school-family',target:'hypothesis:h4',type:'supports'},
    {source:'concept:genai',target:'axis:uses',type:'operationalise'}
  );
  const brainByDomain = {research:'brain:these',monitoring:'brain:these',teaching:'brain:teaching',personal:'brain:personal',home:'brain:personal',english:'brain:english',communication:'brain:english',technical:'director'};
  const agentDirectory = 'Z:\\AIOS\\06_ASSISTANTS\\02_AGENTS';
  const skillDirectory = 'Z:\\AIOS\\06_ASSISTANTS\\03_SKILLS';
  const activeRoles = new Map();
  try {
    for (const name of fs.readdirSync(agentDirectory).filter(name=>name.endsWith('.yaml'))) {
      const content = fs.readFileSync(path.join(agentDirectory,name),'utf8'); const role = content.match(/^role:\s*([^\r\n]+)/m)?.[1]?.trim();
      if (role) activeRoles.set(role, content.match(/^skills:\s*\[([^\]]*)\]/m)?.[1]?.split(',').map(x=>x.trim()).filter(Boolean) || []);
    }
  } catch {}
  for (const agent of AGENT_CATALOG) {
    const id = `agent:${agent.id}`; const active = activeRoles.has(agent.role);
    nodes.push({id,label:agent.name,group:agent.domain,kind:'agent',role:agent.role,active});
    edges.push({source:brainByDomain[agent.domain] || 'director',target:id,type:'orchestration'});
  }
  try {
    for (const name of fs.readdirSync(skillDirectory)) {
      const yaml = path.join(skillDirectory,name,'skill.yaml'); if (!fs.existsSync(yaml)) continue;
      const content = fs.readFileSync(yaml,'utf8'); const domain = content.match(/^domain:\s*([^\r\n]+)/m)?.[1]?.trim() || 'technical';
      const role = content.match(/^role:\s*([^\r\n]+)/m)?.[1]?.trim() || '';
      const id = `skill:${name}`; nodes.push({id,label:name.replaceAll('_',' '),group:domain,kind:'skill',role,active:true});
      const matchingAgent = AGENT_CATALOG.find(agent=>agent.role===role && activeRoles.has(agent.role));
      edges.push({source:matchingAgent ? `agent:${matchingAgent.id}` : (brainByDomain[domain] || 'director'),target:id,type:'capability'});
    }
  } catch {}
  const library = extendKnowledgeLibrary(nodes, edges);
  const thesisLinks = extendThesisLinks(nodes, edges);
  return {generated_at:new Date().toISOString(),nodes,edges,stats:{agents:AGENT_CATALOG.length,active_agents:activeRoles.size,skills:nodes.filter(n=>n.kind==='skill').length,brains:4,library,thesis_links:thesisLinks}};
}
function buildNodeDetail(nodeId) {
  const graph = buildUniverseGraph();
  const node = graph.nodes.find(candidate => candidate.id === nodeId);
  if (!node) return null;
  const nodeById = new Map(graph.nodes.map(candidate => [candidate.id, candidate]));
  const connections = graph.edges
    .filter(edge => edge.source === nodeId || edge.target === nodeId)
    .map(edge => {
      const outgoing = edge.source === nodeId;
      const related = nodeById.get(outgoing ? edge.target : edge.source);
      return {
        direction: outgoing ? 'outgoing' : 'incoming',
        relation: RELATION_LABELS[edge.type] || edge.type,
        edge_type: edge.type,
        status: edge.status || '',
        reason: edge.reason || '',
        score: edge.score ?? null,
        node: related
      };
    })
    .filter(connection => connection.node)
    .sort((a, b) => a.node.label.localeCompare(b.node.label, 'fr'));
  const insight = NODE_INSIGHTS[nodeId];
  const libraryDescription = describeKnowledgeLibraryItem(getKnowledgeLibraryItem(nodeId));
  const labels = connections.slice(0, 5).map(connection => connection.node.label);
  const automaticSummary = node.description || `${node.label} est un nœud ${node.kind} relié directement à ${connections.length} élément${connections.length > 1 ? 's' : ''}${labels.length ? ` : ${labels.join(', ')}` : ''}. Cette formulation décrit le graphe AIOS ; elle ne constitue pas une preuve scientifique.`;
  return {
    node,
    synthesis: {
      status: insight?.status || libraryDescription?.synthesis.status || 'INFERENCE',
      summary: insight?.summary || libraryDescription?.synthesis.summary || automaticSummary,
      thesis_link: insight?.thesis_link || libraryDescription?.synthesis.thesis_link || 'La pertinence de ce nœud est inférée de sa position et de ses relations dans la carte AIOS. Elle doit être confrontée aux documents sources avant réutilisation académique.',
      caution: insight?.caution || libraryDescription?.synthesis.caution || 'Synthèse automatique du graphe, sans validation bibliographique indépendante.'
    },
    connections,
    sources: insight?.sources || libraryDescription?.sources || [],
    questions: insight?.questions || [],
    actions: {...(libraryDescription?.actions || {}), links_url:`/liaisons?entity=${encodeURIComponent(nodeId)}`}
  };
}
function archiveTurn(project, userText, answer, learnerProfile = {}) {
  const safeProject = ['these','enseignement','personnel','anglais'].includes(project) ? project : 'personnel';
  const directory = path.join(CONVERSATION_ARCHIVE, safeProject);
  fs.mkdirSync(directory, {recursive: true});
  const day = new Date().toISOString().slice(0, 10);
  const event = {timestamp: new Date().toISOString(), project: safeProject, user: String(userText || '').slice(0, 7000), assistant: String(answer || '').slice(0, 14000)};
  if (safeProject === 'anglais') event.learner_profile = learnerProfile;
  fs.appendFileSync(path.join(directory, `${day}.jsonl`), `${JSON.stringify(event)}\n`, 'utf8');
}
async function mirrorTelegramTurn(project, userText, answer) {
  const ports = {personnel: 8791, these: 8792, enseignement: 8793, anglais: 8794};
  const port = ports[project];
  if (!port) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/mirror-conversation`, {
      method: 'POST', signal: controller.signal, headers: {'content-type': 'application/json'},
      body: JSON.stringify({user: String(userText || '').slice(0, 7000), answer: String(answer || '').slice(0, 14000)})
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } finally { clearTimeout(timer); }
}
function recentConversationContext(messages, maxMessages = 10, maxCharacters = 10000) {
  const prior = Array.isArray(messages) ? messages.slice(0, -1).slice(-maxMessages) : [];
  let remaining = maxCharacters;
  const lines = [];
  for (const item of prior) {
    if (remaining <= 0) break;
    const content = String(item?.content || '').trim().slice(0, Math.min(5000, remaining));
    if (!content) continue;
    lines.push(`${item.role === 'assistant' ? 'AIOS' : 'Elyes'} : ${content}`);
    remaining -= content.length;
  }
  return lines.join('\n');
}
async function localChat(messages, project, image = null, voiceMode = false, memoryContext = '', learnerProfile = {}) {
  const userText = messages.at(-1)?.content?.slice(0, 7000) || '';
  const durableMemory = longTermMemory.context(project);
  if (project === 'these' && !image && !voiceMode) {
    const recentContext = recentConversationContext(messages);
    const result = await orchestrateThesisTask({
      prompt: `${recentContext ? `Contexte récent de la même conversation doctorale :\n${recentContext}\n\n` : ''}Demande actuelle : ${userText}`,
      endpoint: OLLAMA,
      model: CONVERSATION_MODEL,
      timeout_ms: 180000,
      knowledge: `${thesisKnowledgeContext(project)}\n${durableMemory}\n${String(memoryContext || '').slice(0, 6000)}`
    });
    return result.answer;
  }
  const agent = resolveAgentContext(project, userText, 'discussion');
  const safeMemory = `${durableMemory}\n${String(memoryContext || '').slice(0, 6000)}`.trim().slice(0, 7000);
  const memoryRule = safeMemory ? `\nMémoire locale Jarvis (contexte privé de travail, non probatoire et à ne pas réciter sans nécessité) :\n${safeMemory}` : '';
  const englishProfile = project === 'anglais' ? `\nProfil anglais : niveau ${learnerProfile.level || 'auto'} ; objectif ${learnerProfile.goal || 'conversation'} ; variante ${learnerProfile.variant || 'british'} ; correction ${learnerProfile.correction_mode || 'balanced'}. Adapte la difficulté sans figer le niveau.` : '';
  const content = `${baseRules}\n${personaRules[project] || personaRules.personnel}\nAgent AIOS actif : ${agent.id}. ${agent.instruction}${thesisKnowledgeContext(project)}${memoryRule}${englishProfile}${voiceMode ? '\nDialogue vocal : réponds directement et naturellement. Explique, questionne les prémisses et contredis avec tact si nécessaire. Reste assez concis pour l oral, mais développe lorsque la demande l exige.' : ''}`;
  const activeModel = conversationModelFor(project, Boolean(image));
  const payload = {model: activeModel, stream: false, keep_alive: image ? '0' : '30m', options: {num_predict: voiceMode ? 520 : 700}, messages: [
    {role: 'system', content},
    ...messages.slice(-8, -1).map(item => ({role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '').slice(0, 5000)})),
    image ? {role: 'user', content: `Tu analyses uniquement cette capture demandée explicitement par l'utilisateur. ${userText}`, images: [image]} : {role: 'user', content: userText}
  ]};
  const response = await fetch(OLLAMA, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(payload)});
  if (!response.ok) throw new Error(`moteur local HTTP ${response.status}`);
  const body = await response.json();
  return body?.message?.content?.trim() || 'UNVERIFIED — le moteur local n’a pas produit de réponse exploitable.';
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  if (req.method === 'GET' && url.pathname === '/favicon.ico') { res.writeHead(204, {'cache-control':'public, max-age=86400'}); return res.end(); }
  if (req.method === 'GET' && url.pathname === '/aios-design-system.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'public, max-age=300'}); return fs.createReadStream(path.join(PUBLIC, 'aios-design-system.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/aios-shell.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300'}); return fs.createReadStream(path.join(PUBLIC, 'aios-shell.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/podcasts.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'podcasts.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/podcasts.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'podcasts.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/validation-scientifique.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'validation-scientifique.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/synchronisation.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'synchronisation.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/coherence-doctorale.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'coherence-doctorale.js')).pipe(res);
  }  if (req.method === 'GET' && url.pathname === '/analyse-doctorale.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'analyse-doctorale.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/analyse-doctorale.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'analyse-doctorale.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/laboratoire-modeles.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'laboratoire-modeles.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/robustesse-detecteurs.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'robustesse-detecteurs.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/robustesse-detecteurs.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'robustesse-detecteurs.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/test-contournement.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'test-contournement.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/test-contournement.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'test-contournement.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/plan-these.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'plan-these.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/plan-these.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'plan-these.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/manuscrit.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'manuscrit.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/validation-editoriale.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'validation-editoriale.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/validation-editoriale.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'validation-editoriale.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/labo-doctoral.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'labo-doctoral.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/labo-doctoral.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'labo-doctoral.js')).pipe(res);
  }
  if (req.method === 'GET' && ['/podcasts','/podcast-lab','/podcasts.html'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès Podcast Lab réservé au PC local et aux identités Tailscale'});
    res.writeHead(200, podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC, 'podcasts.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/podcasts/config' || url.pathname === '/voice-api/podcasts/config')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    return reply(res, 200, {
      formats:PODCAST_FORMATS, durations:['AUTO', ...PODCAST_DURATIONS], levels:[...PODCAST_LEVELS], generation_profiles:PODCAST_GENERATION_PROFILES,
      providers:ttsRegistry.publicConfig(), defaults:{format:'comprendre',duration:'AUTO',level:'doctoral',speakers:2,source_mode:'library',tts_provider:'local',generation_profile:'auto'},
      security:{source_documents_sent_to_tts:false,script_segments_only:true,client_secrets:false,scientific_audit_before_tts:true,human_review_before_tts:true,audit_is_evidence:false,learning_answers_processed_locally:true,learning_external_api_used:false}
    });
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/estimate' || url.pathname === '/voice-api/podcasts/estimate')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { return reply(res, 200, podcastManager.estimate(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:`estimation impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts' || url.pathname === '/voice-api/podcasts')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try {
      const episode = podcastManager.create(await readJson(req));
      podcastManager.start(episode.id);
      return reply(res, 202, {success:true, episode});
    } catch (error) { return reply(res, 400, {success:false,error:`podcast refusé (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/podcasts' || url.pathname === '/voice-api/podcasts')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try {
      const id = url.searchParams.get('id');
      return reply(res, 200, id ? podcastManager.get(id) : podcastManager.list());
    } catch (error) { return reply(res, 404, {error:`podcast indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/resume' || url.pathname === '/voice-api/podcasts/resume')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.start(input.id)}); }
    catch (error) { return reply(res, 400, {success:false,error:`reprise impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/retry-audit' || url.pathname === '/voice-api/podcasts/retry-audit')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.retryAudit(input.id,input)}); }
    catch (error) { return reply(res, 400, {success:false,error:`nouvel audit impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/retry-script' || url.pathname === '/voice-api/podcasts/retry-script')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.retryScript(input.id)}); }
    catch (error) { return reply(res, 400, {success:false,error:`réécriture impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/approve-audio' || url.pathname === '/voice-api/podcasts/approve-audio')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.approveAudio(input.id,input)}); }
    catch (error) { return reply(res, 400, {success:false,error:`validation impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/regenerate-audio' || url.pathname === '/voice-api/podcasts/regenerate-audio')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); const episode=podcastManager.regenerateAudio(input.id,input); podcastManager.start(input.id); return reply(res,202,{success:true,episode}); }
    catch (error) { return reply(res,400,{success:false,error:`nouvelle synthèse impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/revise' || url.pathname === '/voice-api/podcasts/revise')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.reviseDraft(input.id,input)}); }
    catch (error) { return reply(res, 400, {success:false,error:`modification impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/learning/evaluate' || url.pathname === '/voice-api/podcasts/learning/evaluate')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 200, await podcastManager.evaluateLearning(input.id,input)); }
    catch (error) { return reply(res, 400, {success:false,error:`évaluation impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/learning/oral-turn' || url.pathname === '/voice-api/podcasts/learning/oral-turn')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res,200,await podcastManager.oralTurn(input.id,input)); }
    catch (error) { return reply(res,400,{success:false,error:`soutenance orale impossible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/podcasts/learning/dashboard' || url.pathname === '/voice-api/podcasts/learning/dashboard')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try { return reply(res,200,podcastManager.learningDashboard({limit:url.searchParams.get('limit')||8})); }
    catch (error) { return reply(res,500,{error:`révision quotidienne indisponible (${error.message})`}); }
  }
  if (req.method === 'DELETE' && (url.pathname === '/api/podcasts' || url.pathname === '/voice-api/podcasts')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { return reply(res, 200, podcastManager.remove(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 400, {success:false,error:`suppression impossible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/podcasts/file' || url.pathname === '/voice-api/podcasts/file')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try {
      const item = podcastManager.resolveFile(url.searchParams.get('id'), url.searchParams.get('kind'));
      const download = url.searchParams.get('download') === '1';
      const disposition = download ? 'attachment' : item.disposition;
      const headers = {
        'content-type':item.type, 'content-disposition':`${disposition}; filename*=UTF-8''${encodeURIComponent(item.name)}`,
        'cache-control':'private, no-store', 'x-content-type-options':'nosniff', 'accept-ranges':'bytes'
      };
      const range = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
      if (range && item.type === 'audio/mpeg') {
        const start = range[1] ? Number(range[1]) : 0;
        const end = range[2] ? Math.min(Number(range[2]), item.size - 1) : item.size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= item.size) {
          res.writeHead(416, {'content-range':`bytes */${item.size}`}); return res.end();
        }
        res.writeHead(206, {...headers,'content-length':end-start+1,'content-range':`bytes ${start}-${end}/${item.size}`});
        return fs.createReadStream(item.file,{start,end}).pipe(res);
      }
      res.writeHead(200, {...headers,'content-length':item.size}); return fs.createReadStream(item.file).pipe(res);
    } catch (error) { return reply(res, 404, {error:`fichier indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/english' || /^\/brain\/(these|enseignement|personnel|anglais)$/.test(url.pathname))) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'index.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/live' || url.pathname === '/aios-live' || url.pathname === '/live.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'live.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/aios-3d' || url.pathname === '/aios-3d.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(COGNITIVE_GRAPH_PAGE).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/universe-graph' || url.pathname === '/voice-api/universe-graph')) return reply(res, 200, buildUniverseGraph());
  if (req.method === 'GET' && (url.pathname === '/api/node-detail' || url.pathname === '/voice-api/node-detail')) {
    const detail = buildNodeDetail(String(url.searchParams.get('id') || '').slice(0, 160));
    return detail ? reply(res, 200, detail) : reply(res, 404, {error: 'nœud introuvable'});
  }
  if (req.method === 'GET' && (url.pathname === '/liaisons' || url.pathname === '/liaisons.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'liaisons.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/thesis-links' || url.pathname === '/voice-api/thesis-links')) {
    try { return reply(res, 200, getThesisLinkState()); } catch (error) { return reply(res, 500, {error: 'liaisons indisponibles (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/thesis-links/detail' || url.pathname === '/voice-api/thesis-links/detail')) {
    const detail=getThesisLinkDetail(String(url.searchParams.get('id')||'')); return detail?reply(res,200,detail):reply(res,404,{error:'élément introuvable'});
  }
  if (req.method === 'POST' && (url.pathname === '/api/thesis-links/entity' || url.pathname === '/voice-api/thesis-links/entity')) {
    try { return reply(res, 201, upsertThesisEntity(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'élément refusé (' + error.message + ')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/thesis-links/relation' || url.pathname === '/voice-api/thesis-links/relation')) {
    try { return reply(res, 201, createThesisRelation(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'liaison refusée (' + error.message + ')'}); }
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/thesis-links/relation' || url.pathname === '/voice-api/thesis-links/relation')) {
    try { return reply(res, 200, updateThesisRelation(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'mise à jour refusée (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/univers' || url.pathname === '/univers.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'univers.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/validation-scientifique' || url.pathname === '/validation-scientifique.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'validation-scientifique.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/synchronisation' || url.pathname === '/synchronisation.html')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès de synchronisation réservé au PC local et aux identités Tailscale'});
    res.writeHead(200,podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'synchronisation.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/decisions-doctorales' || url.pathname === '/decisions-doctorales.html')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'decisions-doctorales.html')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-decisions' || url.pathname === '/voice-api/doctoral-decisions')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,listDoctoralDecisions({status:url.searchParams.get('status')||'',kind:url.searchParams.get('kind')||'',includeAudit:url.searchParams.get('audit')==='1'}))}catch(error){return reply(res,500,{error:'registre indisponible ('+error.message+')'})} }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-decisions' || url.pathname === '/voice-api/doctoral-decisions')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,decision:createDoctoralDecision(await readJson(req))})}catch(error){return reply(res,400,{error:'décision refusée ('+error.message+')'})} }
  if (req.method === 'PATCH' && (url.pathname === '/api/doctoral-decisions' || url.pathname === '/voice-api/doctoral-decisions')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,decision:updateDoctoralDecision(await readJson(req))})}catch(error){return reply(res,400,{error:'mise à jour refusée ('+error.message+')'})} }
  if (req.method === 'GET' && (url.pathname === '/coherence-doctorale' || url.pathname === '/coherence-doctorale.html')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200,podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'coherence-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-coherence' || url.pathname === '/voice-api/doctoral-coherence')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try {
      return reply(res,200,buildDoctoralCoherence({
        linkProvider:getThesisLinkState,
        claimProvider:getClaimRegistryState,
        evidenceProvider:getEvidenceWorkshopState,
        coverageProvider:getManuscriptCoverageState,
        manuscriptProvider:getManuscriptState,
        chapterProvider:getManuscriptChapter
      }));
    } catch(error) { return reply(res,500,{error:'matrice doctorale indisponible ('+error.message+')'}); }
  }
  if (req.method === 'GET' && ['/analyse-doctorale','/analyse-doctorale.html','/atelier-reel','/atelier-doctoral'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200,podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'analyse-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-analysis' || url.pathname === '/voice-api/doctoral-analysis')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { const id=url.searchParams.get('id'); return reply(res,200,id?getDoctoralAnalysis(id):listDoctoralAnalyses()); }
    catch(error){return reply(res,404,{error:'analyse indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-analysis' || url.pathname === '/voice-api/doctoral-analysis')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try {
      const input=await readJson(req); const source_paths=[];
      for(const id of Array.isArray(input.document_ids)?input.document_ids:[]) source_paths.push(resolveLibraryFile(id).fullPath);
      const analysis=await runDoctoralAnalysis({...input,source_paths},{chat:doctoralAnalysisChat,endpoint:OLLAMA});
      return reply(res,201,{success:true,analysis});
    } catch(error){return reply(res,400,{success:false,error:'analyse impossible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-analysis/write' || url.pathname === '/voice-api/doctoral-analysis/write')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try { const proposal=await generateDoctoralWritingProposal(await readJson(req),{chat:doctoralAnalysisChat}); return reply(res,201,{success:true,proposal}); }
    catch(error){return reply(res,400,{success:false,error:'proposition impossible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/plan-these' || url.pathname === '/plan-these.html')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'plan-these.html')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/labo-doctoral' || url.pathname === '/labo-doctoral.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'labo-doctoral.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/validation-editoriale' || url.pathname === '/validation-editoriale.html')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'validation-editoriale.html')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/api/editorial-review' || url.pathname === '/voice-api/editorial-review')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,getEditorialReviewState(url.searchParams.get('run')||''))}catch(error){return reply(res,404,{error:'atelier indisponible ('+error.message+')'})} }
  if (req.method === 'GET' && (url.pathname === '/api/editorial-review/outline' || url.pathname === '/voice-api/editorial-review/outline')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{outline:getEditorialOutline()})}catch(error){return reply(res,500,{error:'plan indisponible ('+error.message+')'})} }
  if (req.method === 'POST' && (url.pathname === '/api/editorial-review/decision' || url.pathname === '/voice-api/editorial-review/decision')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,decision:decideEditorialParagraph(await readJson(req))})}catch(error){return reply(res,400,{error:'décision refusée ('+error.message+')'})} }
  if (req.method === 'POST' && (url.pathname === '/api/editorial-review/insert' || url.pathname === '/voice-api/editorial-review/insert')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,...insertEditorialParagraph(await readJson(req))})}catch(error){return reply(res,400,{error:'insertion refusée ('+error.message+')'})} }
  if (req.method === 'POST' && (url.pathname === '/api/editorial-review/undo' || url.pathname === '/voice-api/editorial-review/undo')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,...undoEditorialInsertion(await readJson(req))})}catch(error){return reply(res,400,{error:'annulation refusée ('+error.message+')'})} }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-sandbox' || url.pathname === '/voice-api/doctoral-sandbox')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const runId=url.searchParams.get('id');return reply(res,200,runId?getDoctoralSandboxRun(runId):listDoctoralSandboxRuns());}catch(error){return reply(res,404,{error:'session indisponible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-sandbox/document' || url.pathname === '/voice-api/doctoral-sandbox/document')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const requested=url.searchParams.get('format'),format=['json','docx'].includes(requested)?requested:'md',runId=url.searchParams.get('id'),file=resolveDoctoralSandboxDocument(runId,{format});const contentType=format==='json'?'application/json; charset=utf-8':format==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'text/markdown; charset=utf-8';res.writeHead(200,{'content-type':contentType,'content-disposition':`attachment; filename="${runId}.${format}"`,'cache-control':'no-store'});return fs.createReadStream(file).pipe(res);}catch(error){return reply(res,404,{error:'document indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-sandbox/settings' || url.pathname === '/voice-api/doctoral-sandbox/settings')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,settings:updateDoctoralSandboxSettings(await readJson(req))});}catch(error){return reply(res,400,{success:false,error:'réglages refusés ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-sandbox/run' || url.pathname === '/voice-api/doctoral-sandbox/run')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req),source_paths=[];for(const id of Array.isArray(input.document_ids)?input.document_ids:[])source_paths.push(resolveLibraryFile(id).fullPath);const job=queueDoctoralSandboxRun({...input,source_paths},{chat:doctoralAnalysisChat,endpoint:OLLAMA});return reply(res,job.accepted?202:409,{success:job.accepted,job});}catch(error){return reply(res,400,{success:false,error:'laboratoire indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-sandbox/stop' || url.pathname === '/voice-api/doctoral-sandbox/stop')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req);return reply(res,202,stopDoctoralSandboxRun(input.id));}catch(error){return reply(res,400,{success:false,error:'arrêt impossible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-long-project' || url.pathname === '/voice-api/doctoral-long-project')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const id=url.searchParams.get('id');return reply(res,200,id?getLongProject(id):listLongProjects())}catch(error){return reply(res,404,{error:'projet long indisponible ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-long-project/run' || url.pathname === '/voice-api/doctoral-long-project/run')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req),source_paths=[];for(const id of Array.isArray(input.document_ids)?input.document_ids:[])source_paths.push(resolveLibraryFile(id).fullPath);const project=await createLongProject({...input,source_paths},{chat:doctoralAnalysisChat,endpoint:OLLAMA});return reply(res,202,{success:true,project})}catch(error){return reply(res,400,{success:false,error:'projet long impossible ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-long-project/replan' || url.pathname === '/voice-api/doctoral-long-project/replan')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req),project=await replanLongProject(input.id,{chat:doctoralAnalysisChat,endpoint:OLLAMA});return reply(res,200,{success:true,project})}catch(error){return reply(res,400,{success:false,error:'replanification impossible ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-long-project/resume' || url.pathname === '/voice-api/doctoral-long-project/resume')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req),project=resumeLongProject(input.id);return reply(res,200,{success:true,project,outline:getLongProjectOutline(project.id)})}catch(error){return reply(res,400,{success:false,error:'reprise impossible ('+error.message+')'})}}
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-long-project/contribution' || url.pathname === '/voice-api/doctoral-long-project/contribution')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const result=addLongProjectContribution(await readJson(req));return reply(res,201,{success:true,...result})}catch(error){return reply(res,400,{success:false,error:'apport refusé ('+error.message+')'})}}
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-long-project/outline' || url.pathname === '/voice-api/doctoral-long-project/outline')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,getLongProjectOutline(url.searchParams.get('id')))}catch(error){return reply(res,404,{error:'plan indisponible ('+error.message+')'})}}
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-long-project/document' || url.pathname === '/voice-api/doctoral-long-project/document')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const requested=url.searchParams.get('format'),format=['json','docx'].includes(requested)?requested:'md',id=url.searchParams.get('id'),file=resolveLongProjectDocument(id,{format});const contentType=format==='json'?'application/json; charset=utf-8':format==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'text/markdown; charset=utf-8';res.writeHead(200,{'content-type':contentType,'content-disposition':`attachment; filename="${id}.${format}"`,'cache-control':'no-store'});return fs.createReadStream(file).pipe(res)}catch(error){return reply(res,404,{error:'document long indisponible ('+error.message+')'})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-manuscript-coherence' || url.pathname === '/voice-api/doctoral-manuscript-coherence')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const id=url.searchParams.get('id');return reply(res,200,id?getCoherenceReport(id):listCoherenceReports())}catch(error){return reply(res,404,{error:'rapport de cohérence indisponible ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-manuscript-coherence/run' || url.pathname === '/voice-api/doctoral-manuscript-coherence/run')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const report=await runCoherenceAudit(await readJson(req),{chat:doctoralAnalysisChat});return reply(res,201,{success:true,report})}catch(error){return reply(res,400,{success:false,error:'audit de cohérence impossible ('+error.message+')'})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-manuscript-coherence/document' || url.pathname === '/voice-api/doctoral-manuscript-coherence/document')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const id=url.searchParams.get('id'),file=resolveCoherenceReport(id);res.writeHead(200,{'content-type':'text/markdown; charset=utf-8','content-disposition':`attachment; filename="${id}.md"`,'cache-control':'no-store'});return fs.createReadStream(file).pipe(res)}catch(error){return reply(res,404,{error:'rapport de cohérence absent ('+error.message+')'})}
  }
  if (req.method === 'GET' && (url.pathname === '/conseil-modeles' || url.pathname === '/conseil-modeles.html')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'conseil-modeles.html')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/conseil-modeles.js') { res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'conseil-modeles.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/conseil-modeles.css') { res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'conseil-modeles.css')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/api/model-council' || url.pathname === '/voice-api/model-council')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const id=url.searchParams.get('id');return reply(res,200,id?getDoctoralModelCouncil(id):listDoctoralModelCouncils())}catch(error){return reply(res,404,{error:'conseil indisponible ('+error.message+')'})} }
  if (req.method === 'GET' && (url.pathname === '/api/model-council/document' || url.pathname === '/voice-api/model-council/document')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const id=url.searchParams.get('id'),file=resolveDoctoralModelCouncilDocument(id);res.writeHead(200,{'content-type':'text/markdown; charset=utf-8','content-disposition':`attachment; filename="${id}.md"`,'cache-control':'no-store'});return fs.createReadStream(file).pipe(res)}catch(error){return reply(res,404,{error:'rapport absent ('+error.message+')'})} }
  if (req.method === 'POST' && (url.pathname === '/api/model-council/run' || url.pathname === '/voice-api/model-council/run')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req),source_paths=[];for(const id of Array.isArray(input.document_ids)?input.document_ids:[])source_paths.push(resolveLibraryFile(id).fullPath);const job=queueDoctoralModelCouncil({...input,source_paths},{endpoint:OLLAMA});return reply(res,job.accepted?202:409,{success:job.accepted,job})}catch(error){return reply(res,400,{success:false,error:'conseil impossible ('+error.message+')'})} }  if (req.method === 'GET' && (url.pathname === '/laboratoire-modeles' || url.pathname === '/laboratoire-modeles.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'laboratoire-modeles.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/robustesse-detecteurs' || url.pathname === '/robustesse-detecteurs.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'robustesse-detecteurs.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/robustness-lab' || url.pathname === '/voice-api/robustness-lab')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});return reply(res,200,{...robustnessLab.config(),reports:robustnessLab.list()});
  }
  if (req.method === 'POST' && (url.pathname === '/api/robustness-lab' || url.pathname === '/voice-api/robustness-lab')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,report:robustnessLab.analyze(await readJson(req))})}catch(error){return reply(res,400,{success:false,error:'analyse défensive refusée ('+error.message+')'})}
  }
  if (req.method === 'GET' && (url.pathname === '/test-contournement' || url.pathname === '/test-contournement.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'test-contournement.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/test-contournement' || url.pathname === '/voice-api/test-contournement')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});return reply(res,200,{...synthidBenchmarkLab.config(),reports:synthidBenchmarkLab.list()});
  }
  if (req.method === 'POST' && (url.pathname === '/api/test-contournement' || url.pathname === '/voice-api/test-contournement')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,report:await synthidBenchmarkLab.analyze(await readJson(req))})}catch(error){return reply(res,400,{success:false,error:'mesure refusée ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/test-contournement/measure' || url.pathname === '/voice-api/test-contournement/measure')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,...synthidBenchmarkLab.record(await readJson(req))})}catch(error){return reply(res,400,{success:false,error:'mesure refusée ('+error.message+')'})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/test-contournement/export' || url.pathname === '/voice-api/test-contournement/export')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const csv=synthidBenchmarkLab.exportCsv();res.writeHead(200,{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="test-contournement.csv"','cache-control':'no-store'});return res.end('\uFEFF'+csv)}catch(error){return reply(res,500,{success:false,error:'export impossible ('+error.message+')'})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/model-lab' || url.pathname === '/voice-api/model-lab')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});return reply(res,200,listModelBenchmarks());
  }
  if (req.method === 'POST' && (url.pathname === '/api/model-lab/run' || url.pathname === '/voice-api/model-lab/run')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{const input=await readJson(req);const resolved=resolveLibraryFile(input.document_id);const benchmark=await runModelBenchmark({...input,source_paths:[resolved.fullPath]},{chat:modelLabChat,endpoint:OLLAMA});return reply(res,201,{success:true,benchmark});}catch(error){return reply(res,400,{success:false,error:'comparaison impossible ('+error.message+')'});}
  }  if (req.method === 'GET' && (url.pathname === '/api/mobile-sync/catalog' || url.pathname === '/voice-api/mobile-sync/catalog')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res,200,mobileSyncManager.catalog({query:url.searchParams.get('query')||'',limit:url.searchParams.get('limit')||1000})); }
    catch(error){return reply(res,500,{error:'catalogue de synchronisation indisponible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/mobile-sync' || url.pathname === '/voice-api/mobile-sync')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res,200,mobileSyncManager.state()); }
    catch(error){return reply(res,500,{error:'sélection hors ligne indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/mobile-sync' || url.pathname === '/voice-api/mobile-sync')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try { return reply(res,200,mobileSyncManager.update(await readJson(req))); }
    catch(error){return reply(res,400,{success:false,error:'sélection refusée ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/scientific-review-queue' || url.pathname === '/voice-api/scientific-review-queue')) {
    try { return reply(res,200,buildScientificReviewQueue({podcastProvider:()=>podcastManager.list()})); }
    catch(error){return reply(res,500,{error:'file scientifique indisponible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/affirmations' || url.pathname === '/affirmations.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'affirmations.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/claims' || url.pathname === '/voice-api/claims')) {
    try { return reply(res,200,getClaimRegistryState({status:url.searchParams.get('status')||'',state:url.searchParams.get('state')||'',hypothesis:url.searchParams.get('hypothesis')||'',chapter:url.searchParams.get('chapter')||'',query:url.searchParams.get('query')||'',includeArchive:url.searchParams.get('archive')==='1'})); }
    catch(error){return reply(res,500,{error:'registre indisponible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/claims/detail' || url.pathname === '/voice-api/claims/detail')) {
    try { return reply(res,200,getClaimDetail(url.searchParams.get('id'))); }
    catch(error){return reply(res,404,{error:'affirmation introuvable ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/claims/candidates' || url.pathname === '/voice-api/claims/candidates')) {
    try { return reply(res,200,{success:true,...await generateClaimCandidates(await readJson(req),{chat:claimCandidateChat})}); }
    catch(error){return reply(res,400,{success:false,error:'suggestions indisponibles ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/claims' || url.pathname === '/voice-api/claims')) {
    try { return reply(res,201,{success:true,claim:createClaim(await readJson(req))}); }
    catch(error){return reply(res,400,{success:false,error:'affirmation refusée ('+error.message+')'});}
  }
  if (req.method === 'PUT' && (url.pathname === '/api/claims' || url.pathname === '/voice-api/claims')) {
    try { return reply(res,200,{success:true,claim:updateClaim(await readJson(req))}); }
    catch(error){return reply(res,400,{success:false,error:'mise à jour refusée ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/claims/archive' || url.pathname === '/voice-api/claims/archive')) {
    try { return reply(res,200,archiveClaim(await readJson(req))); }
    catch(error){return reply(res,400,{success:false,error:'archivage refusé ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/claims/restore' || url.pathname === '/voice-api/claims/restore')) {
    try { return reply(res,200,restoreClaim(await readJson(req))); }
    catch(error){return reply(res,400,{success:false,error:'restauration refusée ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/qualite' || url.pathname === '/qualite.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'qualite.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/qualite.js') { res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'qualite.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/qualite.css') { res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'qualite.css')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/api/quality-center' || url.pathname === '/voice-api/quality-center')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,await buildQualityCenterState({reviewProvider:()=>buildScientificReviewQueue({podcastProvider:()=>podcastManager.list()})}));}catch(error){return reply(res,500,{error:'centre de qualité indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/quality-center/action' || url.pathname === '/voice-api/quality-center/action')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req);if(input.action==='queue_reports'){const result=queuePendingReports({limit:3});return reply(res,200,{success:true,result,message:'Rapports documentaires relancés localement.'})}if(input.action==='queue_rag'){const result=queuePendingRagIndexes({limit:2});return reply(res,200,{success:true,result,message:'Indexation documentaire relancée localement.'})}return reply(res,400,{success:false,error:'action non autorisée'});}catch(error){return reply(res,400,{success:false,error:'relance impossible ('+error.message+')'});}
  }  if (req.method === 'GET' && (url.pathname === '/controle' || url.pathname === '/controle.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'controle.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/control-center' || url.pathname === '/voice-api/control-center')) {
    try { return reply(res, 200, await buildControlCenterState()); }
    catch (error) { return reply(res, 500, {error:'centre de contrôle indisponible ('+error.message+')'}); }
  }
  // Redemarrage declenche depuis le centre de controle. La reponse part
  // avant l'arret : le module differe le declenchement.
  if (req.method === 'POST' && (url.pathname === '/api/control-center/restart' || url.pathname === '/voice-api/control-center/restart')) {
    try { return reply(res, 202, {success:true, ...gatewayRestart.request(await readJson(req))}); }
    catch (error) { return reply(res, 400, {success:false, error:'redémarrage refusé ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/ecriture' || url.pathname === '/writing-studio' || url.pathname === '/ecriture.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'ecriture.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/manuscrit' || url.pathname === '/manuscrit.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'manuscrit.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/thesis-outline/content' || url.pathname === '/voice-api/thesis-outline/content')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try {
      const origin = String(url.searchParams.get('origin') || '');
      const rawId = String(url.searchParams.get('id') || '');
      if (origin === 'MANUSCRIPT') {
        const id = rawId.replace(/^manuscript:/, '');
        const chapter = getManuscriptChapter(id);
        return reply(res, 200, {origin, title:chapter.title, status:'MANUSCRIPT', words:chapter.words || 0, content:chapter.content || '', href:'/manuscrit?chapter=' + encodeURIComponent(id)});
      }
      if (origin !== 'MIRROR_PLAN') throw new Error('origine non lisible');
      const projects = listLongProjects();
      const active = projects.projects?.find(item => item.status === 'RUNNING') || projects.projects?.[0];
      if (!active) throw new Error('aucun projet Miroir');
      const project = getLongProject(active.id);
      const id = rawId.replace(/^mirror:/, '');
      let sectionIndex = 0;
      let unitIndex = 0;
      let match = id.match(/^section-(\d+)$/);
      if (match) sectionIndex = Number(match[1]);
      else {
        match = id.match(/^(?:unit-)?(\d+)[.-](\d+)/);
        if (match) { sectionIndex = Number(match[1]); unitIndex = Number(match[2]); }
      }
      const section = project.sections?.find(item => Number(item.index) === sectionIndex);
      if (!section) throw new Error('partie Miroir introuvable');
      let content = '';
      let title = section.title;
      let status = section.status;
      let words = section.actual_words || 0;
      if (unitIndex) {
        const unit = section.subsections?.find(item => Number(item.index) === unitIndex);
        if (!unit) throw new Error('sous-partie Miroir introuvable');
        title = unit.title; status = unit.status; words = unit.actual_words || 0;
        if (unit.child_run_id) {
          const run = getDoctoralSandboxRun(unit.child_run_id);
          content = run?.writing?.draft_markdown || run?.writing?.draft || run?.partial_writing?.sections?.map(item => item.draft_markdown || '').join('\n\n') || '';
        }
      } else {
        content = section.resume_context || '';
        if (!content) {
          for (const unit of section.subsections || []) {
            if (!unit.child_run_id) continue;
            const run = getDoctoralSandboxRun(unit.child_run_id);
            content += '\n\n' + (run?.writing?.draft_markdown || run?.writing?.draft || '');
          }
        }
      }
      return reply(res, 200, {origin, title, status, words, content:content.trim(), href:'/labo-doctoral', warning:'Brouillon expérimental isolé : ne fait pas partie du manuscrit réel.'});
    } catch (error) {
      return reply(res, 404, {error:'texte indisponible (' + error.message + ')'});
    }
  }
  if (req.method === 'GET' && (url.pathname === '/api/thesis-outline' || url.pathname === '/voice-api/thesis-outline')) { if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{const manuscript=getManuscriptState(),projects=listLongProjects(),active=projects.projects?.find(item=>item.status==='RUNNING')||projects.projects?.[0],mirrorOutline=active?getLongProjectOutline(active.id):null;return reply(res,200,thesisOutlineStudio.build({manuscript,projects,mirrorOutline,coverage:getManuscriptCoverageState(),claims:getClaimRegistryState()}))}catch(error){return reply(res,500,{error:'plan indisponible ('+error.message+')'})} }
  if (req.method === 'POST' && (url.pathname === '/api/thesis-outline' || url.pathname === '/voice-api/thesis-outline')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{thesisOutlineStudio.mutate(await readJson(req));const manuscript=getManuscriptState(),projects=listLongProjects(),active=projects.projects?.find(item=>item.status==='RUNNING')||projects.projects?.[0],mirrorOutline=active?getLongProjectOutline(active.id):null;return reply(res,200,{success:true,state:thesisOutlineStudio.build({manuscript,projects,mirrorOutline,coverage:getManuscriptCoverageState(),claims:getClaimRegistryState()})})}catch(error){return reply(res,400,{success:false,error:'modification refusée ('+error.message+')'})} }
  if (req.method === 'GET' && (url.pathname === '/api/manuscript' || url.pathname === '/voice-api/manuscript')) {
    try { return reply(res, 200, getManuscriptState()); }
    catch (error) { return reply(res, 500, {error: 'manuscrit indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/manuscript/chapter' || url.pathname === '/voice-api/manuscript/chapter')) {
    try { return reply(res, 200, getManuscriptChapter(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 404, {error: 'chapitre indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'PUT' && (url.pathname === '/api/manuscript/chapter' || url.pathname === '/voice-api/manuscript/chapter')) {
    try { return reply(res, 200, saveManuscriptChapter(await readJson(req))); }
    catch (error) { return reply(res, 400, {error: 'sauvegarde refusée (' + error.message + ')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/manuscript/render' || url.pathname === '/voice-api/manuscript/render')) {
    try { const input = await readJson(req); return reply(res, 200, renderManuscript(String(input.format || 'html'))); }
    catch (error) { return reply(res, 500, {error: 'export impossible (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/manuscript/output' || url.pathname === '/voice-api/manuscript/output')) {
    try {
      const target = resolveManuscriptOutput(url.searchParams.get('name'));
      const stat = fs.statSync(target); const extension = path.extname(target).toLowerCase();
      const type = extension === '.html' ? 'text/html; charset=utf-8' : extension === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/octet-stream';
      res.writeHead(200, {'content-type':type, 'content-length':stat.size, 'content-disposition':(extension === '.html' ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(path.basename(target)), 'cache-control':'private, no-store'});
      return fs.createReadStream(target).pipe(res);
    } catch (error) { return reply(res, 404, {error:'sortie indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/rapport' || url.pathname === '/rapport.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'rapport.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/panier-redaction' || url.pathname === '/panier-redaction.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'panier-redaction.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/couverture-these' || url.pathname === '/couverture-these.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'couverture-these.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/manuscript-coverage' || url.pathname === '/voice-api/manuscript-coverage')) {
    try { return reply(res, 200, getManuscriptCoverageState()); }
    catch (error) { return reply(res, 500, {error:'cartographie indisponible ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/manuscript-suggestions' || url.pathname === '/voice-api/manuscript-suggestions')) {
    try { return reply(res, 200, getCoverageSuggestions()); }
    catch (error) { return reply(res, 500, {error:'suggestions indisponibles ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/manuscript-suggestions/accept' || url.pathname === '/voice-api/manuscript-suggestions/accept')) {
    try { return reply(res, 201, acceptCoverageSuggestion(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'ajout au pilotage refusé ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/manuscript-suggestions/dismiss' || url.pathname === '/voice-api/manuscript-suggestions/dismiss')) {
    try { return reply(res, 200, dismissCoverageSuggestion(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'masquage refusé ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/manuscript-basket' || url.pathname === '/voice-api/manuscript-basket')) {
    try { return reply(res, 200, getManuscriptBasketState()); }
    catch (error) { return reply(res, 500, {error:'panier indisponible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/manuscript-basket/proposal' || url.pathname === '/voice-api/manuscript-basket/proposal')) {
    try { return reply(res, 200, await createManuscriptProposal(await readJson(req))); }
    catch (error) { return reply(res, /obligatoire|introuvable|refusé|changé/.test(error.message)?400:503, {error:'proposition impossible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/manuscript-basket/insert' || url.pathname === '/voice-api/manuscript-basket/insert')) {
    try { return reply(res, 200, insertManuscriptProposal(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'insertion refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/manuscript-basket/undo' || url.pathname === '/voice-api/manuscript-basket/undo')) {
    try { return reply(res, 200, undoManuscriptInsertion(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'annulation refusée ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/lecteur-document' || url.pathname === '/lecteur-document.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'lecteur-document.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/atelier-preuves' || url.pathname === '/atelier-preuves.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'atelier-preuves.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/evidence-workshop' || url.pathname === '/voice-api/evidence-workshop')) {
    try { return reply(res, 200, getEvidenceWorkshopState()); }
    catch (error) { return reply(res, 500, {error:`atelier indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/evidence-workshop/candidates' || url.pathname === '/voice-api/evidence-workshop/candidates')) {
    try { return reply(res, 200, listEvidenceCandidates({limit:url.searchParams.get('limit')||160})); }
    catch (error) { return reply(res, 500, {error:`passages indisponibles (${error.message})`}); }
  }
  // Hypotheses lues dans le projet de recherche V4, pour l'atelier de preuves.
  if (req.method === 'GET' && (url.pathname === '/api/thesis-hypotheses' || url.pathname === '/voice-api/thesis-hypotheses')) {
    try { return reply(res, 200, thesisHypotheses.read()); }
    catch (error) { return reply(res, 500, {error:'hypothèses indisponibles ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/evidence-workshop/decision' || url.pathname === '/voice-api/evidence-workshop/decision')) {
    try { return reply(res, 200, saveEvidenceDecision(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:`validation refusée (${error.message})`}); }
  }
  // Traduction de confort d'un passage : ne persiste rien, jamais citable.
  if (req.method === 'POST' && (url.pathname === '/api/passage-translation' || url.pathname === '/voice-api/passage-translation')) {
    try { return reply(res, 200, await passageTranslator.translate(await readJson(req))); }
    catch (error) { return reply(res, 503, {error:`traduction indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/evidence-workshop/manuscript' || url.pathname === '/voice-api/evidence-workshop/manuscript')) {
    try { return reply(res, 200, prepareEvidenceForManuscript(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:`préparation refusée (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/archives' || url.pathname === '/archives.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'archives.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/bibliotheque' || url.pathname === '/bibliotheque.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'bibliotheque.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/zotero' || url.pathname === '/zotero.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'zotero.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/pilotage' || url.pathname === '/pilotage.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'pilotage.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/apprentissage' || url.pathname === '/apprentissage.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'apprentissage.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/learning' || url.pathname === '/voice-api/learning')) {
    try { return reply(res, 200, getLearningState()); } catch (error) { return reply(res, 500, {error: 'apprentissage indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/learning/concept' || url.pathname === '/voice-api/learning/concept')) {
    try { return reply(res, 201, upsertLearningConcept(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'fiche refusée (' + error.message + ')'}); }
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/learning/review' || url.pathname === '/voice-api/learning/review')) {
    try { return reply(res, 200, recordLearningReview(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'révision refusée (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/pilotage' || url.pathname === '/voice-api/pilotage')) {
    try { return reply(res, 200, getPilotageState()); }
    catch (error) { return reply(res, 500, {error: `pilotage indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/pilotage/article' || url.pathname === '/voice-api/pilotage/article')) {
    try { return reply(res, 201, addArticles(await readJson(req), 'manual_user')); }
    catch (error) { return reply(res, 400, {error: `article refuse (${error.message})`}); }
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/pilotage/article' || url.pathname === '/voice-api/pilotage/article')) {
    try { return reply(res, 200, updateArticle(await readJson(req))); }
    catch (error) { return reply(res, 400, {error: `mise a jour refusee (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/pilotage/task' || url.pathname === '/voice-api/pilotage/task')) {
    try { return reply(res, 201, createTask(await readJson(req))); }
    catch (error) { return reply(res, 400, {error: `tache refusee (${error.message})`}); }
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/pilotage/task' || url.pathname === '/voice-api/pilotage/task')) {
    try { return reply(res, 200, updateTask(await readJson(req))); }
    catch (error) { return reply(res, 400, {error: `mise a jour refusee (${error.message})`}); }
  }
  if (req.method === 'POST' && url.pathname === '/api/watch/intake') {
    try {
      const body = await readJson(req); const articles = Array.isArray(body.articles) ? body.articles : (Array.isArray(body) ? body : []);
      const pilotage = addArticles(articles, 'weekly_watch');
      const relevant = articles.filter(article => article && typeof article === 'object' && (article.title || article.doi || article.url));
      const library = relevant.length ? upsertLibraryReferences(relevant, {origin:'weekly_watch'}) : {success:true,added:0,updated:0,ignored:0};
      const acquisition = await acquireWatchDocuments(relevant);
      const acquiredItems = acquisition.items.map(item => ({
        ...item,
        library_id:item.downloaded && item.path ? libraryIdForPath(item.path) : '',
        local_path:item.downloaded ? item.path : ''
      }));
      const pilotageAcquisition = applyArticleAcquisitions(acquiredItems);
      if (acquiredItems.length) upsertLibraryReferences(acquiredItems, {origin:'weekly_watch'});
      if (acquisition.downloaded) {
        queuePendingReports();
        queuePendingRagIndexes();
      }
      return reply(res, 200, {
        ...pilotage,
        library_references:library,
        acquisitions:{...acquisition,items:acquiredItems},
        pilotage_acquisition:pilotageAcquisition,
        policy:{open_access_direct_pdf_only:true,paywall_bypass:false,human_validation_required:true}
      });
    }
    catch (error) { return reply(res, 400, {error: `veille refusee (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/planning-hebdomadaire' || url.pathname === '/planning-hebdomadaire.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'planning-hebdomadaire.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/seance-doctorale' || url.pathname === '/seance-doctorale.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'seance-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/bilan-hebdomadaire' || url.pathname === '/bilan-hebdomadaire.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'bilan-hebdomadaire.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/rappels-doctoraux' || url.pathname === '/rappels-doctoraux.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'rappels-doctoraux.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/agenda-doctoral' || url.pathname === '/agenda-doctoral.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'agenda-doctoral.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/weekly-plan' || url.pathname === '/voice-api/weekly-plan')) {
    try { return reply(res, 200, getWeeklyPlanState()); }
    catch (error) { return reply(res, 500, {error:'planning indisponible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/weekly-plan/generate' || url.pathname === '/voice-api/weekly-plan/generate')) {
    try { return reply(res, 201, generateWeeklyPlan(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'génération refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/weekly-plan/approve' || url.pathname === '/voice-api/weekly-plan/approve')) {
    try { return reply(res, 200, approveWeeklyPlan(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'validation refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/weekly-plan/complete' || url.pathname === '/voice-api/weekly-plan/complete')) {
    try { return reply(res, 200, completeWeeklySession(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'mise à jour refusée ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/guided-session' || url.pathname === '/voice-api/guided-session')) {
    try { return reply(res, 200, getGuidedSessionState({plan_id:url.searchParams.get('plan'),session_id:url.searchParams.get('session')})); }
    catch (error) { return reply(res, 500, {error:'séance guidée indisponible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/guided-session/start' || url.pathname === '/voice-api/guided-session/start')) {
    try { return reply(res, 201, startGuidedSession(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'démarrage refusé ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/guided-session/save' || url.pathname === '/voice-api/guided-session/save')) {
    try { return reply(res, 200, saveGuidedSession(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'enregistrement refusé ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/guided-session/finish' || url.pathname === '/voice-api/guided-session/finish')) {
    try { return reply(res, 200, finishGuidedSession(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'clôture refusée ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/weekly-review' || url.pathname === '/voice-api/weekly-review')) {
    try { return reply(res, 200, getWeeklyReviewState()); }
    catch (error) { return reply(res, 500, {error:'bilan indisponible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/weekly-review/generate' || url.pathname === '/voice-api/weekly-review/generate')) {
    try { return reply(res, 201, generateWeeklyReview(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'génération refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/weekly-review/save' || url.pathname === '/voice-api/weekly-review/save')) {
    try { return reply(res, 200, saveWeeklyReview(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'enregistrement refusé ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/weekly-review/approve' || url.pathname === '/voice-api/weekly-review/approve')) {
    try { return reply(res, 200, approveWeeklyReview(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'validation refusée ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-reminders' || url.pathname === '/voice-api/doctoral-reminders')) {
    try { return reply(res, 200, getDoctoralReminderState()); }
    catch (error) { return reply(res, 500, {error:'rappels indisponibles ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-reminders/settings' || url.pathname === '/voice-api/doctoral-reminders/settings')) {
    try { return reply(res, 200, updateDoctoralReminderSettings(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'réglages refusés ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-calendar' || url.pathname === '/voice-api/doctoral-calendar')) {
    try { return reply(res, 200, getDoctoralCalendarState()); }
    catch (error) { return reply(res, 500, {error:'agenda indisponible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-calendar/prepare' || url.pathname === '/voice-api/doctoral-calendar/prepare')) {
    try { return reply(res, 201, prepareDoctoralCalendar(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'préparation refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-calendar/event' || url.pathname === '/voice-api/doctoral-calendar/event')) {
    try { return reply(res, 200, markDoctoralCalendarEvent(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:'mise à jour refusée ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-calendar/download' || url.pathname === '/voice-api/doctoral-calendar/download')) {
    try { const item=resolveDoctoralCalendarExport(url.searchParams.get('id'));res.writeHead(200,{'content-type':'text/calendar; charset=utf-8','content-disposition':`attachment; filename*=UTF-8''${encodeURIComponent(item.file_name)}`,'cache-control':'no-store'});return fs.createReadStream(item.path).pipe(res); }
    catch (error) { return reply(res, 404, {error:'fichier indisponible ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/reference' || url.pathname === '/voice-api/library/reference')) {
    try { const body = await readJson(req); return reply(res, 200, upsertLibraryReferences(body.references || body.articles || body, {origin:body.origin || 'manual'})); }
    catch (error) { return reply(res, 400, {error: `référence refusée (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/archives' || url.pathname === '/voice-api/archives')) {
    try { return reply(res, 200, listArchives({project: url.searchParams.get('project') || 'all', limit: url.searchParams.get('limit') || 150})); }
    catch (error) { return reply(res, 500, {error: `archives indisponibles (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/conversations' || url.pathname === '/voice-api/conversations')) {
    try {
      const project = safeConversationProject(url.searchParams.get('project'));
      const sessionId = nativeSessionFor(project, url.searchParams.get('session'));
      const turns = Math.max(1, Math.min(40, Number(url.searchParams.get('turns') || 20)));
      const messages = nativeConversationMemory.recentMessages({
        project,
        userId:'owner',
        sessionId,
        turns
      });
      return reply(res, 200, {
        success:true,
        project,
        session_id:sessionId,
        messages,
        isolation:'project'
      });
    } catch (error) {
      return reply(res, 500, {error:'mémoire native indisponible (' + error.message + ')'});
    }
  }
  if (req.method === 'GET' && (url.pathname === '/api/memory/long-term' || url.pathname === '/voice-api/memory/long-term')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès mémoire refusé'});
    try { return reply(res, 200, longTermMemory.list(safeConversationProject(url.searchParams.get('project')), {includeTrash:url.searchParams.get('trash') === '1'})); }
    catch (error) { return reply(res, 400, {error:`mémoire indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/memory/long-term' || url.pathname === '/voice-api/memory/long-term')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès mémoire refusé'});
    try { const input=await readJson(req); return reply(res, 201, longTermMemory.remember({...input,project:safeConversationProject(input.project)})); }
    catch (error) { return reply(res, 400, {success:false,error:`souvenir refusé (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/memory/long-term/update' || url.pathname === '/voice-api/memory/long-term/update')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès mémoire refusé'});
    try { const input=await readJson(req); return reply(res, 200, longTermMemory.update({...input,project:safeConversationProject(input.project)})); }
    catch (error) { return reply(res, 400, {success:false,error:`modification refusée (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/memory/long-term/forget' || url.pathname === '/voice-api/memory/long-term/forget')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès mémoire refusé'});
    try { const input=await readJson(req); return reply(res, 200, longTermMemory.forget({...input,project:safeConversationProject(input.project)})); }
    catch (error) { return reply(res, 400, {success:false,error:`suppression refusée (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/memory/long-term/restore' || url.pathname === '/voice-api/memory/long-term/restore')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès mémoire refusé'});
    try { const input=await readJson(req); return reply(res, 200, longTermMemory.restore({...input,project:safeConversationProject(input.project)})); }
    catch (error) { return reply(res, 400, {success:false,error:`restauration impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/conversations/new' || url.pathname === '/voice-api/conversations/new')) {
    try {
      const input = await readJson(req);
      const project = safeConversationProject(input.project);
      const sessionId = nativeSessionFor(project, '', true);
      return reply(res, 201, {
        success:true,
        project,
        session_id:sessionId,
        messages:[],
        previous_conversation_archived:true
      });
    } catch (error) {
      return reply(res, 400, {error:'nouvelle conversation refusée (' + error.message + ')'});
    }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/classify' || url.pathname === '/voice-api/library/classify')) {
    try {
      const input = await readJson(req); const resolved=resolveLibraryFile(input.id);
      const classification=classifyLibraryDocument(input);
      let reading_sync=null;
      if (classification.section === 'reading') {
        const file=listLibrary().files.find(item=>item.id===input.id);
        const article={
          title:file?.name || resolved.name, doi:file?.doi || '', url:file?.external_url || '',
          source_type:'library_document', source_origin:'library', evidence_status:file?.status || 'UNVERIFIED',
          access_status:file?.access_status || 'metadata_only', priority:classification.priority || 'medium',
          thesis_interest:file?.thesis_interest || '', linked_hypotheses:file?.linked_hypotheses || [],
          linked_concepts:file?.linked_concepts || [], tags:file?.tags || []
        };
        const added=addArticles(article,'library');
        const acquired=applyArticleAcquisitions([{
          key:articleKeyFor(article),downloaded:true,path:resolved.fullPath,library_id:input.id,
          access_status:article.access_status,priority:article.priority,download_status:'available',
          download_note:'Document local ajouté à la liste de lecture depuis la bibliothèque.'
        }]);
        reading_sync={success:true,added,acquired};
      }
      return reply(res, 200, {...classification,reading_sync});
    } catch (error) { return reply(res, 400, {error: `classement refuse (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library' || url.pathname === '/voice-api/library')) {
    try { return reply(res, 200, listLibrary()); }
    catch (error) { return reply(res, 500, {error: `bibliothèque indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/version' || url.pathname === '/voice-api/version')) {
    try { return reply(res, 200, {success:true, ...readSystemVersion()}); }
    catch (error) { return reply(res, 500, {success:false, error:'version AIOS indisponible (' + error.message + ')'}); }
  }
  if (await handleZoteroHttpRoute({req, res, url})) return;
  if (req.method === 'GET' && (url.pathname === '/api/library/rag-status' || url.pathname === '/voice-api/library/rag-status')) {
    try { return reply(res, 200, getLibraryRagStatus()); }
    catch (error) { return reply(res, 500, {error:`index RAG indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/analyze' || url.pathname === '/voice-api/library/analyze')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    try {
      const input=await readJson(req); const document=resolveLibraryFile(input.id);
      const request=requestDocumentReport(document.fullPath); const queue=queuePendingReports({limit:1});
      return reply(res,202,{success:true,request,queue,message:request.running?'Analyse déjà en cours.':queue.launched?'Analyse documentaire lancée.':'Analyse placée dans la file sécurisée.'});
    } catch(error){return reply(res,400,{success:false,error:'analyse impossible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/report' || url.pathname === '/voice-api/library/report')) {
    try {
      const report = getDocumentReport(url.searchParams.get('id'));
      report.source_library_id = libraryIdForPath(report.source?.path || '');
      return reply(res, 200, report);
    } catch (error) { return reply(res, 404, {error: 'rapport indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/report/human-verify' || url.pathname === '/voice-api/library/report/human-verify')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try { const input=await readJson(req); return reply(res,200,{success:true,report:setHumanDocumentVerification(input.id,input)}); }
    catch(error){return reply(res,400,{success:false,error:error.message});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/connectors' || url.pathname === '/voice-api/connectors')) {
    try { return reply(res, 200, JSON.parse(fs.readFileSync(CONNECTOR_POLICY, 'utf8'))); }
    catch (error) { return reply(res, 500, {error: `politique des connecteurs indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/view' || url.pathname === '/voice-api/library/view')) {
    try {
      const document = resolveLibraryFile(url.searchParams.get('id'));
      const stat = fs.statSync(document.fullPath);
      const extension = path.extname(document.name).toLowerCase();
      const types = {'.pdf':'application/pdf','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8','.html':'text/html; charset=utf-8','.htm':'text/html; charset=utf-8'};
      res.writeHead(200, {
        'content-type': types[extension] || 'application/octet-stream', 'content-length': stat.size,
        'content-disposition': "inline; filename*=UTF-8''" + encodeURIComponent(document.name),
        'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store'
      });
      return fs.createReadStream(document.fullPath).pipe(res);
    } catch (error) { return reply(res, 404, {error: error.message}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/file' || url.pathname === '/voice-api/library/file')) {
    try {
      const document = resolveLibraryFile(url.searchParams.get('id'));
      const stat = fs.statSync(document.fullPath);
      res.writeHead(200, {
        'content-type': 'application/octet-stream', 'content-length': stat.size,
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`,
        'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store'
      });
      return fs.createReadStream(document.fullPath).pipe(res);
    } catch (error) { return reply(res, 404, {error: error.message}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/reference-upload' || url.pathname === '/voice-api/library/reference-upload')) {
    try {
      const bytes=await readBinary(req,50*1024*1024);
      const result=attachLibraryReferenceUpload({referenceId:String(req.headers['x-reference-id']||''),bytes,filename:decodeURIComponent(String(req.headers['x-file-name']||'')),confirmation:String(req.headers['x-confidentiality-confirmation']||'')});
      const queue=queuePendingReports({limit:1});
      return reply(res,201,{success:true,...result,queue,message:result.deduplicated?'Référence rattachée au fichier existant, sans doublon.':'PDF rattaché à la référence et placé en analyse.'});
    } catch(error){return reply(res,400,{success:false,error:error.message});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/upload' || url.pathname === '/voice-api/library/upload')) {
    try {
      const bytes = await readBinary(req, 50 * 1024 * 1024);
      const filename = decodeURIComponent(String(req.headers['x-file-name'] || ''));
      const result = storeLibraryUpload({
        bytes, filename, project: String(req.headers['x-library-project'] || 'personnel'),
        confirmation: String(req.headers['x-confidentiality-confirmation'] || ''),
        documentRole: String(req.headers['x-document-role'] || 'auto')
      });
      const queue = queuePendingReports({limit:2}); const rag_queue = queuePendingRagIndexes({limit:1});
      return reply(res, 201, {success: true, document: result, queue, rag_queue,
        message: 'Document déposé. Rapport puis indexation RAG automatiques; statut UNVERIFIED jusqu’au contrôle.'});
    } catch (error) { return reply(res, 400, {success: false, error: error.message}); }
  }
  if (req.method === 'GET' && (url.pathname === '/acces' || url.pathname === '/acces.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(EXTERNAL_ACCESS_PAGE).pipe(res);
  }
  if (req.method === 'POST' && (url.pathname === '/api/transcribe' || url.pathname === '/voice-api/transcribe')) {
    try {
      const audio = await readBinary(req);
      if (!audio.length) return reply(res, 400, {error: 'audio absent'});
      const language = req.headers['x-language'] === 'en' ? 'en' : 'fr';
      const response = await fetch('http://127.0.0.1:8788/transcribe', {method: 'POST', headers: {'content-type': req.headers['content-type'] || 'audio/webm', 'x-language': language, 'content-length': String(audio.length)}, body: audio});
      const body = await response.json();
      if (!response.ok) return reply(res, response.status, body);
      return reply(res, 200, body);
    } catch (error) { return reply(res, 503, {error: `transcription locale indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/speech' || url.pathname === '/voice-api/speech')) {
    try {
      const input = await readJson(req);
      const text = String(input.text || '').replace(/https?:\/\/\S+/g, '').replace(/[`*_#>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2800);
      if (!text) return reply(res, 400, {error: 'texte vocal absent'});
      const voice = input.project === 'anglais' ? 'en-GB-SoniaNeural' : 'fr-FR-RemyMultilingualNeural';
      const response = await fetch(TTS_ENDPOINT, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer aios-local-tts'}, body: JSON.stringify({model: 'tts-1', voice, input: text, response_format: 'mp3'})});
      if (!response.ok) throw new Error(`TTS HTTP ${response.status}`);
      const audio = Buffer.from(await response.arrayBuffer());
      res.writeHead(200, {'content-type': 'audio/mpeg', 'content-length': audio.length, 'cache-control': 'no-store'}); return res.end(audio);
    } catch (error) { return reply(res, 503, {error: `synthèse vocale indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/writing/rewrite' || url.pathname === '/voice-api/writing/rewrite')) {
    try {
      const input = await readJson(req);
      const result = await rewriteText(input, {endpoint: OLLAMA, model: WRITING_MODEL, timeoutMs: 240000});
      return reply(res, 200, result);
    } catch (error) {
      const badInput = /texte absent|texte trop long|classification|validation finale/.test(String(error.message || ''));
      return reply(res, badInput ? 400 : 503, {error: `Studio d&rsquo;écriture indisponible (${error.message})`});
    }
  }
  const voiceApiPath = url.pathname.replace(/^\/voice-api\//, '/api/');
  if (req.method === 'POST' && (voiceApiPath === '/api/chat' || voiceApiPath === '/api/analyze-screen' || voiceApiPath === '/api/jarvis')) {
    try {
      const input = await readJson(req); const project = safeConversationProject(input.project);
      const nativeClient = input.client === 'native-app';
      const nativeSessionId = nativeClient ? nativeSessionFor(project, input.session_id) : null;
      const image = voiceApiPath === '/api/analyze-screen' ? String(input.image || '').replace(/^data:image\/\w+;base64,/, '') : null;
      if (voiceApiPath === '/api/analyze-screen' && !image) return reply(res, 400, {error: 'capture absente'});
      const messages = Array.isArray(input.messages) ? input.messages : [];
      let contextualMemory=String(input.memory_context||'').slice(0,6000);
      if(project==='these'&&input.claim_id){
        try {
          const {claim}=getClaimDetail(String(input.claim_id).slice(0,200));
          const sources=[
            ...(claim.evidence||[]).map(item=>`PREUVE ${item.source?.passage_status||'UNVERIFIED'} · ${item.citation_draft||item.source?.title||item.id}`),
            ...(claim.counter_evidence||[]).map(item=>`CONTRE-PREUVE ${item.source?.passage_status||'UNVERIFIED'} · ${item.citation_draft||item.source?.title||item.id}`)
          ];
          contextualMemory=`Fiche du registre des affirmations, validée comme fiche de travail mais non probatoire en elle-même :\nAffirmation : ${claim.statement}\nStatut : ${claim.status}\nNature : ${claim.kind_label}\nRaisonnement : ${claim.rationale||'non renseigné'}\n${sources.join('\n')}`.slice(0,6000);
        } catch {}
      }
      const answer = await localChat(messages, project, image, voiceApiPath === '/api/jarvis', contextualMemory, input.learner_profile || {});
      try { archiveTurn(project, messages.at(-1)?.content, answer, input.learner_profile || {}); }
      catch (archiveError) { console.error(`Archive conversation indisponible : ${archiveError.message}`); }
      if (voiceApiPath === '/api/jarvis') {
        try { await mirrorTelegramTurn(project, messages.at(-1)?.content, answer); }
        catch (mirrorError) { console.error(`Miroir Telegram indisponible : ${mirrorError.message}`); }
      }
      if (nativeClient && nativeSessionId) {
        try {
          nativeConversationMemory.appendTurn({
            project,
            userId:'owner',
            sessionId:nativeSessionId,
            user:messages.at(-1)?.content,
            assistant:answer,
            inputType:input.input_type
          });
        } catch (memoryError) {
          console.error('Mémoire native indisponible : ' + memoryError.message);
        }
      }
      return reply(res, 200, {
        answer,
        model:conversationModelFor(project, Boolean(image)),
        session_id:nativeSessionId
      });
    } catch (error) { return reply(res, 503, {error: `UNVERIFIED — moteur local indisponible (${error.message}).`}); }
  }
  reply(res, 404, {error: 'introuvable'});
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`AIOS Voice Console : http://127.0.0.1:${PORT}`);
  startDocumentReportWatcher();
  startDoctoralSandboxAutomation({chat:doctoralAnalysisChat,endpoint:OLLAMA});
  startLongProjectAutomation({sandboxDependencies:{chat:doctoralAnalysisChat,endpoint:OLLAMA}});
});
