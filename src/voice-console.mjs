import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAgentContext } from './agent-router.mjs';
import { AGENT_CATALOG } from './agent-catalog.mjs';
import { orchestrateThesisTask } from './director-orchestrator.mjs';
import {routeConversation} from './conversation-director.mjs';
import {listPassagesForSource,retrievePassages,ragContext} from './provenance-rag.mjs';
import { describeKnowledgeLibraryItem, extendKnowledgeLibrary, getKnowledgeLibraryItem } from './knowledge-library.mjs';
import {archiveLibraryDocument, attachLibraryReferenceUpload, libraryIdForPath, listArchives, listLibrary, resolveLibraryFile, storeLibraryUpload, updateLibraryMetadata, upsertLibraryReferences} from './portal-data.mjs';
import {getLibraryMetadataRobotState,runLibraryMetadataRobot,startLibraryMetadataRobot} from './library-metadata-robot.mjs';
import {createUniversityAccessQueue} from './university-access-queue.mjs';
import {classifyLibraryDocument} from './library-classification.mjs';
import {getDocumentAnalysisStatus, getDocumentReport, getLibraryRagStatus, listDocumentAnalysisQueue, listReportEnhancementQueue, pauseDocumentWorkers, queuePendingRagIndexes, queuePendingReportEnhancements, queuePendingReports, requestDocumentReport, requestReportEnhancement, resolveAnnotatedReportPdf, setHumanDocumentVerification, startDocumentReportWatcher} from './document-reports.mjs';
import {addArticles, applyArticleAcquisitions, articleKeyFor, createTask, getPilotageState, updateArticle, updateTask} from './doctoral-pilotage.mjs';
import {acquireWatchDocuments} from './watch-acquisition.mjs';
import {filterWatchIntake} from './watch-scope.mjs';
import {rewriteText, applyWritingStudioRewrite, undoWritingStudioRewrite, listWritingStudioOperations} from './writing-studio.mjs';
import {getManuscriptState, getManuscriptChapter, saveManuscriptChapter, renderManuscript, resolveManuscriptOutput} from './manuscript-studio.mjs';
import {getLearningState, upsertLearningConcept, recordLearningReview, recordDailyCoachSession} from './doctoral-learning.mjs';
import {createDoctoralMastery} from './doctoral-mastery.mjs';
import {createLearningSourceConsolidator} from './learning-source-consolidation.mjs';
import {createThesisRelation, extendThesisLinks, getThesisLinkDetail, getThesisLinkState, updateThesisRelation, upsertThesisEntity} from './thesis-links.mjs';
import {getEvidenceWorkshopState, importCloudReadingCandidate, listEvidenceCandidates, prepareEvidenceForManuscript, saveEvidenceDecision} from './evidence-workshop.mjs';
import {acceptCoverageSuggestion, createManuscriptProposal, dismissCoverageSuggestion, getCoverageSuggestions, getManuscriptBasketState, getManuscriptCoverageState, insertManuscriptProposal, undoManuscriptInsertion} from './manuscript-basket.mjs';
import {approveWeeklyPlan, completeWeeklySession, generateWeeklyPlan, getWeeklyPlanState} from './doctoral-weekly-plan.mjs';
import {finishGuidedSession, getGuidedSessionState, saveGuidedSession, startGuidedSession} from './doctoral-guided-session.mjs';
import {approveWeeklyReview, generateWeeklyReview, getWeeklyReviewState, saveWeeklyReview} from './doctoral-weekly-review.mjs';
import {getDoctoralReminderState, updateDoctoralReminderSettings} from './doctoral-telegram-reminders.mjs';
import {getDoctoralCalendarState, markDoctoralCalendarEvent, prepareDoctoralCalendar, resolveDoctoralCalendarExport} from './doctoral-calendar.mjs';
import {buildControlCenterState,buildLiveSystemMetrics} from './system-control-center.mjs';
import {buildQualityCenterState} from './quality-center.mjs';
import {createTtsRegistry} from './tts-providers.mjs';
import {completeOllamaConversation} from './live-completion.mjs';
import {createLiveActionAgent} from './live-action-agent-v4.mjs';
import {createPodcastManager, PODCAST_DURATIONS, PODCAST_FORMATS, PODCAST_GENERATION_PROFILES, PODCAST_LEVELS} from './thesis-podcast.mjs';
import {createPixelCapsuleManager} from './pixel-capsules.mjs';
import {createDiaporamaManager} from './diaporama.mjs';
import {createDoctoralPrintWorkshop} from './doctoral-print-workshop.mjs';
import {spawn} from 'node:child_process';
import os from 'node:os';
import {createReadingCenter} from './reading-center.mjs';
import {createUniversalDocumentReader} from './universal-document-reader.mjs';
import {createDoctoralDailyDesk} from './doctoral-daily-desk.mjs';
import {getDoctoralWorklog,saveDoctoralWorkSession} from './doctoral-worklog.mjs';
import {createDoctoralWorkMode} from './doctoral-work-mode.mjs';
import {createDoctoralCampaign} from './doctoral-campaign.mjs';
import {createConversationMemory} from './conversation-memory.mjs';
import {createLongTermMemory} from './long-term-memory.mjs';
import {archiveClaim, createClaim, getClaimDetail, getClaimRegistryState, restoreClaim, updateClaim} from './claim-registry.mjs';
import {generateClaimCandidates} from './claim-candidates.mjs';
import {buildScientificReviewQueue} from './scientific-review-queue.mjs';
import {createScientificInbox} from './scientific-inbox.mjs';
import {createMobileSyncManager} from './mobile-sync.mjs';
import {buildDoctoralCoherence} from './doctoral-coherence.mjs';
import {buildArgumentMatrix} from './argument-matrix.mjs';
import {buildDoctoralProgressCenter} from './doctoral-progress-center.mjs';
import {buildPostValidationPipeline} from './post-validation-pipeline.mjs';
import {createDoctoralDecision,listDoctoralDecisions,updateDoctoralDecision} from './doctoral-decision-registry.mjs';
import {createZoteroHttpHandler} from './zotero-http-routes.mjs';
import {listZoteroReadingNotes} from './zotero-reading-notes.mjs';
import {generateDoctoralWritingProposal,getDoctoralAnalysis,listDoctoralAnalyses,runDoctoralAnalysis} from './doctoral-analysis-workshop.mjs';
import {getDoctoralSandboxRun,listDoctoralSandboxRuns,pauseAllDoctoralSandboxRuns,pauseDoctoralSandboxRun,queueDoctoralSandboxRun,resolveDoctoralSandboxDocument,resumeDoctoralSandboxRun,startDoctoralSandboxAutomation,stopDoctoralSandboxRun,updateDoctoralSandboxSettings} from './doctoral-sandbox-agent.mjs';
import {getEditorialOutline,getEditorialReviewState,decideEditorialParagraph,insertEditorialParagraph,undoEditorialInsertion} from './editorial-review.mjs';
import {addLongProjectContribution,createLongProject,getLongProject,getLongProjectOutline,listLongProjects,replanLongProject,resumeLongProject,resolveLongProjectDocument,startLongProjectAutomation} from './doctoral-long-project.mjs';
import {getCoherenceReport,listCoherenceReports,resolveCoherenceReport,runCoherenceAudit} from './doctoral-manuscript-coherence.mjs';
import {listModelBenchmarks,runModelBenchmark} from './model-lab.mjs';
import {createRobustnessLab} from './detector-robustness-lab.mjs';
import {createSynthidBenchmarkLab} from './synthid-benchmark-lab.mjs';
import {createPassageTranslator} from './passage-translation.mjs';
import {createGatewayRestart} from './gateway-restart.mjs';
import {createFullRestart} from './full-restart.mjs';
import {auditExistingTranslations, enqueueDocumentTranslation, getAutomaticTranslationStatus, getDocumentTranslationStatus, listAutomaticTranslationQueue, processAutomaticTranslationQueue, recoverAutomaticTranslationQueue, seedAutomaticTranslationQueue, startAutomaticTranslationWatcher, translateLibraryDocument, translateAllEnglishDocuments, TRANSLATION_ROOT} from './document-translation.mjs';
let libraryBatchTranslation = { status:'IDLE', started_at:null, finished_at:null, done:0, total:0, items:[] };
function writeLibraryBatchState() {
  try {
    fs.mkdirSync(TRANSLATION_ROOT, { recursive:true });
    const temporary = path.join(TRANSLATION_ROOT, `.batch-status.json.${process.pid}.tmp`);
    fs.writeFileSync(temporary, JSON.stringify(libraryBatchTranslation, null, 2), 'utf8');
    fs.renameSync(temporary, path.join(TRANSLATION_ROOT, '.batch-status.json'));
  } catch {}
}
import {createThesisHypotheses} from './thesis-hypotheses.mjs';
import {articulateReport} from './hypothesis-articulation.mjs';
import {getDoctoralModelCouncil,listDoctoralModelCouncils,queueDoctoralModelCouncil,resolveDoctoralModelCouncilDocument} from './doctoral-model-council.mjs';
import {createThesisOutlineStudio} from './thesis-outline-studio.mjs';
import {readSystemVersion} from './system-version.mjs';
import {createDoctoralMission,listDoctoralMissions,updateDoctoralMission} from './doctoral-missions.mjs';
import {buildDocumentPrompt, containsSensitiveDocumentData, renderDocumentBundle, renderTelegramDocument} from './telegram-documents.mjs';
import {createConversationDocumentFactory} from './conversation-documents.mjs';
import {clearGamePausedWorkloads,getResourceGovernorState,isHeavyWorkAllowed,registerPreemptedWorkloads,releaseHeavyWorkload,removeQueuedHeavyWorkload,requestHeavyWorkload,setGamingMode,setHeavyWorkloadPriority,setResourceProfile,setWorkloadPriorityOverride,takePreemptedWorkloads} from './resource-governor.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'voice-console');
const universityAccessQueue = createUniversityAccessQueue({libraryProvider:()=>listLibrary()});
const CONNECTOR_POLICY = path.join(ROOT, 'config', 'connectors.policy.json');
const COGNITIVE_GRAPH_PAGE = path.join(ROOT, 'design', 'claude-proposals', 'propositions-accueil', 'reseau-3d-webgl-v2-avec-repli.html');
const EXTERNAL_ACCESS_PAGE = 'Z:\\AIOS\\06_ASSISTANTS\\00_CORE\\AIOS_ACCES_EXTERNE.html';
const PORT = Number(process.env.AIOS_VOICE_CONSOLE_PORT || 8787);
const OLLAMA = process.env.AIOS_OLLAMA_CHAT || 'http://127.0.0.1:11434/api/chat';
const OLLAMA_BASE = OLLAMA.replace(/\/api\/chat\/?$/, '');
const GAME_MODE_MESSAGE='Mode Jeu actif : les modèles locaux sont libérés pour réserver le CPU, la RAM et le GPU au jeu. Désactivez le Mode Jeu dans le Centre de contrôle pour reprendre.';
function requireHeavyWork(){if(!isHeavyWorkAllowed())throw new Error(GAME_MODE_MESSAGE)}
async function unloadOllamaModels(){try{const response=await fetch(`${OLLAMA_BASE}/api/ps`,{signal:AbortSignal.timeout(5000)});if(!response.ok)return [];const body=await response.json(),names=(body.models||[]).map(item=>item.name||item.model).filter(Boolean);for(const model of names)try{await fetch(`${OLLAMA_BASE}/api/generate`,{method:'POST',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json'},body:JSON.stringify({model,prompt:'',stream:false,keep_alive:0})})}catch{}return names}catch{return []}}
function runHidden(file,args,timeoutMs=10000){return new Promise(resolve=>{let stdout='',stderr='',settled=false;const child=spawn(file,args,{windowsHide:true});const timer=setTimeout(()=>{try{child.kill()}catch{};if(!settled){settled=true;resolve({ok:false,code:null,stdout,stderr:'délai dépassé'})}},timeoutMs);child.stdout?.on('data',chunk=>stdout+=chunk);child.stderr?.on('data',chunk=>stderr+=chunk);child.on('error',error=>{clearTimeout(timer);if(!settled){settled=true;resolve({ok:false,code:null,stdout,stderr:error.message})}});child.on('close',code=>{clearTimeout(timer);if(!settled){settled=true;resolve({ok:code===0,code,stdout,stderr})}})})}
const agoraRepairFlights=new Map();
const AGORA_SERVICES={ollama:{label:'Intelligence locale',url:`${OLLAMA_BASE}/api/tags`},tts:{label:'Voix Rémy',url:'http://127.0.0.1:5050/v1/models'},stt:{label:'Transcription locale',url:'http://127.0.0.1:8788/health'}};
async function probeAgoraService(id,timeoutMs=3500){const service=AGORA_SERVICES[id];if(!service)return {id,label:id,ok:false,error:'service inconnu'};const started=Date.now();try{const response=await fetch(service.url,{signal:AbortSignal.timeout(timeoutMs)});return {id,label:service.label,ok:response.ok,latency_ms:Date.now()-started,error:response.ok?null:`HTTP ${response.status}`}}catch(error){return {id,label:service.label,ok:false,latency_ms:Date.now()-started,error:String(error.message||error).slice(0,180)}}}
async function getAgoraHealth(){const services=await Promise.all(Object.keys(AGORA_SERVICES).map(id=>probeAgoraService(id)));return {ok:services.every(item=>item.ok),checked_at:new Date().toISOString(),game_mode:!isHeavyWorkAllowed(),services}}
async function waitForAgoraService(id,totalMs=40000){const deadline=Date.now()+totalMs;let state=await probeAgoraService(id);while(!state.ok&&Date.now()<deadline){await new Promise(resolve=>setTimeout(resolve,1500));state=await probeAgoraService(id)}return state}
function startDetached(file,args=[]){try{const child=spawn(file,args,{windowsHide:true,detached:true,stdio:'ignore'});child.unref();return true}catch{return false}}
async function repairAgoraService(id){if(!AGORA_SERVICES[id])return {id,ok:false,repaired:false,error:'service inconnu'};if(!isHeavyWorkAllowed())return {id,ok:false,repaired:false,error:GAME_MODE_MESSAGE};const current=await probeAgoraService(id);if(current.ok)return {...current,repaired:false};if(agoraRepairFlights.has(id))return agoraRepairFlights.get(id);const flight=(async()=>{let detail='';try{if(id==='ollama'){const executable=path.join(process.env.LOCALAPPDATA||'', 'Programs','Ollama','ollama.exe');if(!fs.existsSync(executable))throw new Error('Ollama introuvable');process.env.OLLAMA_LLM_LIBRARY='cuda_v13';process.env.CUDA_VISIBLE_DEVICES='0';process.env.OLLAMA_MAX_LOADED_MODELS='1';process.env.OLLAMA_NUM_PARALLEL='1';process.env.OLLAMA_KEEP_ALIVE='2m';if(!startDetached(executable,['serve']))throw new Error('démarrage Ollama refusé');detail='Ollama relancé'}else if(id==='tts'){await runHidden('docker',['desktop','start'],20000);for(let index=0;index<20;index+=1){const info=await runHidden('docker',['info','--format','{{.ServerVersion}}'],5000);if(info.ok)break;await new Promise(resolve=>setTimeout(resolve,1500))}let result=await runHidden('docker',['start','aios-edge-tts'],30000);if(!result.ok)result=await runHidden('docker',['restart','aios-edge-tts'],30000);if(!result.ok)throw new Error(String(result.stderr||result.stdout||'Docker TTS indisponible').trim());detail='moteur Rémy relancé'}else if(id==='stt'){const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),starter=path.join(ROOT,'scripts','start-local-stt.ps1');if(!fs.existsSync(starter)||!startDetached(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',starter]))throw new Error('démarrage transcription refusé');detail='transcription relancée'}const state=await waitForAgoraService(id,id==='ollama'?45000:60000);return {...state,repaired:state.ok,detail:state.ok?detail:'relance effectuée mais service encore indisponible'}}catch(error){return {id,label:AGORA_SERVICES[id].label,ok:false,repaired:false,error:String(error.message||error).slice(0,240),detail}}finally{agoraRepairFlights.delete(id)}})();agoraRepairFlights.set(id,flight);return flight}
async function repairAgoraServices(ids=['ollama','tts','stt']){const results=[];for(const id of ids)results.push(await repairAgoraService(id));return {ok:results.every(item=>item.ok),repaired:results.filter(item=>item.repaired).map(item=>item.id),checked_at:new Date().toISOString(),services:results}}
async function setGpuPowerProfile(profile){const executable=path.join(process.env.WINDIR||'C:\Windows','System32','nvidia-smi.exe'),selected=String(profile||'HYBRID').toUpperCase(),targets={PERFORMANCE:Number(process.env.AIOS_GPU_PERFORMANCE_POWER_LIMIT_W||330),HYBRID:Number(process.env.AIOS_GPU_AI_POWER_LIMIT_W||285),ECO:Number(process.env.AIOS_GPU_ECO_POWER_LIMIT_W||220)};const query=await runHidden(executable,['--query-gpu=power.min_limit,power.max_limit,power.default_limit','--format=csv,noheader,nounits']);const limits=String(query.stdout||'').split(/\r?\n/)[0].split(',').map(value=>Number(value.trim())),[minimum,maximum,defaultLimit]=limits;let watts=selected==='GAME'?defaultLimit:(targets[selected]||targets.HYBRID);if(Number.isFinite(minimum))watts=Math.max(minimum,watts);if(Number.isFinite(maximum))watts=Math.min(maximum,watts);watts=Math.round(watts);const applied=await runHidden(executable,['-pl',String(watts)]);return {profile:selected,requested_watts:watts,hardware_limits:{minimum_watts:Number.isFinite(minimum)?minimum:null,maximum_watts:Number.isFinite(maximum)?maximum:null,default_watts:Number.isFinite(defaultLimit)?defaultLimit:null},applied:applied.ok,detail:applied.ok?'limite appliquée':String(applied.stderr||applied.stdout||'indisponible').trim().slice(0,240)}}
async function setWindowsPowerProfile(profile){const selected=String(profile||'HYBRID').toUpperCase(),scheme=selected==='ECO'?'SCHEME_MAX':selected==='HYBRID'?'SCHEME_BALANCED':'SCHEME_MIN',result=await runHidden(path.join(process.env.WINDIR||'C:\Windows','System32','powercfg.exe'),['/setactive',scheme]);return {profile:selected,scheme,applied:result.ok,detail:result.ok?'plan Windows appliqué':String(result.stderr||result.stdout||'indisponible').trim().slice(0,240)}}
function scheduleFullGameShutdown(){const directory=path.join(process.env.LOCALAPPDATA||process.cwd(),'AIOS','power-modes'),request=path.join(directory,'pending-mode.json'),temporary=`${request}.${process.pid}.tmp`,payload={profile:'GAME',requested_at:new Date().toISOString(),requested_by:'aios_control_center'};fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(temporary,JSON.stringify(payload),'utf8');fs.renameSync(temporary,request);return {scheduled:true,delay_seconds:5,request}}
const CONVERSATION_MODEL = process.env.AIOS_CONVERSATION_MODEL || 'gemma3:12b-it-q4_K_M';
const WRITING_MODEL = process.env.AIOS_WRITING_MODEL || 'gemma3:12b-it-q8_0';
const ENGLISH_CONVERSATION_MODEL = process.env.AIOS_ENGLISH_CONVERSATION_MODEL || 'mistral-nemo:latest';
const TTS_ENDPOINT = process.env.AIOS_TTS_ENDPOINT || 'http://127.0.0.1:5050/v1/audio/speech';
const TELEGRAM_DOCUMENT_RENDERER = path.join(ROOT, 'scripts', 'render-telegram-docx.py');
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

// Repartition honnete entre l Agora locale (toujours la, hors ligne, gratuite) et
// une session Claude : un modele local de 9-12B n a pas la rigueur ni le contexte
// necessaires pour modifier le code d AIOS lui-meme ou synthetiser plusieurs
// sources avec un enjeu de justesse (ce qui finit dans le manuscrit). Volontairement
// une simple suggestion informative, jamais un blocage : la reponse locale est
// toujours donnee, Elyes est parfois hors ligne ou sur mobile et a besoin de
// quelque chose tout de suite.
const CLAUDE_HANDOFF_CODE_SIGNALS = /\b(corrige\w*|r[ée]par\w*|modifie(?:\w*)? le code|patch\w*|ajoute\w* une route|refactor\w*|d[ée]bugu?\w*|bug dans aios|code du gateway|voice-console\.mjs|docker|tailscale)\b/i;
const CLAUDE_HANDOFF_SYNTHESIS_SIGNALS = /\b(synth[ée]tis\w*|compare\w* les sources|croise\w* (?:les|plusieurs) sources|r[ée]dige\w* (?:la|une|le) section|cadrage th[ée]orique|revue de litt[ée]rature|discussion des r[ée]sultats|articule\w* (?:les|plusieurs) hypoth[èe]ses)\b/i;

function suggestsClaudeHandoff(text, project) {
  const normalized = String(text || '');
  if (CLAUDE_HANDOFF_CODE_SIGNALS.test(normalized)) {
    return {suggested: true, reason: 'Cette demande touche au code d’AIOS lui-même : une base de 600+ routes mérite la rigueur d’une session Claude plutôt qu’un arbitrage local.'};
  }
  if (project === 'these' && normalized.length > 220) {
    const hypothesisMentions = (normalized.match(/\bh[1-4]\b/gi) || []).length;
    if (CLAUDE_HANDOFF_SYNTHESIS_SIGNALS.test(normalized) || hypothesisMentions >= 2) {
      return {suggested: true, reason: 'Synthèse multi-sources ou cadrage théorique : la justesse compte plus ici que la rapidité — une session Claude est mieux placée pour ça.'};
    }
  }
  return {suggested: false, reason: null};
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
  requireHeavyWork();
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
  requireHeavyWork();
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
  requireHeavyWork();
  const started=Date.now();
  const response=await fetch(OLLAMA,{method:'POST',signal:AbortSignal.timeout(Number(process.env.AIOS_MODEL_LAB_TIMEOUT_MS||300000)),headers:{'content-type':'application/json'},body:JSON.stringify({model,stream:false,think:false,keep_alive:'0',options:{num_ctx:8192,num_predict:1400,temperature:.2},messages:[{role:'system',content:system},{role:'user',content:user}]})});
  if(!response.ok)throw new Error(`Ollama HTTP ${response.status}`);const body=await response.json();const content=String(body?.message?.content||'').trim();if(!content)throw new Error('réponse vide');return content;
}
const DOCTORAL_STAGE_SCHEMAS={
  inventory:{type:'object',required:['summary','documents','concepts','methods','hypotheses','explicit_relations','uncertainties'],properties:{summary:{type:'string'},documents:{type:'array',items:{}},concepts:{type:'array',items:{}},methods:{type:'array',items:{}},hypotheses:{type:'array',items:{}},explicit_relations:{type:'array',items:{}},uncertainties:{type:'array',items:{}}},additionalProperties:false},
  synthesis:{type:'object',required:['executive_summary','document_readings','concepts','articulations','theoretical_tensions','convergences','divergences','methods','hypotheses','thesis_uses','counterfactuals','open_questions'],properties:{executive_summary:{type:'string'},document_readings:{type:'array',items:{}},concepts:{type:'array',items:{}},articulations:{type:'array',items:{}},theoretical_tensions:{type:'array',items:{}},convergences:{type:'array',items:{}},divergences:{type:'array',items:{}},methods:{type:'array',items:{}},hypotheses:{type:'array',items:{}},thesis_uses:{type:'array',items:{}},counterfactuals:{type:'array',items:{}},open_questions:{type:'array',items:{}}},additionalProperties:false},
  critique:{type:'object',required:['weaknesses','counter_arguments','alternative_explanations','missing_evidence','methodological_risks','jury_questions','next_actions'],properties:{weaknesses:{type:'array',items:{}},counter_arguments:{type:'array',items:{}},alternative_explanations:{type:'array',items:{}},missing_evidence:{type:'array',items:{}},methodological_risks:{type:'array',items:{}},jury_questions:{type:'array',items:{}},next_actions:{type:'array',items:{}}},additionalProperties:false},
  architecture:{type:'object',required:['research_problem','argumentative_chain','concept_system','hypothesis_matrix','method_alignment','contradictions','missing_evidence','writing_outline','downstream_briefs'],properties:{research_problem:{},argumentative_chain:{type:'array',items:{}},concept_system:{type:'array',items:{}},hypothesis_matrix:{type:'array',items:{}},method_alignment:{type:'array',items:{}},contradictions:{type:'array',items:{}},missing_evidence:{type:'array',items:{}},writing_outline:{type:'array',items:{}},downstream_briefs:{type:'object',required:['writing','mirror','podcast'],properties:{writing:{type:'string'},mirror:{type:'string'},podcast:{type:'string'}},additionalProperties:false}},additionalProperties:false}
};
async function doctoralAnalysisChat({system,user,maxTokens=3200,purpose='synthesis',signal}) {
  requireHeavyWork();
  const expertEnabled=process.env.AIOS_DOCTORAL_EXPERT_ENABLED!=='0';
  const expertPurpose=purpose==='architecture'||purpose==='critique';
  const expertModel=process.env.AIOS_DOCTORAL_EXPERT_MODEL||'nemotron-3.5-lightning:30b-a3b-q4_K_M';
  const model=expertEnabled&&expertPurpose
    ? expertModel
    : purpose==='synthesis'
      ? (process.env.AIOS_DOCTORAL_SYNTHESIS_MODEL||'mistral-small3.2:24b-instruct-2506-q4_K_M')
      : purpose==='critique'
        ? (process.env.AIOS_DOCTORAL_CRITIQUE_MODEL||'mistral-small3.2:24b-instruct-2506-q4_K_M')
        : purpose==='writing'
          ? (process.env.AIOS_DOCTORAL_WRITING_MODEL||'gemma3:12b-it-q4_K_M')
          : (process.env.AIOS_DOCTORAL_ANALYSIS_MODEL||'mistral-small3.2:24b-instruct-2506-q4_K_M');
  let lastError=null;
  for(let attempt=0;attempt<3;attempt++){
    const retry=attempt>0,activeModel=attempt===2?(process.env.AIOS_DOCTORAL_FALLBACK_MODEL||'qwen3.5:9b-q4_K_M'):model,tokenBudget=retry?Math.max(1000,Math.min(Number(maxTokens||2400),3200)):Math.max(1000,Math.min(Number(maxTokens||2400),4200));
    const outputFormat=DOCTORAL_STAGE_SCHEMAS[purpose]||'json';
    const retryInstruction=retry?'\n\nIMPORTANT : la tentative précédente a produit une répétition. Réponds une seule fois, sans recopier une phrase, ferme correctement le JSON et limite chaque paragraphe à une idée. '+(attempt===2?'Tu es le modèle de secours chargé de poursuivre fidèlement sans changer le sujet ni inventer de source.':''):'';
    const response=await fetch(OLLAMA,{
      method:'POST',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(Number(process.env.AIOS_DOCTORAL_ANALYSIS_TIMEOUT_MS||300000))]):AbortSignal.timeout(Number(process.env.AIOS_DOCTORAL_ANALYSIS_TIMEOUT_MS||300000)),
      headers:{'content-type':'application/json'},
      body:JSON.stringify({model:activeModel,stream:false,think:false,format:outputFormat,keep_alive:activeModel===expertModel?'0':'2m',options:{num_ctx:purpose==='writing'?6144:Math.min(16384,Number(process.env.AIOS_DOCTORAL_EXPERT_CONTEXT||16384)),num_predict:tokenBudget,num_gpu:activeModel===expertModel?Number(process.env.AIOS_DOCTORAL_EXPERT_GPU_LAYERS||28):-1,temperature:retry?.12:.25,repeat_penalty:retry?1.25:1.1,repeat_last_n:512},messages:[{role:'system',content:system+retryInstruction},{role:'user',content:user}]})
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
const fullRestart = createFullRestart();
const thesisHypotheses = createThesisHypotheses();
const PODCAST_SOURCE_WORKER = fileURLToPath(new URL('../scripts/resolve-podcast-sources-worker.mjs', import.meta.url));
function resolvePodcastSourcesIsolated(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [PODCAST_SOURCE_WORKER], {
      windowsHide:true,
      stdio:['pipe','pipe','pipe'],
      env:process.env
    });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    const stdout = [];
    const stderr = [];
    let outputBytes = 0;
    let settled = false;
    const finishReject = error => { if (!settled) { settled = true; reject(error); } };
    const outputLimit = 96 * 1024 * 1024;
    const timeout = setTimeout(() => {
      child.kill();
      finishReject(new Error('analyse documentaire isolée trop longue (10 minutes)'));
    }, 10 * 60 * 1000);
    child.stdout.on('data', chunk => {
      outputBytes += chunk.length;
      if (outputBytes > outputLimit) {
        child.kill();
        finishReject(new Error('analyse documentaire isolée trop volumineuse'));
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.stdin.on('error', error => { clearTimeout(timeout); finishReject(error); });
    child.once('error', error => { clearTimeout(timeout); finishReject(error); });
    child.once('close', code => {
      clearTimeout(timeout);
      if (settled) return;
      if (code !== 0) {
        finishReject(new Error(Buffer.concat(stderr).toString('utf8').trim().slice(0, 2000) || `analyse documentaire isolée interrompue (${code})`));
        return;
      }
      try { settled = true; resolve(JSON.parse(Buffer.concat(stdout).toString('utf8'))); }
      catch { finishReject(new Error('résultat documentaire isolé illisible')); }
    });
    child.stdin.end(JSON.stringify({input, endpoint:OLLAMA}));
  });
}
const podcastManager = createPodcastManager({
  chat:podcastChat,
  sourceResolver:resolvePodcastSourcesIsolated,
  ttsRegistry,
  libraryProvider:listLibrary,
  canRunHeavy:isHeavyWorkAllowed
});
const pixelCapsuleManager = createPixelCapsuleManager({
  ttsRegistry,
  learningProvider:getLearningState,
  hypothesesProvider:()=>thesisHypotheses.read(),
  libraryProvider:listLibrary,
  canRunHeavy:isHeavyWorkAllowed,
  prepareVideoRender:unloadOllamaModels,
  chat:podcastChat,
  sourceResolver:resolvePodcastSourcesIsolated
});
const diaporamaManager = createDiaporamaManager({
  learningProvider:getLearningState,
  hypothesesProvider:()=>thesisHypotheses.read(),
  libraryProvider:listLibrary
});
const doctoralPrintWorkshop = createDoctoralPrintWorkshop({
  learningProvider:getLearningState,
  hypothesesProvider:()=>thesisHypotheses.read(),
  libraryProvider:listLibrary
});
const conversationDocumentFactory = createConversationDocumentFactory({
  libraryProvider:listLibrary,
  resolveLibraryFile,
  reportProvider:getDocumentReport,
  passagesProvider:listPassagesForSource,
  thesisContextProvider:()=>thesisKnowledgeContext('these'),
  chat:podcastChat,
  renderBundle:renderDocumentBundle,
  acquire:input=>requestHeavyWorkload(input),
  release:id=>releaseHeavyWorkload(id),
  rendererPath:TELEGRAM_DOCUMENT_RENDERER
});
const liveActionAgent = createLiveActionAgent({
  podcastManager,libraryProvider:listLibrary,pixelCapsuleManager,diaporamaManager,
  documentFactory:conversationDocumentFactory,
  queueWriting:input=>queueDoctoralSandboxRun({objective:input.objective,mode:'ecriture',ambition:input.target_words>=7000?'chapitre':'section',section_type:input.section_type,target_words:input.target_words,use_library:true,origin:'manual'},{chat:doctoralAnalysisChat,endpoint:OLLAMA}),
  libraryMaintenance:()=>{const files=listLibrary({limit:3000}).files||[],affected=files.filter(file=>file.filename&&file.filename!==file.name).length;return {success:true,affected,mode:'NON_DESTRUCTIVE_DISPLAY_METADATA',source_paths_preserved:true}}
});
const learningSourceConsolidator=createLearningSourceConsolidator({learningProvider:getLearningState,libraryProvider:listLibrary,reportProvider:getDocumentReport,conceptUpdater:upsertLearningConcept});
const doctoralMastery=createDoctoralMastery({learningProvider:getLearningState,hypothesesProvider:()=>thesisHypotheses.read(),libraryProvider:listLibrary,learningUpdater:upsertLearningConcept});
let resourceCoordinatorBusy=false;
function coordinateHeavyResources(){
  if(resourceCoordinatorBusy)return;resourceCoordinatorBusy=true;
  try{
    const state=getResourceGovernorState(),active=state.scheduler?.active,request=active?.preempt_requested_by;
    if(request?.type==='doctoral_writing'){
      const paused=[...(podcastManager.pauseAll('WRITING_PRIORITY').paused||[]),...(pauseDocumentWorkers('WRITING_PRIORITY').paused||[])];
      if(paused.length)registerPreemptedWorkloads(paused);
      return;
    }
    const writingWaiting=(state.scheduler?.queue||[]).some(item=>item.type==='doctoral_writing');
    if(state.gaming_enabled||active||writingWaiting||!(state.preempted_workloads||[]).length)return;
    const items=takePreemptedWorkloads();
    for(const item of items)try{if(item.type==='podcast')podcastManager.start(item.id)}catch{}
    if(items.some(item=>String(item.type||'').startsWith('document_'))){queuePendingReports({limit:1});queuePendingRagIndexes({limit:1})}
    if(items.some(item=>item.type==='translation_queue'))processAutomaticTranslationQueue({canRun:isHeavyWorkAllowed}).catch(()=>{});
  }finally{resourceCoordinatorBusy=false}
}
const readingCenter = createReadingCenter({
  libraryProvider:listLibrary,
  podcastProvider:()=>podcastManager.list(),
  reportProvider:getDocumentReport
});
const universalDocumentReader=createUniversalDocumentReader({resolveLibraryFile});
const scientificInbox = createScientificInbox({
  libraryProvider:listLibrary,
  readingProvider:()=>readingCenter.state(),
  zoteroNotesProvider:listZoteroReadingNotes,
  decisionProvider:()=>listDoctoralDecisions(),
  agentProvider:()=>listDoctoralSandboxRuns()
});
const dailyDesk = createDoctoralDailyDesk({
  progressProvider:()=>buildDoctoralProgressCenter(),
  pilotageProvider:getPilotageState,
  weeklyProvider:getWeeklyPlanState,
  readingProvider:()=>readingCenter.state(),
  reviewProvider:()=>buildScientificReviewQueue({podcastProvider:()=>podcastManager.list()}),
  manuscriptProvider:getManuscriptState,
  sandboxProvider:()=>listDoctoralSandboxRuns(),
  longProjectProvider:()=>listLongProjects(),
  qualityProvider:()=>buildQualityCenterState({reviewProvider:()=>buildScientificReviewQueue({podcastProvider:()=>podcastManager.list()})})
});
const doctoralWorkMode=createDoctoralWorkMode({libraryProvider:listLibrary,reportProvider:getDocumentReport,resourceProvider:getResourceGovernorState});

function buildUnifiedWorkQueue() {
  const governor=getResourceGovernorState(),scheduler=governor.scheduler||{},overrides=scheduler.priority_overrides||{},items=new Map();
  const add=item=>{if(!item?.id)return;const override=overrides[item.id],active=scheduler.active?.id===item.id,existing=items.get(item.id);items.set(item.id,{...(existing||{}),...item,status:active?'RUNNING':item.status||'PENDING',priority:Number(override?.priority||item.priority||10),manual:Boolean(override||item.manual),active,priority_changed_at:override?.changed_at||item.priority_changed_at||null})};
  if(scheduler.active)add({...scheduler.active,status:'RUNNING'});
  for(const item of scheduler.queue||[])add({...item,status:'QUEUED'});
  for(const item of listAutomaticTranslationQueue())add(item);
  for(const item of listDocumentAnalysisQueue())add(item);
  for(const item of listReportEnhancementQueue())add(item);
  for(const episode of podcastManager.list().episodes||[])if(['queued','analyzing','planning','scripting','auditing','audio','assembling','cancelling','paused'].includes(episode.status))add({id:`podcast:${episode.id}`,domain_id:episode.id,type:'podcast',label:episode.title||episode.topic||episode.id,status:String(episode.status).toUpperCase(),priority:50,created_at:episode.created_at,updated_at:episode.updated_at});
  for(const run of listDoctoralSandboxRuns({limit:100}).runs||[])if(['RUNNING','QUEUED','WAITING_GPU','WAITING_RESOURCE','RECOVERING','PAUSING'].includes(run.status))add({id:`writing:${run.id}`,domain_id:run.id,type:'doctoral_writing',label:run.mission?.objective||run.id,status:run.status,priority:run.mission?.origin==='manual'?100:80,created_at:run.created_at,updated_at:run.completed_at});
  const values=[...items.values()].sort((a,b)=>Number(b.active)-Number(a.active)||Number(b.priority)-Number(a.priority)||String(a.created_at||'').localeCompare(String(b.created_at||''))).map((item,index)=>({...item,position:index+1}));
  return {generated_at:new Date().toISOString(),profile:governor.profile,telemetry:governor.telemetry||null,summary:{active:values.filter(item=>item.active).length,running:values.filter(item=>item.status==='RUNNING').length,pending:values.filter(item=>!item.active&&item.status!=='RUNNING').length,total:values.length},items:values,policy:{single_heavy_workload:true,user_priority_control:true,priority_levels:{urgent:900,high:120,normal:50,low:10}}};
}
const doctoralCampaign=createDoctoralCampaign({pilotageProvider:getPilotageState});
const mobileSyncManager = createMobileSyncManager({
  libraryProvider:listLibrary,
  podcastProvider:()=>podcastManager.list(),
  reportProvider:getDocumentReport
});

function conversationModelFor(project, image = false) {
  if (image) return 'gemma3:12b-it-q4_K_M';
  if (project === 'anglais') return ENGLISH_CONVERSATION_MODEL;
  return CONVERSATION_MODEL;
}

let conversationModelsCache={at:0,names:[]};
async function availableConversationModels(){
  if(Date.now()-conversationModelsCache.at<60000&&conversationModelsCache.names.length)return conversationModelsCache.names;
  try{const response=await fetch(`${OLLAMA_BASE}/api/tags`,{signal:AbortSignal.timeout(5000)});if(!response.ok)throw new Error(`HTTP ${response.status}`);const body=await response.json();conversationModelsCache={at:Date.now(),names:(body.models||[]).map(item=>item.name).filter(Boolean)}}
  catch{conversationModelsCache={at:Date.now(),names:[CONVERSATION_MODEL,WRITING_MODEL,ENGLISH_CONVERSATION_MODEL]}}
  return conversationModelsCache.names;
}

const baseRules = `Tu es le partenaire conversationnel AIOS d’Elyès. Tu échanges comme un excellent collègue : naturel, direct, attentif, capable d’expliquer, de nuancer et de contredire avec tact.
- Réponds en français sauf dans l’espace Anglais. Adapte le niveau à la question et évite le ton administratif ou professoral artificiel.
- Commence par répondre réellement à la demande. N’impose pas de grille scientifique, de statut ou de longue mise en garde dans une conversation ordinaire.
- N’invente jamais un fait, une source, une action effectuée ou un accès que tu n’as pas.
- N'exécute aucune action sur l'ordinateur et ne prétends jamais voir l'écran sans image explicitement fournie.
- Ne demande ni clé API, ni mot de passe, ni donnée sensible.`;
const strictScientificRules=`Mode scientifique actif :
- Distingue les faits tirés des passages, l’explication générale et ton interprétation.
- Cite uniquement les sources réellement présentes dans le contexte documentaire et conserve auteur, année et page lorsque disponibles.
- Un consensus de modèles n’est jamais une preuve. N’invente aucune référence, citation, page, donnée ou résultat.
- Si le corpus ne soutient pas une affirmation, dis-le simplement et indique ce qu’il faudrait vérifier.`;
const personaRules = {
  these: 'Tu es le partenaire de pensée doctoral d’Elyès. Il peut discuter librement avec toi, demander une explication simple, tester une intuition ou approfondir un problème. Tu peux être chaleureux, spontané et exigeant sans être guindé. Lorsqu’il prépare un écrit scientifique, tu l’aides à problématiser, structurer, objecter et vérifier.',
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
async function localChat(messages, project, image = null, voiceMode = false, memoryContext = '', learnerProfile = {}, onDelta = null) {
  if(!isHeavyWorkAllowed())return {answer:GAME_MODE_MESSAGE,route:{mode:'paused',model:null,label:'Mode Jeu',agent:'Gestionnaire de ressources',reason:'AIOS est en pause'}};
  const userText=messages.at(-1)?.content?.slice(0,7000)||'';
  const route=routeConversation({text:userText,project,image:Boolean(image),availableModels:await availableConversationModels()});
  if(route.model_is_preferred===false)console.error(`MODELE_DEGRADE route=${route.mode} modele_prefere_absent -> utilise ${route.model} (installez le modele recommande pour cette tache : voir scripts/pull-upgraded-models.ps1)`);
  const durableMemory=longTermMemory.context(project),agent=resolveAgentContext(project,userText,'discussion');
  const safeMemory=`${durableMemory}\n${String(memoryContext||'').slice(0,6000)}`.trim().slice(0,7000);
  const memoryRule=safeMemory?`\nMémoire locale AIOS (contexte privé de travail, non probatoire et à ne pas réciter sans nécessité) :\n${safeMemory}`:'';
  const englishProfile=project==='anglais'?`\nProfil anglais : niveau ${learnerProfile.level||'auto'} ; objectif ${learnerProfile.goal||'conversation'} ; variante ${learnerProfile.variant||'british'} ; correction ${learnerProfile.correction_mode||'balanced'}. Adapte la difficulté sans figer le niveau.`:'';
  let documentaryContext='';
  if(project==='these'&&route.use_rag&&!image){try{const retrieval=await retrievePassages(userText,{endpoint:OLLAMA,limit:7});documentaryContext=`\n\nPASSAGES DOCUMENTAIRES RETROUVÉS — utilise uniquement ce qui répond réellement à la demande :${ragContext(retrieval)}`}catch(error){documentaryContext=`\n\nRecherche documentaire indisponible pour cette réponse (${error.message}). Ne fabrique aucune source et précise cette limite si elle affecte la réponse.`}}
  const content=`${baseRules}\n${personaRules[project]||personaRules.personnel}\nAgent AIOS actif : ${route.agent}. Rôle interne complémentaire : ${agent.id}. ${agent.instruction}${route.strict?`\n${strictScientificRules}`:''}${thesisKnowledgeContext(project)}${memoryRule}${englishProfile}${documentaryContext}${voiceMode?'\nDialogue vocal : réponds directement et naturellement. Explique, questionne les prémisses et contredis avec tact si nécessaire. Reste assez concis pour l oral, mais développe lorsque la demande l exige.':''}`;
  const payload={model:route.model,stream:false,keep_alive:image?'0':'20m',options:{num_predict:voiceMode?Math.max(900,Math.min(2600,Number(process.env.AIOS_LIVE_NUM_PREDICT||1500))):route.num_predict,num_ctx:route.num_ctx,temperature:route.temperature},messages:[{role:'system',content},...messages.slice(-10,-1).map(item=>({role:item.role==='assistant'?'assistant':'user',content:String(item.content||'').slice(0,6000)})),image?{role:'user',content:`Tu analyses uniquement cette capture demandée explicitement par l'utilisateur. ${userText}`,images:[image]}:{role:'user',content:userText}]};
  let emitted=false;const forwardDelta=onDelta?(delta=>{emitted=true;onDelta(delta)}):null;let completed;
  try{completed=await completeOllamaConversation({endpoint:OLLAMA,payload,timeoutMs:Number(process.env.AIOS_LIVE_TIMEOUT_MS||300000),maxContinuations:Number(process.env.AIOS_LIVE_MAX_CONTINUATIONS||6),continuationTokens:Number(process.env.AIOS_LIVE_CONTINUATION_TOKENS||1000),onDelta:forwardDelta})}
  catch(error){if(emitted)throw error;const recovery=await repairAgoraService('ollama');if(!recovery.ok)throw new Error(`intelligence locale indisponible après auto-réparation (${recovery.error||error.message})`);completed=await completeOllamaConversation({endpoint:OLLAMA,payload,timeoutMs:Number(process.env.AIOS_LIVE_TIMEOUT_MS||300000),maxContinuations:Number(process.env.AIOS_LIVE_MAX_CONTINUATIONS||6),continuationTokens:Number(process.env.AIOS_LIVE_CONTINUATION_TOKENS||1000),onDelta:forwardDelta})}
  return {answer:completed.answer,route};
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  if (req.method === 'GET' && url.pathname === '/favicon.ico') { res.writeHead(204, {'cache-control':'public, max-age=86400'}); return res.end(); }
  if (req.method === 'GET' && url.pathname === '/aios-design-system.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'public, max-age=300'}); return fs.createReadStream(path.join(PUBLIC, 'aios-design-system.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/aios-shell.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'aios-shell.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/university-access.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'university-access.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/university-access.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'university-access.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/maitrise-curriculum.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'maitrise-curriculum.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/mission-doctorale.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'mission-doctorale.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/mission-doctorale.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'mission-doctorale.js')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/mission-doctorale' || url.pathname === '/mission-doctorale.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'mission-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-missions' || url.pathname === '/voice-api/doctoral-missions')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,listDoctoralMissions({limit:url.searchParams.get('limit')||60}))}catch(error){return reply(res,500,{error:'missions indisponibles ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-missions' || url.pathname === '/voice-api/doctoral-missions')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,mission:createDoctoralMission(await readJson(req))})}catch(error){return reply(res,400,{success:false,error:'mission refusée ('+error.message+')'})}
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/doctoral-missions' || url.pathname === '/voice-api/doctoral-missions')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,mission:updateDoctoralMission(await readJson(req))})}catch(error){return reply(res,400,{success:false,error:'mise à jour refusée ('+error.message+')'})}
  }
  if (req.method === 'GET' && url.pathname === '/podcasts.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'podcasts.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/podcast-library-links.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'podcast-library-links.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/podcast-library-links.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'podcast-library-links.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/podcasts.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'podcasts.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/validation-scientifique.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'validation-scientifique.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/reception-scientifique.css') { res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'reception-scientifique.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/reception-scientifique.js') { res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC, 'reception-scientifique.js')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/synchronisation.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'synchronisation.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/coherence-doctorale.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'coherence-doctorale.js')).pipe(res);
  }  if (req.method === 'GET' && url.pathname === '/debats.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'debats.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/debats.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'debats.js')).pipe(res);
  }  if (req.method === 'GET' && url.pathname === '/analyse-doctorale.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'analyse-doctorale.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/analyse-doctorale.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    return fs.createReadStream(path.join(PUBLIC, 'analyse-doctorale.js')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/coherence-doctorale-v2.css') { res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'coherence-doctorale-v2.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/laboratoire-modeles-v2.css') { res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'laboratoire-modeles-v2.css')).pipe(res); }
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
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/auto-audio' || url.pathname === '/voice-api/podcasts/auto-audio')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.enableAutomaticAudio(input.id,input)}); }
    catch (error) { return reply(res, 400, {success:false,error:`file automatique impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/engagement' || url.pathname === '/voice-api/podcasts/engagement')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try { const input=await readJson(req); return reply(res,200,{success:true,episode:podcastManager.markEngagement(input.id,input)}); }
    catch(error){ return reply(res,400,{success:false,error:`traçabilité impossible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/podcasts/cancel-audio' || url.pathname === '/voice-api/podcasts/cancel-audio')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res, 403, {error:'accès refusé'});
    try { const input=await readJson(req); return reply(res, 202, {success:true,episode:podcastManager.cancelAudio(input.id,input)}); }
    catch (error) { return reply(res, 400, {success:false,error:`annulation impossible (${error.message})`}); }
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
      const responseName=download?(item.downloadName||item.name):item.name;
      const headers = {
        'content-type':item.type, 'content-disposition':`${disposition}; filename*=UTF-8''${encodeURIComponent(responseName)}`,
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
  if (req.method === 'GET' && url.pathname === '/studio.css') {
    res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'studio.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/studio.js') {
    res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'studio.js')).pipe(res);
  }
  if (req.method === 'GET' && ['/studio','/studio.html'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200, podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'studio.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/diaporama.css') {
    res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'diaporama.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/diaporama.js') {
    res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'diaporama.js')).pipe(res);
  }
  if (req.method === 'GET' && ['/diaporama','/diaporama.html'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200, podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'diaporama.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/atelier-papier' || url.pathname === '/atelier-papier.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès doctoral privé requis'});
    res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'atelier-papier.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/atelier-papier.css') {res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'atelier-papier.css')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/atelier-papier.js') {res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'atelier-papier.js')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/atelier-papier-print.css') {res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'atelier-papier-print.css')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/atelier-papier-print.js') {res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'atelier-papier-print.js')).pipe(res)}
  if (req.method === 'GET' && (url.pathname === '/api/print-workshop' || url.pathname === '/voice-api/print-workshop')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,doctoralPrintWorkshop.state())}catch(error){return reply(res,500,{error:`atelier papier indisponible (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/print-workshop' || url.pathname === '/voice-api/print-workshop')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,item:doctoralPrintWorkshop.create(await readJson(req))})}catch(error){return reply(res,400,{error:`fiche refusée (${error.message})`})}}
  if (req.method === 'GET' && url.pathname === '/atelier-papier/print') {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{res.writeHead(200,podcastPageHeaders());return fs.createReadStream(doctoralPrintWorkshop.resolvePrint(url.searchParams.get('id'))).pipe(res)}catch(error){return reply(res,404,{error:error.message})}}
  if (req.method === 'GET' && (url.pathname === '/api/diaporama' || url.pathname === '/voice-api/diaporama')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, {catalog:diaporamaManager.catalog(), items:diaporamaManager.list()}); }
    catch (error) { return reply(res, 500, {error:`diaporamas indisponibles (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/diaporama' || url.pathname === '/voice-api/diaporama')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try {
      const body = await readJson(req);
      const meta = diaporamaManager.render(String(body.course_id||''), {prompt:body.prompt,documentIds:body.document_ids,instruction:body.instruction,palette:body.palette,autoAdvanceSeconds:body.auto_advance_seconds});
      return reply(res, 200, meta);
    } catch (error) { return reply(res, 400, {error:`génération refusée (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/diaporama/status' || url.pathname === '/voice-api/diaporama/status')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, diaporamaManager.get(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 404, {error:`diaporama introuvable (${error.message})`}); }
  }
  if (req.method === 'DELETE' && (url.pathname === '/api/diaporama' || url.pathname === '/voice-api/diaporama')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, diaporamaManager.remove(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 400, {success:false,error:`suppression impossible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/diaporama/file' || url.pathname === '/voice-api/diaporama/file')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try {
      const item = diaporamaManager.resolveFile(url.searchParams.get('id'));
      const download = url.searchParams.get('download') === '1';
      const disposition = download ? 'attachment' : item.disposition;
      const responseName = download ? item.name : item.name;
      res.writeHead(200, {
        'content-type':item.type, 'content-disposition':`${disposition}; filename*=UTF-8''${encodeURIComponent(responseName)}`,
        'cache-control':'private, no-store', 'x-content-type-options':'nosniff', 'content-length':item.size
      });
      return fs.createReadStream(item.file).pipe(res);
    } catch (error) { return reply(res, 404, {error:`fichier indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && url.pathname === '/capsules-pixel.css') {
    res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'capsules-pixel.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/capsules-pixel.js') {
    res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'capsules-pixel.js')).pipe(res);
  }
  if (req.method === 'GET' && ['/capsules-pixel','/capsules-pixel.html'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(302,{location:'/studio?format=video','cache-control':'no-store'}); return res.end();
  }
  if (req.method === 'GET' && (url.pathname === '/api/capsules-pixel' || url.pathname === '/voice-api/capsules-pixel')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, {catalog:pixelCapsuleManager.catalog(), items:pixelCapsuleManager.list()}); }
    catch (error) { return reply(res, 500, {error:`capsules indisponibles (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/capsules-pixel' || url.pathname === '/voice-api/capsules-pixel')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try {
      const body = await readJson(req);
      const meta = await pixelCapsuleManager.render(String(body.course_id||''), {
        duration:body.duration, prompt:body.prompt, instruction:body.instruction, documentIds:body.document_ids, style:body.style,
        orientation:body.orientation, subtitles:body.subtitles, wanQuality:body.wan_quality
      });
      return reply(res, 202, meta);
    } catch (error) { return reply(res, 400, {error:`génération refusée (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/capsules-pixel/status' || url.pathname === '/voice-api/capsules-pixel/status')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, pixelCapsuleManager.get(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 404, {error:`capsule introuvable (${error.message})`}); }
  }
  if (req.method === 'DELETE' && (url.pathname === '/api/capsules-pixel' || url.pathname === '/voice-api/capsules-pixel')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, pixelCapsuleManager.remove(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 400, {success:false,error:`suppression impossible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/capsules-pixel/file' || url.pathname === '/voice-api/capsules-pixel/file')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try {
      const item = pixelCapsuleManager.resolveFile(url.searchParams.get('id'), url.searchParams.get('kind') || 'video');
      const download = url.searchParams.get('download') === '1';
      const disposition = download ? 'attachment' : item.disposition;
      const responseName = download ? (item.downloadName || item.name) : item.name;
      const headers = {
        'content-type':item.type, 'content-disposition':`${disposition}; filename*=UTF-8''${encodeURIComponent(responseName)}`,
        'cache-control':'private, no-store', 'x-content-type-options':'nosniff', 'accept-ranges':'bytes'
      };
      const range = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
      if (range && item.type === 'video/mp4') {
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
  if (req.method === 'GET' && (url.pathname === '/agora.css' || url.pathname === '/agora.js')) { const file=url.pathname.endsWith('.css')?'agora.css':'agora.js',type=file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'; res.writeHead(200,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff'}); return fs.createReadStream(path.join(PUBLIC,file)).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/agora' || url.pathname === '/live' || url.pathname === '/aios-live' || url.pathname === '/live.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'agora.html')).pipe(res);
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
  if (req.method === 'GET' && (url.pathname === '/espaces-doctoraux' || url.pathname === '/espaces-doctoraux.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'espaces-doctoraux.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/validation-scientifique' || url.pathname === '/validation-scientifique.html')) {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'validation-scientifique.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/reception-scientifique' || url.pathname === '/reception-scientifique.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès doctoral privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'reception-scientifique.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/progression-doctorale' || url.pathname === '/progression-doctorale.html')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200,podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'progression-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/progression-doctorale.css') { res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'progression-doctorale.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/progression-doctorale.js') { res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'progression-doctorale.js')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/session-scientifique' || url.pathname === '/session-scientifique.html')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200,podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'session-scientifique.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/session-scientifique.css') { res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'session-scientifique.css')).pipe(res); }
  if (req.method === 'GET' && url.pathname === '/session-scientifique.js') { res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'session-scientifique.js')).pipe(res); }
  if (req.method === 'GET' && (url.pathname === '/travail-doctoral' || url.pathname === '/travail-doctoral.html')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès doctoral privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'travail-doctoral.html')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/travail-doctoral.css') {res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'travail-doctoral.css')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/travail-doctoral.js') {res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'travail-doctoral.js')).pipe(res)}
  if (req.method === 'GET' && (url.pathname === '/api/work-mode' || url.pathname === '/voice-api/work-mode')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,doctoralWorkMode.state())}catch(error){return reply(res,500,{error:`mode travail indisponible (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/work-mode/preflight' || url.pathname === '/voice-api/work-mode/preflight')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,doctoralWorkMode.prepare(await readJson(req)))}catch(error){return reply(res,400,{error:`pré-contrôle refusé (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/work-mode/start' || url.pathname === '/voice-api/work-mode/start')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,session:doctoralWorkMode.start(await readJson(req))})}catch(error){return reply(res,400,{error:`démarrage refusé (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/work-mode/checkpoint' || url.pathname === '/voice-api/work-mode/checkpoint')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,session:doctoralWorkMode.checkpoint(await readJson(req))})}catch(error){return reply(res,400,{error:`point d’étape refusé (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/work-mode/finish' || url.pathname === '/voice-api/work-mode/finish')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,session:doctoralWorkMode.finish(await readJson(req))})}catch(error){return reply(res,400,{error:`clôture refusée (${error.message})`})}}
  if (req.method === 'GET' && (url.pathname === '/campagne-doctorale' || url.pathname === '/campagne-doctorale.html')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès doctoral privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'campagne-doctorale.html')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/campagne-doctorale.css') {res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'campagne-doctorale.css')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/campagne-doctorale.js') {res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'});return fs.createReadStream(path.join(PUBLIC,'campagne-doctorale.js')).pipe(res)}
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-campaign' || url.pathname === '/voice-api/doctoral-campaign')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,doctoralCampaign.state())}catch(error){return reply(res,500,{error:`campagne indisponible (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-campaign/generate' || url.pathname === '/voice-api/doctoral-campaign/generate')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,201,{success:true,campaign:doctoralCampaign.generate(await readJson(req))})}catch(error){return reply(res,400,{error:`campagne refusée (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-campaign/approve' || url.pathname === '/voice-api/doctoral-campaign/approve')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,campaign:doctoralCampaign.approve(await readJson(req))})}catch(error){return reply(res,400,{error:`validation refusée (${error.message})`})}}
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-campaign/session' || url.pathname === '/voice-api/doctoral-campaign/session')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,...doctoralCampaign.updateSession(await readJson(req))})}catch(error){return reply(res,400,{error:`mise à jour refusée (${error.message})`})}}
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-progress' || url.pathname === '/voice-api/doctoral-progress')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res,200,buildDoctoralProgressCenter({refresh:url.searchParams.get('refresh')==='1'})); }
    catch(error){return reply(res,500,{error:'progression doctorale indisponible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/post-validation-pipeline' || url.pathname === '/voice-api/post-validation-pipeline')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res,200,buildPostValidationPipeline({refresh:url.searchParams.get('refresh')==='1'})); }
    catch(error){return reply(res,500,{error:'préparation post-validation indisponible ('+error.message+')'});}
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
  if (req.method === 'GET' && (url.pathname === '/debats' || url.pathname === '/debats.html')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, { error: 'accès privé requis' });
    res.writeHead(200, podcastPageHeaders());
    return fs.createReadStream(path.join(PUBLIC, 'debats.html')).pipe(res);
  }  if (req.method === 'GET' && ['/analyse-doctorale','/analyse-doctorale.html','/atelier-reel','/atelier-doctoral'].includes(url.pathname)) {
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
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-sandbox/pause' || url.pathname === '/voice-api/doctoral-sandbox/pause')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req);return reply(res,202,pauseDoctoralSandboxRun(input.id));}catch(error){return reply(res,400,{success:false,error:'pause impossible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-sandbox/resume' || url.pathname === '/voice-api/doctoral-sandbox/resume')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req);return reply(res,202,resumeDoctoralSandboxRun(input.id));}catch(error){return reply(res,400,{success:false,error:'reprise impossible ('+error.message+')'});}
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
  if (req.method === 'GET' && (url.pathname === '/api/scientific-inbox' || url.pathname === '/voice-api/scientific-inbox')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,scientificInbox.build())}catch(error){return reply(res,500,{error:'réception scientifique indisponible ('+error.message+')'})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/scientific-inbox/decision' || url.pathname === '/voice-api/scientific-inbox/decision')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,scientificInbox.decide(await readJson(req)))}catch(error){return reply(res,400,{success:false,error:'arbitrage refusé ('+error.message+')'})}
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
  if (req.method === 'GET' && (url.pathname === '/api/system-metrics' || url.pathname === '/voice-api/system-metrics')) {
    try { return reply(res,200,buildLiveSystemMetrics()); }
    catch(error) { return reply(res,500,{error:'métriques système indisponibles ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/control-center' || url.pathname === '/voice-api/control-center')) {
    try { return reply(res, 200, {...await buildControlCenterState(),resource_governor:getResourceGovernorState()}); }
    catch (error) { return reply(res, 500, {error:'centre de contrôle indisponible ('+error.message+')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/document-analysis/status' || url.pathname === '/voice-api/document-analysis/status')) {
    try{return reply(res,200,getDocumentAnalysisStatus());}catch(error){return reply(res,500,{error:'suivi documentaire indisponible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/resource-governor' || url.pathname === '/voice-api/resource-governor')) {
    return reply(res,200,getResourceGovernorState());
  }
  if (req.method === 'GET' && (url.pathname === '/api/work-queue' || url.pathname === '/voice-api/work-queue')) {
    try{return reply(res,200,buildUnifiedWorkQueue());}catch(error){return reply(res,500,{error:'file unifiée indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/work-queue/priority' || url.pathname === '/voice-api/work-queue/priority')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{const input=await readJson(req),result=setWorkloadPriorityOverride(input.id,input.priority,{source:'elyes_control_center'});return reply(res,200,{success:true,result,queue:buildUnifiedWorkQueue()});}
    catch(error){return reply(res,400,{success:false,error:'priorité refusée ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/resource-governor/queue/priority' || url.pathname === '/voice-api/resource-governor/queue/priority')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try { const input=await readJson(req); return reply(res,200,setHeavyWorkloadPriority(input.id,input.priority,{source:'elyes_control_center'})); }
    catch(error){ return reply(res,400,{success:false,error:'priorité refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/resource-governor/queue/remove' || url.pathname === '/voice-api/resource-governor/queue/remove')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try {
      const input=await readJson(req),id=String(input.id||''),state=getResourceGovernorState(),queued=state.scheduler?.queue?.find(item=>item.id===id);
      if(!queued)throw new Error('travail QUEUED introuvable');
      if(queued.type==='podcast'&&input.delete_work!==false)podcastManager.remove(id.replace(/^podcast:/,''));
      const result=removeQueuedHeavyWorkload(id);
      return reply(res,200,{...result,work_deleted:queued.type==='podcast'&&input.delete_work!==false});
    } catch(error){ return reply(res,400,{success:false,error:'suppression refusée ('+error.message+')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/resource-governor/profile' || url.pathname === '/voice-api/resource-governor/profile')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{
      const input=await readJson(req),profile=String(input.profile||'').toUpperCase(),allowed=['PERFORMANCE','HYBRID','ECO','GAME'];
      if(!allowed.includes(profile))return reply(res,400,{success:false,error:'profil inconnu'});
      const previous=getResourceGovernorState(),actions=[],resumed=[];
      if(profile===previous.profile)return reply(res,200,{success:true,state:previous,already_active:true,summary:`Mode ${profile} déjà actif.`});
      if(profile==='GAME'){
        setResourceProfile('GAME',{source:input.source||'menu_global'});
        actions.push(pauseAllDoctoralSandboxRuns());actions.push(podcastManager.pauseAll());actions.push(pauseDocumentWorkers());
        const unloaded_models=await unloadOllamaModels(),gpu_power=await setGpuPowerProfile('GAME'),windows_power=await setWindowsPowerProfile('GAME'),paused=actions.flatMap(item=>item.paused||[]),state=setResourceProfile('GAME',{source:input.source||'menu_global',paused_workloads:paused}),full_shutdown=scheduleFullGameShutdown();
        return reply(res,200,{success:true,state,actions,unloaded_models,gpu_power,windows_power,full_shutdown,summary:`Mode Jeu total lancé : ${paused.length} production(s) sauvegardée(s). AIOS, Ollama et Docker vont s'arrêter dans quelques secondes. Utilisez le raccourci « AIOS - Hybride » pour reprendre.`});
      }
      setResourceProfile(profile,{source:input.source||'menu_global'});
      const gpu_power=await setGpuPowerProfile(profile),windows_power=await setWindowsPowerProfile(profile);
      if(previous.gaming_enabled){for(const item of previous.paused_workloads||[])try{if(item.type==='doctoral_sandbox'){resumeDoctoralSandboxRun(item.id);resumed.push(item)}else if(item.type==='podcast'){podcastManager.start(item.id);resumed.push(item)}}catch{};clearGamePausedWorkloads();queuePendingReports({limit:1});queuePendingRagIndexes({limit:1})}
      const launch=profile==='PERFORMANCE'?{reports:queuePendingReports({limit:1}),rag:queuePendingRagIndexes({limit:1})}:null,state=setResourceProfile(profile,{source:input.source||'menu_global',paused_workloads:[]}),labels={PERFORMANCE:'Performance',HYBRID:'Hybride',ECO:'Éco'};
      return reply(res,200,{success:true,state,resumed,gpu_power,windows_power,launch,summary:`Mode ${labels[profile]} actif · plan Windows ${windows_power.applied?'appliqué':'non appliqué'} · plafond GPU ${gpu_power.requested_watts} W${gpu_power.applied?' appliqué':' demandé mais non appliqué'}.`});
    }catch(error){return reply(res,400,{success:false,error:'Profil de ressources indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/resource-governor/game-mode' || url.pathname === '/voice-api/resource-governor/game-mode')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{
      const input=await readJson(req),enabled=input.enabled===true,previous=getResourceGovernorState(),actions=[];
      if(enabled&&previous.gaming_enabled)return reply(res,200,{success:true,state:previous,already_active:true,summary:'Mode Jeu déjà actif.'});
      if(!enabled&&!previous.gaming_enabled)return reply(res,200,{success:true,state:previous,already_normal:true,summary:'AIOS est déjà en mode normal.'});
      if(enabled){
        setGamingMode(true,{source:input.source||'centre_controle'});
        actions.push(pauseAllDoctoralSandboxRuns());actions.push(podcastManager.pauseAll());actions.push(pauseDocumentWorkers());
        const unloaded_models=await unloadOllamaModels(),gpu_power=await setGpuPowerProfile('GAME'),windows_power=await setWindowsPowerProfile('GAME'),paused=actions.flatMap(item=>item.paused||[]),full_shutdown=scheduleFullGameShutdown();
        return reply(res,200,{success:true,state:setGamingMode(true,{source:input.source||'centre_controle',paused_workloads:paused}),actions,unloaded_models,gpu_power,windows_power,full_shutdown,summary:`Mode Jeu total lancé : AIOS, Ollama et Docker vont s'arrêter dans quelques secondes. Reprise par le raccourci « AIOS - Hybride » du Bureau.`});
      }
      setGamingMode(false,{source:input.source||'centre_controle'});
      const gpu_power=await setGpuPowerProfile('AI_SAFE'),resumed=[];
      for(const item of previous.paused_workloads||[])try{if(item.type==='doctoral_sandbox'){resumeDoctoralSandboxRun(item.id);resumed.push(item)}else if(item.type==='podcast'){podcastManager.start(item.id);resumed.push(item)}}catch{}
      queuePendingReports({limit:1});queuePendingRagIndexes({limit:1});
      const state=clearGamePausedWorkloads();
      return reply(res,200,{success:true,state,resumed,gpu_power,summary:`Mode Jeu désactivé : profil GPU AIOS sûr ${gpu_power.applied?'appliqué':'non appliqué'}, ${resumed.length} travail(aux) repris.`});
    }catch(error){return reply(res,400,{success:false,error:'Mode Jeu indisponible ('+error.message+')'});}
  }
  // Redemarrage declenche depuis le centre de controle. La reponse part
  // avant l'arret : le module differe le declenchement.
  if (req.method === 'POST' && (url.pathname === '/api/control-center/restart' || url.pathname === '/voice-api/control-center/restart')) {
    try { return reply(res, 202, {success:true, ...gatewayRestart.request(await readJson(req))}); }
    catch (error) { return reply(res, 400, {success:false, error:'redémarrage refusé ('+error.message+')'}); }
  }
  // Redemarrage COMPLET (node + python + bail de ressource + GROBID),
  // distinct du redemarrage cible ci-dessus : voir full-restart.mjs.
  if (req.method === 'POST' && (url.pathname === '/api/control-center/full-restart' || url.pathname === '/voice-api/control-center/full-restart')) {
    try { return reply(res, 202, {success:true, ...fullRestart.request(await readJson(req))}); }
    catch (error) { return reply(res, 400, {success:false, error:'redémarrage complet refusé ('+error.message+')'}); }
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
  if (req.method === 'GET' && (url.pathname === '/centre-lecture' || url.pathname === '/centre-lecture.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});
    res.writeHead(200, podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC, 'centre-lecture.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/bureau-doctoral' || url.pathname === '/bureau-doctoral.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'bureau-doctoral.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/bureau-doctoral.css') {res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'bureau-doctoral.css')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/bureau-doctoral.js') {res.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'bureau-doctoral.js')).pipe(res)}
  if (req.method === 'GET' && (url.pathname === '/api/daily-desk' || url.pathname === '/voice-api/daily-desk')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,await dailyDesk.build({date:url.searchParams.get('date')||undefined,refresh:url.searchParams.get('refresh')==='1'}))}catch(error){return reply(res,500,{error:`bureau doctoral indisponible (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/daily-desk/plan' || url.pathname === '/voice-api/daily-desk/plan')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,plan:dailyDesk.savePlan(await readJson(req))})}catch(error){return reply(res,400,{error:`priorités refusées (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/daily-desk/complete' || url.pathname === '/voice-api/daily-desk/complete')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,priority:dailyDesk.complete(await readJson(req))})}catch(error){return reply(res,400,{error:`validation refusée (${error.message})`})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/daily-desk/worklog' || url.pathname === '/voice-api/daily-desk/worklog')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,getDoctoralWorklog())}catch(error){return reply(res,500,{error:`historique doctoral indisponible (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/daily-desk/worklog' || url.pathname === '/voice-api/daily-desk/worklog')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{return reply(res,200,{success:true,session:saveDoctoralWorkSession(await readJson(req)),worklog:getDoctoralWorklog()})}catch(error){return reply(res,400,{error:`temps doctoral refusé (${error.message})`})}
  }
  if (req.method === 'GET' && url.pathname === '/centre-lecture.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'centre-lecture.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/centre-lecture-driving.css') {
    res.writeHead(200, {'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'centre-lecture-driving.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/centre-lecture.js') {
    res.writeHead(200, {'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'centre-lecture.js')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/pdfjs/pdf.mjs' || url.pathname === '/pdfjs/pdf.worker.mjs')) {
    const asset=url.pathname.endsWith('pdf.worker.mjs')?'pdf.worker.mjs':'pdf.mjs';
    const assetPath=path.join(ROOT,'node_modules','pdfjs-dist','build',asset);
    if(!fs.existsSync(assetPath))return reply(res,404,{error:'moteur PDF.js indisponible'});
    res.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'private, max-age=86400','x-content-type-options':'nosniff'});return fs.createReadStream(assetPath).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/reading-center/prepare' || url.pathname === '/voice-api/reading-center/prepare')) {
    try{return reply(res,200,{success:true,...await universalDocumentReader.describe(url.searchParams.get('id'))})}catch(error){return reply(res,422,{success:false,error:`préparation impossible (${error.message})`})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/reading-center/render' || url.pathname === '/voice-api/reading-center/render')) {
    try {
      const prepared=await universalDocumentReader.prepare(url.searchParams.get('id'));if(!['pdf','image'].includes(prepared.mode))return reply(res,415,{error:prepared.message||'format non affichable'});
      const stat=fs.statSync(prepared.fullPath),types={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.bmp':'image/bmp','.tif':'image/tiff','.tiff':'image/tiff'},extension=path.extname(prepared.fullPath).toLowerCase();
      res.writeHead(200,{'content-type':types[extension]||'application/octet-stream','content-length':stat.size,'content-disposition':"inline; filename*=UTF-8''"+encodeURIComponent(path.basename(prepared.fullPath)),'x-content-type-options':'nosniff','cache-control':'private, max-age=3600'});return fs.createReadStream(prepared.fullPath).pipe(res);
    } catch(error){return reply(res,422,{error:`rendu impossible (${error.message})`})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/reading-center' || url.pathname === '/voice-api/reading-center')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,200,readingCenter.state())}catch(error){return reply(res,500,{error:`centre de lecture indisponible (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/reading-center/progress' || url.pathname === '/voice-api/reading-center/progress')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,200,{success:true,reading:readingCenter.updateProgress(await readJson(req))})}catch(error){return reply(res,400,{error:`progression refusée (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/reading-center/sync' || url.pathname === '/voice-api/reading-center/sync')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,200,readingCenter.syncRemote(await readJson(req)))}catch(error){return reply(res,400,{error:`synchronisation de lecture refusée (${error.message})`})}
  }  if (req.method === 'POST' && (url.pathname === '/api/reading-center/markers' || url.pathname === '/voice-api/reading-center/markers')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,201,{success:true,marker:readingCenter.addMarker(await readJson(req))})}catch(error){return reply(res,400,{error:`marqueur refusé (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/reading-center/passages' || url.pathname === '/voice-api/reading-center/passages')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,200,{success:true,decision:readingCenter.decideRobotPassage(await readJson(req))})}catch(error){return reply(res,400,{error:`décision refusée (${error.message})`})}
  }  if (req.method === 'POST' && (url.pathname === '/api/reading-center/voice-marker' || url.pathname === '/voice-api/reading-center/voice-marker')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,201,{success:true,marker:readingCenter.addVoiceMarker(await readJson(req))})}catch(error){return reply(res,400,{error:`commande vocale refusée (${error.message})`})}
  }
  if (req.method === 'DELETE' && (url.pathname === '/api/reading-center/markers' || url.pathname === '/voice-api/reading-center/markers')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,200,{success:true,marker:readingCenter.removeMarker(await readJson(req))})}catch(error){return reply(res,400,{error:`suppression refusée (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/reading-center/evidence' || url.pathname === '/voice-api/reading-center/evidence')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{return reply(res,200,{success:true,...readingCenter.prepareEvidence(await readJson(req))})}catch(error){return reply(res,400,{error:`transmission refusée (${error.message})`})}
  }
  if (req.method === 'GET' && (url.pathname === '/atelier-preuves' || url.pathname === '/atelier-preuves.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'atelier-preuves.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/matrice-argumentative' || url.pathname === '/matrice-argumentative.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'matrice-argumentative.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/argument-matrix' || url.pathname === '/voice-api/argument-matrix')) {
    try { return reply(res, 200, buildArgumentMatrix({refresh:url.searchParams.get('refresh') === '1'})); }
    catch (error) { return reply(res, 500, {error:`matrice argumentative indisponible (${error.message})`}); }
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
  if (req.method === 'GET' && (url.pathname === '/hypotheses' || url.pathname === '/hypotheses.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});
    res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'hypotheses.html')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/hypotheses.css') {res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'hypotheses.css')).pipe(res)}
  if (req.method === 'GET' && url.pathname === '/hypotheses.js') {res.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});return fs.createReadStream(path.join(PUBLIC,'hypotheses.js')).pipe(res)}
  if (req.method === 'POST' && (url.pathname === '/api/evidence-workshop/import-cloud-reading' || url.pathname === '/voice-api/evidence-workshop/import-cloud-reading')) {
    try { return reply(res, 201, {candidate:importCloudReadingCandidate(await readJson(req))}); }
    catch (error) { return reply(res, 400, {error:`import du passage refusé (${error.message})`}); }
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
  if (req.method === 'GET' && (url.pathname === '/api/zotero/reading-notes' || url.pathname === '/voice-api/zotero/reading-notes')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{success:false,error:'accès privé requis'});
    try{return reply(res,200,{success:true,...listZoteroReadingNotes()})}catch(error){return reply(res,500,{success:false,error:`fiches Zotero indisponibles (${error.message})`})}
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
  if (req.method === 'GET' && (url.pathname === '/maitrise-doctorale' || url.pathname === '/maitrise-doctorale.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(path.join(PUBLIC, 'maitrise-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/mastery' || url.pathname === '/voice-api/mastery')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{success:false,error:'accès privé requis'});
    try{return reply(res,200,doctoralMastery.dashboard())}catch(error){return reply(res,500,{success:false,error:`maîtrise indisponible (${error.message})`})}
  }
  if (req.method === 'POST' && (url.pathname === '/api/mastery/attempt' || url.pathname === '/voice-api/mastery/attempt')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès privé requis'});
    try{return reply(res,201,doctoralMastery.record(await readJson(req)))}catch(error){return reply(res,400,{success:false,error:error.message})}
  }
  if (req.method === 'GET' && (url.pathname === '/api/learning' || url.pathname === '/voice-api/learning')) {
    try { return reply(res, 200, getLearningState()); } catch (error) { return reply(res, 500, {error: 'apprentissage indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/learning/source-proposals' || url.pathname === '/voice-api/learning/source-proposals')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});
    try{return reply(res,200,learningSourceConsolidator.build({refresh:url.searchParams.get('refresh')==='1'}));}catch(error){return reply(res,500,{error:'consolidation indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/learning/source-adopt' || url.pathname === '/voice-api/learning/source-adopt')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès privé requis'});
    try{return reply(res,200,learningSourceConsolidator.adopt(await readJson(req)));}catch(error){return reply(res,400,{error:'rattachement refusé ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/learning/concept' || url.pathname === '/voice-api/learning/concept')) {
    try { return reply(res, 201, upsertLearningConcept(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'fiche refusée (' + error.message + ')'}); }
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/learning/review' || url.pathname === '/voice-api/learning/review')) {
    try { return reply(res, 200, recordLearningReview(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'révision refusée (' + error.message + ')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/learning/coach-session' || url.pathname === '/voice-api/learning/coach-session')) {
    try { return reply(res, 201, recordDailyCoachSession(await readJson(req))); } catch (error) { return reply(res, 400, {error: 'séance de coach refusée (' + error.message + ')'}); }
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
      const body = await readJson(req); const submitted = Array.isArray(body.articles) ? body.articles : (Array.isArray(body) ? body : []);
      const scoped = filterWatchIntake(submitted, {maxItems:8}); const articles = scoped.accepted;
      const pilotage = articles.length ? addArticles(articles, 'weekly_watch') : {success:true,added:0,updated:0,duplicates:0,total:getPilotageState().counts.articles};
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
        for (const item of acquiredItems.filter(value => value.downloaded && value.library_id)) { try { enqueueDocumentTranslation(item.library_id,{origin:'weekly_watch'}); } catch {} }
      }
      return reply(res, 200, {
        ...pilotage,
        library_references:library,
        acquisitions:{...acquisition,items:acquiredItems},
        pilotage_acquisition:pilotageAcquisition,
        watch_filter:scoped.summary,
        policy:{open_access_direct_pdf_only:true,paywall_bypass:false,human_validation_required:true,max_weekly_items:8,scope_policy:'V4_STRICT_H1_H4'}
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
      const sessions=nativeConversationMemory.listSessions({project,userId:'owner',limit:url.searchParams.get('limit')||80,query:url.searchParams.get('q')||''});
      return reply(res, 200, {
        success:true,
        project,
        session_id:sessionId,
        messages,
        sessions,
        memory_model:'thread_history_plus_shared_project_memory',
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
  if (req.method === 'POST' && (url.pathname === '/api/conversations/sync' || url.pathname === '/voice-api/conversations/sync')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès mémoire refusé'});
    try {
      const input=await readJson(req),project=safeConversationProject(input.project),sessionId=nativeSessionFor(project,input.session_id);
      const synchronization=nativeConversationMemory.syncMessages({project,userId:'owner',sessionId,messages:input.messages});
      const messages=nativeConversationMemory.recentMessages({project,userId:'owner',sessionId,turns:40});
      return reply(res,200,{success:true,project,session_id:sessionId,messages,synchronization,isolation:'project'});
    } catch(error) { return reply(res,400,{error:'synchronisation refusée ('+error.message+')'}); }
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
  if (req.method === 'GET' && (url.pathname === '/api/university-access' || url.pathname === '/voice-api/university-access')) {
    try { return reply(res, 200, universityAccessQueue.list()); }
    catch (error) { return reply(res, 500, {success:false,error:`file universitaire indisponible (${error.message})`}); }
  }
  if (req.method === 'PATCH' && (url.pathname === '/api/university-access' || url.pathname === '/voice-api/university-access')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    try { return reply(res, 200, universityAccessQueue.update(await readJson(req))); }
    catch (error) { return reply(res, 400, {success:false,error:error.message}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/metadata-robot' || url.pathname === '/voice-api/library/metadata-robot')) return reply(res,200,getLibraryMetadataRobotState());
  if (req.method === 'POST' && (url.pathname === '/api/library/metadata-robot/run' || url.pathname === '/voice-api/library/metadata-robot/run')) { if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'}); return reply(res,202,runLibraryMetadataRobot({reason:'manual_api'})); }
  if (req.method === 'PATCH' && (url.pathname === '/api/library/metadata' || url.pathname === '/voice-api/library/metadata')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    try { return reply(res,200,updateLibraryMetadata(await readJson(req))); }
    catch(error){return reply(res,400,{success:false,error:error.message});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/archive' || url.pathname === '/voice-api/library/archive')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    try { return reply(res,200,await archiveLibraryDocument(await readJson(req))); }
    catch(error){return reply(res,400,{success:false,error:error.message});}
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
  if (req.method === 'GET' && (url.pathname === '/api/library/translation-status' || url.pathname === '/voice-api/library/translation-status')) {
    try { return reply(res, 200, {success:true, translation:getDocumentTranslationStatus(url.searchParams.get('id'))}); }
    catch (error) { return reply(res, 400, {success:false, error:`statut de traduction indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/translate' || url.pathname === '/voice-api/library/translate')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    try {
      const input=await readJson(req);
      const result=await translateLibraryDocument(input.id,{timeoutMs:240000});
      return reply(res,200,result);
    } catch(error) {
      return reply(res,400,{success:false,error:`traduction impossible (${error.message})`});
    }
  }

  if (req.method === 'POST' && (url.pathname === '/api/library/translate-all' || url.pathname === '/voice-api/library/translate-all')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    if (libraryBatchTranslation.status === 'RUNNING') return reply(res,409,{success:false,error:'une traduction par lot est déjà en cours'});
    libraryBatchTranslation = { status:'RUNNING', started_at:new Date().toISOString(), finished_at:null, done:0, total:0, items:[] };
    try { libraryBatchTranslation.total = listLibrary().files.filter(f=>f.asset_kind==='scientific_source'&&!f.virtual_reference).length; } catch {}
    writeLibraryBatchState();
    (async () => {
      try {
        await translateAllEnglishDocuments(listLibrary, { timeoutMs:240000, onItem:(entry)=>{
          libraryBatchTranslation.done += 1;
          libraryBatchTranslation.items.push(entry);
          writeLibraryBatchState();
        }});
        libraryBatchTranslation.status = 'COMPLETE';
      } catch (error) {
        libraryBatchTranslation.status = 'ERROR';
        libraryBatchTranslation.error = error.message;
      }
      libraryBatchTranslation.finished_at = new Date().toISOString();
      writeLibraryBatchState();
    })();
    return reply(res,202,{success:true,message:'Traduction par lot lancée en arrière-plan.',status:libraryBatchTranslation});
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/translate-all/status' || url.pathname === '/voice-api/library/translate-all/status')) {
    return reply(res,200,{success:true,status:libraryBatchTranslation,automatic:getAutomaticTranslationStatus()});
  }
  if(req.method==='POST'&&(url.pathname==='/api/library/translations/audit'||url.pathname==='/voice-api/library/translations/audit')){if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});try{return reply(res,200,auditExistingTranslations());}catch(error){return reply(res,500,{success:false,error:`audit des traductions impossible (${error.message})`});}}
  if (req.method === 'POST' && (url.pathname === '/api/library/translation-auto/run' || url.pathname === '/voice-api/library/translation-auto/run')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{success:false,error:'accès refusé'});
    try {
      const recovery=recoverAutomaticTranslationQueue({retryFailed:true});
      const seeded=seedAutomaticTranslationQueue(listLibrary,{origin:'manual_auto_scan',retryFailed:true});
      setImmediate(()=>processAutomaticTranslationQueue({canRun:()=>{const rag=getLibraryRagStatus();return !rag.scheduler?.heavy_job&&!podcastManager.list().episodes.some(item=>['queued','analyzing','planning','scripting','auditing','audio','assembling'].includes(item.status));}}).catch(()=>{}));
      return reply(res,202,{success:true,recovery,seeded,message:'File de traduction prioritaire vérifiée. Les tâches interrompues ou en échec ont été replacées en file.',automatic:getAutomaticTranslationStatus()});
    } catch(error){return reply(res,400,{success:false,error:`traduction automatique impossible (${error.message})`});}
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
      const articulation=articulateReport(report,thesisHypotheses.read());
      report.thesis_relevance=report.thesis_relevance||{};
      report.thesis_relevance.legacy_hypothesis_links=report.thesis_relevance.hypothesis_links||[];
      report.thesis_relevance.hypothesis_links=articulation.links;
      report.hypothesis_articulation=articulation;
      return reply(res, 200, report);
    } catch (error) { return reply(res, 404, {error: 'rapport indisponible (' + error.message + ')'}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/library/report/enhance' || url.pathname === '/voice-api/library/report/enhance')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try { const input=await readJson(req),request=requestReportEnhancement(input.id),queue=queuePendingReportEnhancements({limit:1});return reply(res,202,{success:true,request,queue,message:request.complete?'Rapport déjà complet.':request.started?'Complément français et PDF annoté lancés.':'Complément placé dans la file sécurisée.'}); }
    catch(error){return reply(res,400,{success:false,error:'complément impossible ('+error.message+')'});}
  }
  if (req.method === 'GET' && (url.pathname === '/api/library/report/annotated' || url.pathname === '/voice-api/library/report/annotated')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});
    try { const item=resolveAnnotatedReportPdf(url.searchParams.get('id'));const stat=fs.statSync(item.path);res.writeHead(200,{'content-type':'application/pdf','content-length':stat.size,'content-disposition':`inline; filename*=UTF-8''${encodeURIComponent(item.name)}`,'cache-control':'private, no-store','x-aios-highlight-status':item.status});return fs.createReadStream(item.path).pipe(res); }
    catch(error){return reply(res,404,{error:'PDF surligné indisponible ('+error.message+')'});}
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
      const queue=queuePendingReports({limit:1});let translation_queue={queued:false,reason:'indisponible'};try{const id=result.reference?.library_id||libraryIdForPath(result.document?.source_path||'');if(id)translation_queue=enqueueDocumentTranslation(id,{origin:'university_reference_upload'});}catch{}
      return reply(res,201,{success:true,...result,queue,translation_queue,message:result.deduplicated?'Référence rattachée au fichier existant, sans doublon.':'PDF rattaché à la référence, placé en analyse et en détection de langue.'});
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
      let translation_queue={queued:false,reason:'indisponible'};try{translation_queue=enqueueDocumentTranslation(libraryIdForPath(result.source_path),{origin:'library_upload'});}catch{}
      return reply(res, 201, {success: true, document: result, queue, rag_queue, translation_queue,
        message: 'Document déposé. Rapport, indexation RAG et détection de langue automatiques; une traduction française prioritaire sera préparée si nécessaire.'});
    } catch (error) { return reply(res, 400, {success: false, error: error.message}); }
  }
  if (req.method === 'POST' && url.pathname === '/api/telegram-document') {
    try {
      const input = await readJson(req);
      const request = String(input.request || '').trim().slice(0, 10000);
      const project = safeConversationProject(input.project);
      if (!request) return reply(res, 400, {error: 'demande documentaire absente'});
      if (containsSensitiveDocumentData(request)) return reply(res, 400, {error: 'retirez les données personnelles, consentements ou verbatims non anonymisés'});
      const content = await localChat([{role:'user', content:buildDocumentPrompt(request, project)}], project, null, false, '', {});
      const document = await renderTelegramDocument({request, content, project, rendererPath:TELEGRAM_DOCUMENT_RENDERER, timeoutMs:120000});
      res.writeHead(200, {
        'content-type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-length':document.bytes.length,
        'content-disposition':`attachment; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
        'x-aios-document-sha256':document.sha256,
        'cache-control':'no-store',
        'x-content-type-options':'nosniff'
      });
      return res.end(document.bytes);
    } catch (error) { return reply(res, 503, {error:`création Word locale indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/conversation-documents' || url.pathname === '/voice-api/conversation-documents')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});
    try { const id=url.searchParams.get('id'); return reply(res,200,id?conversationDocumentFactory.get(id):conversationDocumentFactory.list()); }
    catch(error){ return reply(res,404,{error:`document conversationnel indisponible (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/conversation-documents/retry' || url.pathname === '/voice-api/conversation-documents/retry')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try { const input=await readJson(req); return reply(res,202,{success:true,job:conversationDocumentFactory.retry(input.id)}); }
    catch(error){ return reply(res,400,{success:false,error:`reprise impossible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/conversation-documents/file' || url.pathname === '/voice-api/conversation-documents/file')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});
    try {
      const item=conversationDocumentFactory.resolveFile(url.searchParams.get('id'),url.searchParams.get('format'));
      const stat=fs.statSync(item.path),type=item.format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      res.writeHead(200,{'content-type':type,'content-length':stat.size,'content-disposition':`attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`,'cache-control':'private, no-store'});
      return fs.createReadStream(item.path).pipe(res);
    } catch(error){ return reply(res,404,{error:`fichier indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/acces' || url.pathname === '/acces.html')) {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); return fs.createReadStream(EXTERNAL_ACCESS_PAGE).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/agora/health' || url.pathname === '/voice-api/agora/health')) {if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});return reply(res,200,await getAgoraHealth())}
  if (req.method === 'POST' && (url.pathname === '/api/agora/repair' || url.pathname === '/voice-api/agora/repair')) {if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});try{const input=await readJson(req),requested=Array.isArray(input.services)?input.services.filter(id=>AGORA_SERVICES[id]):['ollama','tts','stt'];return reply(res,200,await repairAgoraServices(requested.length?requested:['ollama','tts','stt']))}catch(error){return reply(res,500,{ok:false,error:`réparation Agora impossible (${error.message})`})}}  if (req.method === 'POST' && (url.pathname === '/api/transcribe' || url.pathname === '/voice-api/transcribe')) {
    try {
      const audio = await readBinary(req);
      if (!audio.length) return reply(res, 400, {error: 'audio absent'});
      const language = req.headers['x-language'] === 'en' ? 'en' : 'fr';
      const transcribe=()=>fetch('http://127.0.0.1:8788/transcribe',{method:'POST',headers:{'content-type':req.headers['content-type']||'audio/webm','x-language':language,'content-length':String(audio.length)},body:audio});
      let response;try{response=await transcribe()}catch(error){const recovery=await repairAgoraService('stt');if(!recovery.ok)throw error;response=await transcribe()}
      if(!response.ok){const firstBody=await response.json().catch(()=>({})),recovery=await repairAgoraService('stt');if(!recovery.ok)return reply(res,response.status,firstBody);response=await transcribe()}
      const body=await response.json();if(!response.ok)return reply(res,response.status,body);
      return reply(res, 200, body);
    } catch (error) { return reply(res, 503, {error: `transcription locale indisponible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/speech/config' || url.pathname === '/voice-api/speech/config')) return reply(res,200,{providers:ttsRegistry.publicConfig()});
  if (req.method === 'POST' && (url.pathname === '/api/speech' || url.pathname === '/voice-api/speech')) {
    try {
      const input = await readJson(req);
      const text = String(input.text || '').replace(/https?:\/\/\S+/g, '').replace(/[`*_#>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4400);
      if (!text) return reply(res, 400, {error: 'texte vocal absent'});
      const provider=String(input.provider||'local'),fallback=input.project==='anglais'?'en-GB-SoniaNeural':'fr-FR-RemyMultilingualNeural',voice=String(input.voice||fallback);
      let audio;try{audio=await ttsRegistry.synthesize({provider,voice,text})}catch(error){if(provider!=='local')throw error;const recovery=await repairAgoraService('tts');if(!recovery.ok)throw new Error(`voix locale indisponible après auto-réparation (${recovery.error||error.message})`);audio=await ttsRegistry.synthesize({provider,voice,text})}
      res.writeHead(200, {'content-type':'audio/mpeg','content-length':audio.length,'cache-control':'no-store','x-aios-tts-provider':provider});return res.end(audio);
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
  if (req.method === 'POST' && (url.pathname === '/api/writing/apply' || url.pathname === '/voice-api/writing/apply')) {
    try {
      const input = await readJson(req);
      const result = applyWritingStudioRewrite(input);
      return reply(res, 200, result);
    } catch (error) {
      const badInput = /confirmation humaine|chapitre manquant|texte original|texte révisé|archive_file|archive de génération|ne correspond plus|apparaît plusieurs fois/.test(String(error.message || ''));
      return reply(res, badInput ? 400 : 503, {error: `application au manuscrit refusée (${error.message})`});
    }
  }
  if (req.method === 'POST' && (url.pathname === '/api/writing/undo' || url.pathname === '/voice-api/writing/undo')) {
    try {
      const input = await readJson(req);
      const result = undoWritingStudioRewrite(input);
      return reply(res, 200, result);
    } catch (error) {
      const badInput = /confirmation humaine|introuvable|a changé depuis/.test(String(error.message || ''));
      return reply(res, badInput ? 400 : 503, {error: `annulation refusée (${error.message})`});
    }
  }
  if (req.method === 'GET' && (url.pathname === '/api/writing/operations' || url.pathname === '/voice-api/writing/operations')) {
    try {
      return reply(res, 200, {operations: listWritingStudioOperations(url.searchParams.get('chapter_id'))});
    } catch (error) { return reply(res, 500, {error: `registre indisponible (${error.message})`}); }
  }
  const voiceApiPath = url.pathname.replace(/^\/voice-api\//, '/api/');
  if (req.method === 'POST' && (voiceApiPath === '/api/chat' || voiceApiPath === '/api/analyze-screen' || voiceApiPath === '/api/jarvis' || voiceApiPath === '/api/jarvis/stream')) {
    try {
      const input = await readJson(req); const project = safeConversationProject(input.project);
      const nativeClient = input.client === 'native-app';
      const conversationSessionId = nativeSessionFor(project, input.session_id);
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
      const userText = messages.at(-1)?.content || '';
      const specialist=['director','researcher','pedagogue','critic'].includes(input.specialist)?input.specialist:'director';
      const specialistRules={director:'Coordonne la réponse et oriente vers le bon outil sans rigidité.',researcher:'Raisonne comme un chercheur doctoral exigeant; distingue sources, interprétations et hypothèses.',pedagogue:'Explique progressivement, utilise des exemples et vérifie la compréhension.',critic:'Cherche les présupposés, contradictions, limites et explications alternatives avec tact.'};
      const relatedConversations=nativeConversationMemory.relatedSessions({project,userId:'owner',query:userText,excludeSession:conversationSessionId,limit:4});
      if(relatedConversations.length)contextualMemory=(contextualMemory+'\nCONVERSATIONS LIÉES DU MÊME DOMAINE (pistes contextuelles, non probatoires) :\n'+relatedConversations.map(item=>`- ${item.title} : ${item.excerpt}`).join('\n')).slice(0,6000);
      contextualMemory=(`Spécialiste choisi : ${specialist}. ${specialistRules[specialist]}\n`+contextualMemory).slice(0,6000);
      const streamMode = voiceApiPath === '/api/jarvis/stream';
      const emit = event => { if (streamMode && !res.writableEnded && !res.destroyed) res.write(JSON.stringify(event)+'\n'); };
      if (streamMode) {
        res.writeHead(200, {'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-accel-buffering':'no'});
        emit({type:'status',label:'AIOS prépare la réponse'});
      }
      const actionResult = !image ? await liveActionAgent.execute({text:userText,project,messages}) : null;
      let conversationResult;
      if (actionResult?.handled) {
        conversationResult={answer:actionResult.answer,route:{mode:'action',model:null,label:'Action AIOS',agent:'Orchestrateur d’actions',reason:actionResult.action}};
        emit({type:'delta',delta:String(actionResult.answer||'')});
      } else {
        conversationResult=await localChat(messages, project, image, voiceApiPath === '/api/jarvis' || streamMode, contextualMemory, input.learner_profile || {}, streamMode ? delta=>emit({type:'delta',delta}) : null);
      }
      const answer=conversationResult.answer;
      try { archiveTurn(project, messages.at(-1)?.content, answer, input.learner_profile || {}); }
      catch (archiveError) { console.error(`Archive conversation indisponible : ${archiveError.message}`); }
      if (voiceApiPath === '/api/jarvis' || streamMode) {
        try { await mirrorTelegramTurn(project, messages.at(-1)?.content, answer); }
        catch (mirrorError) { console.error(`Miroir Telegram indisponible : ${mirrorError.message}`); }
      }
      if (conversationSessionId) {
        try {
          nativeConversationMemory.appendTurn({
            project,
            userId:'owner',
            sessionId:conversationSessionId,
            user:messages.at(-1)?.content,
            assistant:answer,
            inputType:input.input_type,
            specialist
          });
        } catch (memoryError) {
          console.error('Mémoire native indisponible : ' + memoryError.message);
        }
      }
      const claudeHandoff = suggestsClaudeHandoff(userText, project);
      const result = {
        answer,
        model:conversationResult.route?.model||null,
        route:conversationResult.route||null,
        session_id:conversationSessionId,
        specialist,
        related_conversations:relatedConversations,
        action:actionResult ? {type:actionResult.action,read_only:actionResult.read_only,actions:actionResult.actions || [],data:actionResult.data || null} : null,
        claude_handoff:claudeHandoff
      };
      if (streamMode) { emit({type:'done',...result}); return res.end(); }
      return reply(res, 200, result);
    } catch (error) {
      if (res.headersSent) { if (!res.writableEnded && !res.destroyed) res.end(JSON.stringify({type:'error',error:`UNVERIFIED — moteur local indisponible (${error.message}).`})+'\n'); return; }
      return reply(res, 503, {error: `UNVERIFIED — moteur local indisponible (${error.message}).`});
    }
  }
  reply(res, 404, {error: 'introuvable'});
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`AIOS Voice Console : http://127.0.0.1:${PORT}`);
  startDocumentReportWatcher();
  startLibraryMetadataRobot();
  setImmediate(()=>{try{auditExistingTranslations();}catch{}});
  startAutomaticTranslationWatcher(listLibrary,{canRun:isHeavyWorkAllowed});
  startDoctoralSandboxAutomation({chat:doctoralAnalysisChat,endpoint:OLLAMA});
  startLongProjectAutomation({sandboxDependencies:{chat:doctoralAnalysisChat,endpoint:OLLAMA}});
  const resourceTimer=setInterval(coordinateHeavyResources,2000);resourceTimer.unref?.();setTimeout(coordinateHeavyResources,1000).unref?.();
});

