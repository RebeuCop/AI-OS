import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAgentContext } from './agent-router.mjs';
import { AGENT_CATALOG } from './agent-catalog.mjs';
import { orchestrateThesisTask } from './director-orchestrator.mjs';
import { describeKnowledgeLibraryItem, extendKnowledgeLibrary, getKnowledgeLibraryItem } from './knowledge-library.mjs';
import {libraryIdForPath, listArchives, listLibrary, resolveLibraryFile, storeLibraryUpload, upsertLibraryReferences} from './portal-data.mjs';
import {classifyLibraryDocument} from './library-classification.mjs';
import {getDocumentReport, getLibraryRagStatus, queuePendingRagIndexes, queuePendingReports, startDocumentReportWatcher} from './document-reports.mjs';
import {addArticles, createTask, getPilotageState, updateArticle, updateTask} from './doctoral-pilotage.mjs';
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

const NODE_INSIGHTS = {
  'author:rabardel': {
    status: 'PARTIAL',
    summary: 'Dans le cadre de travail AIOS, Rabardel sert à penser le passage d’un artefact à un instrument effectivement intégré à l’activité. La genèse instrumentale permet de regarder conjointement ce que l’outil fait aux schèmes du sujet (instrumentation) et ce que le sujet fait de l’outil (instrumentalisation).',
    thesis_link: 'Pour la thèse, ce repère soutient H1 sur les schèmes professionnels et les prompts : l’enjeu n’est pas seulement d’observer si l’enseignant utilise une IA, mais comment il transforme la boucle de travail et comment cette boucle transforme ses manières d’agir.',
    caution: 'Synthèse AIOS fondée sur des documents de travail locaux. La référence primaire est identifiée, mais aucun passage de l’ouvrage original de 1995 n’est actuellement indexé : ce résumé ne vaut donc pas validation bibliographique complète.',
    sources: [
      {
        type: 'Référence primaire identifiée',
        citation: 'Rabardel, P. (1995). Les hommes et les technologies : approche cognitive des instruments contemporains. Armand Colin.',
        locator: 'Référence bibliographique présente dans le protocole et l’introduction de travail',
        passage: 'Ouvrage original non indexé dans le RAG scientifique : page et passage à contrôler avant citation.',
        status: 'PARTIAL'
      },
      {
        type: 'Carte de connaissances AIOS',
        citation: 'THESE_KNOWLEDGE_MAP.md — Cadre théorique, cœur de la théorie de l’activité',
        locator: 'Cadre théorique — Cœur',
        passage: 'Rabardel : genèse instrumentale, instrumentation et instrumentalisation.',
        status: 'INFERENCE'
      },
      {
        type: 'Fiche d’appropriation secondaire',
        citation: 'Rezat (2021), fiche 12 — feedback automatisé au prisme de Rabardel et Vergnaud',
        locator: 'fiches_appropriation_lot5.md — Fiche 12',
        passage: 'La fiche relie artefact, instrument, schèmes d’utilisation et feedback automatisé ; les pages 1433 et 1440-1441 y sont signalées, mais doivent être revérifiées dans l’article original.',
        status: 'PARTIAL'
      },
      {
        type: 'Protocole de recherche',
        citation: 'protocole_enquete_questionnaire.md — objectif analytique du module consacré à l’activité instrumentée',
        locator: 'Objectif analytique du protocole',
        passage: 'Mise à l’épreuve de H1 et observation des deux versants de la genèse instrumentale.',
        status: 'INFERENCE'
      }
    ],
    questions: [
      'Quels schèmes professionnels préexistent à l’usage de l’IA ?',
      'Que transforme l’enseignant dans l’outil ou dans sa manière de le solliciter ?',
      'Que transforme l’outil dans les règles d’action, les contrôles et les anticipations ?',
      'Un résultat utilisable correspond-il réellement à une compréhension ou à une maîtrise accrue ?'
    ]
  }
};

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
    {id:'concept:work',label:'Travail enseignant',group:'these',kind:'concept',active:true},
    {id:'concept:professionalism',label:'Professionnalité',group:'these',kind:'concept',active:true},
    {id:'concept:practices',label:'Pratiques et usages',group:'these',kind:'concept',active:true},
    {id:'concept:fears',label:'Peurs et résistances',group:'these',kind:'concept',active:true},
    {id:'concept:genai',label:'IA générative',group:'these',kind:'concept',active:true},
    {id:'question:central',label:'Que devient le métier outillé par l IA ?',group:'these',kind:'question',active:true,description:'Question centrale déclarée dans la carte de connaissances ; formulation encore susceptible d évoluer.'},
    {id:'axis:realwork',label:'Travail réel',group:'these',kind:'axis',active:true,description:'Gestes, routines, schèmes et vérification.'},
    {id:'axis:identity',label:'Identité et frontières du métier',group:'these',kind:'axis',active:true,description:'Responsabilité, délégation et légitimité professionnelles.'},
    {id:'axis:ethics',label:'Éthique ordinaire',group:'these',kind:'axis',active:true,description:'Données, transparence et arbitrages concrets.'},
    {id:'hypothesis:h1',label:'H1 · Schème professionnel et prompt',group:'these',kind:'hypothesis',hypothesis:'h1',active:true,description:'Hypothèse de travail : décrire comment un schème professionnel préexistant peut soutenir l activité outillée.'},
    {id:'hypothesis:h2',label:'H2 · Tensions et surcharge',group:'these',kind:'hypothesis',hypothesis:'h2',active:true,description:'Hypothèse de travail : l appropriation peut révéler des tensions du métier et des réponses privées à des problèmes collectifs.'},
    {id:'hypothesis:h3',label:'H3 · Identité et dilemmes',group:'these',kind:'hypothesis',hypothesis:'h3',active:true,description:'Hypothèse de travail : perturbations identitaires et dilemmes éthiques ordinaires à mettre à l épreuve.'},
    {id:'hypothesis:h4',label:'H4 · Dispositions différenciées',group:'these',kind:'hypothesis',hypothesis:'h4',active:true,description:'Hypothèse de travail non essentialisante sur les différences d appropriation.'},
    {id:'theory:activity',label:'Cœur · Théorie de l activité',group:'these',kind:'theory',active:true},
    {id:'theory:uses',label:'Méso · Sociologie des usages',group:'these',kind:'theory',active:true},
    {id:'theory:satellites',label:'Satellites théoriques',group:'these',kind:'theory',active:true},
    {id:'author:mauss',label:'Mauss',group:'these',kind:'author',active:true},
    {id:'author:vergnaud',label:'Vergnaud · schèmes',group:'these',kind:'author',active:true},
    {id:'author:rabardel',label:'Rabardel · genèse instrumentale',group:'these',kind:'author',active:true},
    {id:'author:clot',label:'Clot · métier empêché',group:'these',kind:'author',active:true},
    {id:'author:abbott',label:'Abbott · juridiction',group:'these',kind:'author',active:true},
    {id:'author:dubar',label:'Dubar · identité',group:'these',kind:'author',active:true},
    {id:'author:lourau',label:'Lourau · institution',group:'these',kind:'author',active:true},
    {id:'concept:artifact-instrument',label:'Artefact → instrument',group:'these',kind:'concept',active:true,description:'Passage d’un objet technique disponible à un instrument inscrit dans une activité et des schèmes d’utilisation.'},
    {id:'concept:instrumentation',label:'Instrumentation',group:'these',kind:'concept',active:true,description:'Versant de la genèse instrumentale qui interroge les effets de l’artefact sur l’activité et les schèmes du sujet.'},
    {id:'concept:instrumentalization',label:'Instrumentalisation',group:'these',kind:'concept',active:true,description:'Versant de la genèse instrumentale qui interroge la manière dont le sujet attribue des fonctions, détourne ou transforme l’artefact.'},
    {id:'data:activity-episodes',label:'Données prévues · épisodes d’activité',group:'these',kind:'data',active:false,description:'Matériau qualitatif prévu par le protocole ; aucune donnée de participant n’est exposée dans ce réseau.'},
    {id:'method:qualitative',label:'Approche qualitative compréhensive',group:'these',kind:'method',active:true},
    {id:'method:interviews',label:'Entretiens par épisodes concrets',group:'these',kind:'method',active:true},
    {id:'method:nonuse',label:'Non-usages',group:'these',kind:'method',active:true},
    {id:'method:logs',label:'Logs rétrospectifs optionnels',group:'these',kind:'method',active:true,description:'Appui rétrospectif uniquement, après anonymisation ; jamais corpus autonome.'},
    {id:'method:questionnaire',label:'Questionnaire de cadrage',group:'these',kind:'method',active:true,description:'Descriptif et auto-sélectionné ; aucune inférence sur la population.'},
    {id:'method:coding',label:'Codage progressif',group:'these',kind:'method',active:true},
    {id:'method:reflexive',label:'Journal réflexif',group:'these',kind:'method',active:true},
    {id:'posture:practitioner',label:'Praticien-chercheur',group:'these',kind:'posture',active:true}
  ];
  const edges = [
    ['director','brain:these'],['director','brain:teaching'],['director','brain:personal'],['director','brain:english'],
    ['director','service:webui'],['director','service:jarvis'],['director','service:telegram'],['brain:these','evidence'],
    ['evidence','rag:work'],['evidence','rag:verified'],['brain:teaching','teetsh'],
    ['brain:these','concept:work'],['concept:work','concept:professionalism'],['concept:work','concept:practices'],
    ['concept:practices','concept:fears'],['concept:genai','concept:practices'],['concept:genai','concept:professionalism'],
    ['brain:these','question:central'],['question:central','axis:realwork'],['question:central','axis:identity'],['question:central','axis:ethics'],
    ['axis:realwork','hypothesis:h1'],['axis:realwork','hypothesis:h2'],['axis:identity','hypothesis:h3'],['axis:identity','hypothesis:h4'],['axis:ethics','hypothesis:h3'],
    ['axis:realwork','theory:activity'],['concept:practices','theory:uses'],['concept:professionalism','theory:satellites'],
    ['theory:activity','author:mauss'],['theory:activity','author:vergnaud'],['theory:activity','author:rabardel'],['theory:activity','author:clot'],
    ['theory:satellites','author:abbott'],['theory:satellites','author:dubar'],['theory:satellites','author:lourau'],
    ['brain:these','method:qualitative'],['method:qualitative','method:interviews'],['method:interviews','method:nonuse'],['method:interviews','method:logs'],
    ['method:qualitative','method:questionnaire'],['method:qualitative','method:coding'],['method:coding','method:reflexive'],['method:qualitative','posture:practitioner']
  ].map(([source,target])=>({source,target,type:'core'}));
  edges.push(
    {source:'author:rabardel',target:'concept:artifact-instrument',type:'conceptualise'},
    {source:'author:rabardel',target:'concept:instrumentation',type:'conceptualise'},
    {source:'author:rabardel',target:'concept:instrumentalization',type:'conceptualise'},
    {source:'author:rabardel',target:'hypothesis:h1',type:'supports'},
    {source:'author:rabardel',target:'author:vergnaud',type:'combines'},
    {source:'author:rabardel',target:'method:interviews',type:'informs'},
    {source:'author:rabardel',target:'data:activity-episodes',type:'informs'},
    {source:'method:interviews',target:'data:activity-episodes',type:'operationalise'},
    {source:'concept:genai',target:'concept:artifact-instrument',type:'operationalise'}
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
        coverageProvider:getManuscriptCoverageState
      }));
    } catch(error) { return reply(res,500,{error:'matrice doctorale indisponible ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/mobile-sync/catalog' || url.pathname === '/voice-api/mobile-sync/catalog')) {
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
  if (req.method === 'GET' && (url.pathname === '/controle' || url.pathname === '/controle.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'controle.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/control-center' || url.pathname === '/voice-api/control-center')) {
    try { return reply(res, 200, await buildControlCenterState()); }
    catch (error) { return reply(res, 500, {error:'centre de contrôle indisponible ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/ecriture' || url.pathname === '/writing-studio' || url.pathname === '/ecriture.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'ecriture.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/manuscrit' || url.pathname === '/manuscrit.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'manuscrit.html')).pipe(res);
  }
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
  if (req.method === 'POST' && (url.pathname === '/api/evidence-workshop/decision' || url.pathname === '/voice-api/evidence-workshop/decision')) {
    try { return reply(res, 200, saveEvidenceDecision(await readJson(req))); }
    catch (error) { return reply(res, 400, {error:`validation refusée (${error.message})`}); }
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
      const protectedReferences = articles.filter(article => article?.access_status === 'university_required' || article?.access_required === true || article?.paywalled === true);
      const library = protectedReferences.length ? upsertLibraryReferences(protectedReferences, {origin:'weekly_watch'}) : {success:true,added:0,updated:0,ignored:0};
      return reply(res, 200, {...pilotage, library_references:library});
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
      const input = await readJson(req); resolveLibraryFile(input.id);
      return reply(res, 200, classifyLibraryDocument(input));
    } catch (error) { return reply(res, 400, {error: `classement refuse (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library' || url.pathname === '/voice-api/library')) {
    try { return reply(res, 200, listLibrary()); }
    catch (error) { return reply(res, 500, {error: `bibliothèque indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/rag-status' || url.pathname === '/voice-api/library/rag-status')) {
    try { return reply(res, 200, getLibraryRagStatus()); }
    catch (error) { return reply(res, 500, {error:`index RAG indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/report' || url.pathname === '/voice-api/library/report')) {
    try {
      const report = getDocumentReport(url.searchParams.get('id'));
      report.source_library_id = libraryIdForPath(report.source?.path || '');
      return reply(res, 200, report);
    } catch (error) { return reply(res, 404, {error: 'rapport indisponible (' + error.message + ')'}); }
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
});
