import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { resolveAgentContext } from './agent-router.mjs';
import { modelForAgent, CROSS_FAMILY_MODELS } from './model-pool.mjs';
import { orchestrateThesisTask } from './director-orchestrator.mjs';
import {approveTeetshDraft, buildTeetshPrompt, containsSensitiveStudentData, listTeetshDrafts, saveTeetshDraft} from './teetsh-copilot.mjs';
import {createConversationMemory} from './conversation-memory.mjs';
import {createLongTermMemory} from './long-term-memory.mjs';
import {speechChunks, telegramChunks} from './telegram-delivery.mjs';
import {buildDocumentPrompt, containsSensitiveDocumentData, parseDocumentRequest, renderTelegramDocument} from './telegram-documents.mjs';
import {buildTelegramImageQuestion, selectTelegramImage, validateTelegramImage} from './telegram-images.mjs';
import {dispatchDueDoctoralReminders} from './doctoral-telegram-reminders.mjs';
import {createShutdownChallenge, parsePowerCommand, runPowerAction, verifyShutdownChallenge} from './power-control.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'aios-gateway.example.json');
const DEFAULT_STATE = path.join(process.env.LOCALAPPDATA || process.cwd(), 'AIOS', 'gateway-state.json');
const THESIS_KNOWLEDGE_MAP_PATH = process.env.AIOS_THESIS_KNOWLEDGE_MAP || 'Z:\\AIOS\\01_RECHERCHE\\THESE\\THESE_KNOWLEDGE_MAP.md';
const TELEGRAM_DOCUMENT_RENDERER = path.join(ROOT, 'scripts', 'render-telegram-docx.py');
const configPath = process.env.AIOS_GATEWAY_CONFIG || DEFAULT_CONFIG;
const config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
const instanceName = config.instance || 'central';
const conversationMemory = createConversationMemory({
  root: process.env.AIOS_CONVERSATION_ARCHIVE || 'Z:\\AIOS\\07_MEMOIRE\\CONVERSATIONS',
  channel: 'telegram',
  instance: instanceName,
  maxTurns: config.memory?.max_turns ?? 18
});
const longTermMemory = createLongTermMemory({
  root: process.env.AIOS_LONG_TERM_MEMORY || 'Z:\\AIOS\\07_MEMOIRE\\LONG_TERM'
});

function memoryProjectFor(project) {
  return ['these', 'enseignement', 'anglais', 'personnel'].includes(project) ? project : 'personnel';
}

const projectPrompts = {
  general: 'Mode general : aide a clarifier, planifier et repondre sans inventer.',
  these: 'Mode these : privilegie les sources identifiables, distingue source et inference et ne valide jamais une affirmation sans passage verifiable.',
  enseignement: 'Mode enseignement CM1-CM2 : propose des supports concrets, explicites et adaptables. Pour En route pour le français et En route pour les maths, travaille uniquement depuis les pages ou extraits fournis et n invente jamais le contenu de la méthode. Si pertinent, fournis une version enseignant, une version élève et une version EBEP visant strictement la même compétence avec davantage d étayage, sans donner les réponses.',
  anglais: 'Mode anglais adaptatif : échange principalement en anglais au niveau CECRL de travail. Préserve la fluidité, corrige au maximum trois points utiles par retour et utilise le français seulement pour débloquer ou expliquer une nuance. Une estimation de niveau reste provisoire.',
  personnel: 'Mode personnel : aide a organiser et rediger, sans executer d action externe ni demander de donnees sensibles.',
  technique: 'Mode technique : explique les choix, privilegie les solutions locales et signale les risques de securite.'
};
const systemPrompt = `Tu es AIOS, assistant local. Respecte strictement ces règles :
- ne présente jamais une affirmation non sourcée comme certaine ;
- distingue explicitement source, inférence et information non vérifiée ;
- n'invente jamais source, citation, page, DOI, lien ou résultat de consultation ;
- utilise uniquement VERIFIED, PARTIAL, INFERENCE, UNVERIFIED ou CONTRADICTED pour qualifier une preuve ;
- un consensus entre modèles n'est jamais une preuve ;
- demande une source identifiable avant de valider une information académique ou institutionnelle ;
- ne demande ni ne traite de données personnelles de participants, consentements ou données sensibles.
Réponds en français, de façon concise et utile.\nQuand un historique de conversation est fourni, utilise-le réellement pour comprendre les reprises, pronoms et demandes comme « continue », sans demander à l'utilisateur de répéter ce qui vient d'être dit. N'affirme toutefois jamais te souvenir d'un élément absent de cet historique.`;

function thesisKnowledgeContext() {
  try {
    const content = fs.readFileSync(THESIS_KNOWLEDGE_MAP_PATH, 'utf8').replace(/^\uFEFF/, '');
    return `\nRepères locaux de thèse (document de travail non probatoire ; ne pas le citer comme source) :\n${content.slice(0, 14000)}`;
  } catch {
    return '\nCarte de connaissances de thèse indisponible : ne suppose aucun axe ou choix de recherche non fourni dans la conversation.';
  }
}

function readState() {
  try {
    const state = JSON.parse(fs.readFileSync(process.env.AIOS_GATEWAY_STATE || DEFAULT_STATE, 'utf8').replace(/^﻿/, ''));
    return {
      telegram_user_ids: Array.isArray(state.telegram_user_ids) ? state.telegram_user_ids : [],
      projects: state.projects && typeof state.projects === 'object' ? state.projects : {},
      modes: state.modes && typeof state.modes === 'object' ? state.modes : {},
      english_profiles: state.english_profiles && typeof state.english_profiles === 'object' ? state.english_profiles : {},
      voice_preferences: state.voice_preferences && typeof state.voice_preferences === 'object' ? state.voice_preferences : {},
      conversation_sessions: state.conversation_sessions && typeof state.conversation_sessions === 'object' ? state.conversation_sessions : {},
      power_actions: state.power_actions && typeof state.power_actions === 'object' ? state.power_actions : {}
    };
  } catch { return {telegram_user_ids: [], projects: {}, modes: {}, english_profiles: {}, voice_preferences: {}, conversation_sessions: {}, power_actions: {}}; }
}
function writeState(state) { const target = process.env.AIOS_GATEWAY_STATE || DEFAULT_STATE; fs.mkdirSync(path.dirname(target), {recursive: true}); fs.writeFileSync(target, JSON.stringify(state, null, 2), {mode: 0o600}); }
function allowed(ids, userId) { return Array.isArray(ids) && ids.map(String).includes(String(userId)); }
function telegramAllowed(ids, userId) { return allowed(ids, userId) || allowed(readState().telegram_user_ids, userId); }
function projectFor(userId) { return config.fixed_project || readState().projects[String(userId)] || config.default_project || 'general'; }
function setProject(userId, project) {
  if (config.fixed_project) return false;
  const state = readState(); state.projects[String(userId)] = project; writeState(state); return true;
}
function modeFor(userId) { return readState().modes[String(userId)] || config.default_mode || 'discussion'; }
function setMode(userId, mode) { const state = readState(); state.modes[String(userId)] = mode; writeState(state); }
function voicePreferenceFor(userId) { return readState().voice_preferences[String(userId)] || 'auto'; }
function setVoicePreference(userId, preference) { const state = readState(); state.voice_preferences[String(userId)] = preference; writeState(state); }
function newSessionId() { return `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`; }
function sessionFor(userId, project = projectFor(userId)) {
  const state = readState(); const key = String(userId);
  if (!state.conversation_sessions[key]) {
    state.conversation_sessions[key] = conversationMemory.latestSession({project, userId}) || newSessionId();
    writeState(state);
  }
  return state.conversation_sessions[key];
}
function resetSession(userId) { const state = readState(); state.conversation_sessions[String(userId)] = newSessionId(); writeState(state); return state.conversation_sessions[String(userId)]; }
function resumeLatestSession(userId, project = projectFor(userId)) {
  const latest = conversationMemory.latestSession({project, userId});
  if (!latest) return null;
  const state = readState(); state.conversation_sessions[String(userId)] = latest; writeState(state); return latest;
}
function englishProfileFor(userId) { return readState().english_profiles[String(userId)] || {level: 'auto', goal: 'conversation', variant: 'british'}; }
function setEnglishProfile(userId, patch) {
  const state = readState(); const key = String(userId);
  state.english_profiles[key] = {...{level: 'auto', goal: 'conversation', variant: 'british'}, ...(state.english_profiles[key] || {}), ...patch};
  writeState(state); return state.english_profiles[key];
}
function modelFor(agent, interactionMode, text = '', project = 'general') { return modelForAgent(agent, interactionMode, config, text, project); }
function uncensoredAllowed(project) { return project === 'personnel' && config.instance === 'central' && config.llm?.allow_uncensored === true && Boolean(config.llm?.uncensored_model); }

function commandReply(text, project) {
  const normalized = text.trim().toLowerCase();
  const freeHelp = uncensoredAllowed(project) ? ' Mode personnel non censuré : /mode libre ou [LIBRE].' : '';
  const powerHelp = instanceName === 'central' && project === 'personnel' ? ' PC : /eteindre, puis confirmation par code ; /annuler_arret pour annuler.' : '';
  if (normalized === 'help' || normalized === '/help') return `AIOS local. Envoyez du texte, une image ou une note vocale. Document Word : /document votre demande. Modes : /mode compagnon pour parler naturellement, /mode discussion pour raisonner avec le directeur doctoral, /mode travail pour une mission approfondie. Profils ponctuels : [ANALYSE], [THEORIE], [METHODOLOGIE], [REDACTION].${freeHelp} Voix : /voix auto, /voix on ou /voix off. Conversation : /memoire, /nouvelle et /reprendre. Souvenirs durables : /retenir texte, /souvenirs, /modifier identifiant texte, /oublier identifiant, /restaurer identifiant. Anglais : /niveau A1-C2 ou auto, /objectif conversation|general|travel|professional|academic. Enseignement : /teetsh_aide.${powerHelp} Commandes : help, status.`;
  if (normalized === 'status') return `AIOS prêt. Conversation : ${config.llm.conversation_model || config.llm.model}. Analyse : ${config.llm.analysis_model || 'qwen3.5:9b-q8_0'}.${uncensoredAllowed(project) ? ` Mode personnel non censuré disponible : ${config.llm.uncensored_model}.` : ''} La création locale de documents Word est active ; aucune publication ou action externe n'est effectuée automatiquement.`;
  return null;
}

async function askAI(rawText, project = 'general', interactionMode = 'discussion', learnerProfile = {}, history = [], options = {}) {
  const max = config.security?.max_message_characters ?? 6000;
  const text = rawText.slice(0, max);
  const direct = commandReply(text, project);
  const agent = resolveAgentContext(project, text, interactionMode);
  const durableMemory = longTermMemory.context(memoryProjectFor(project));
  const englishContext = project === 'anglais' ? `\nProfil d apprentissage : niveau ${learnerProfile.level || 'auto'} ; objectif ${learnerProfile.goal || 'conversation'} ; variante ${learnerProfile.variant || 'british'}. Si le niveau est auto, adapte prudemment sans annoncer de niveau definitif.` : '';
  if (direct && !options.imageBase64) return direct;
  if (project === 'these' && interactionMode === 'work' && !options.skipOrchestration && !options.imageBase64) {
    try {
      const recentContext = boundedHistory(history, {maxMessages: 16, maxCharacters: 12000}).map(item => `${item.role === 'assistant' ? 'AIOS' : 'Utilisateur'} : ${item.content}`).join('\n');
      const result = await orchestrateThesisTask({prompt: `${recentContext ? `Contexte récent :\n${recentContext}\n\n` : ''}Demande actuelle : ${text}`, endpoint: config.llm.endpoint, model: modelFor(agent, interactionMode, text, project), timeout_ms: config.llm.timeout_ms ?? 300000, knowledge: `${thesisKnowledgeContext()}\n${durableMemory}`});
      return result.answer;
    } catch (error) {
      return `UNVERIFIED — orchestration locale indisponible (${error.message}).`;
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.llm.timeout_ms ?? 300000);
  try {
    const model = options.imageBase64 ? (config.llm?.vision_model || 'gemma3:12b-it-q4_K_M') : modelFor(agent, interactionMode, text, project);
    const currentUserMessage = {role: 'user', content: text};
    if (options.imageBase64) currentUserMessage.images = [options.imageBase64];
    let messages = [
      {role: 'system', content: systemPrompt + '\n' + (projectPrompts[project] || projectPrompts.general) + (project === 'these' ? thesisKnowledgeContext() : '') + (durableMemory ? `\n${durableMemory}` : '') + englishContext + '\nMode : ' + interactionMode + '\nAgent actif : ' + agent.id + '. ' + agent.instruction + (options.imageBase64 ? '\nAnalyse visuelle locale : décris uniquement ce qui est visible, distingue transcription, observation et inférence, signale tout texte illisible et ne fabrique jamais une source ou une citation. Ne reproduis pas inutilement les données personnelles éventuellement visibles.' : '') + (interactionMode === 'discussion' ? '\nConduis un véritable dialogue : réponds directement, explique clairement, questionne les prémisses et contredis avec tact lorsqu un raisonnement est fragile. Termine toujours ta phrase et ta réponse. Ne récite pas les règles de preuve si elles ne sont pas utiles à la réponse.' : '') + (interactionMode === 'companion' ? '\nIci, la conversation prime : parle comme un partenaire intelligent et accessible. Garde la rigueur en arriere-plan, mais n affiche aucun jargon de controle scientifique tant que la demande ne porte pas sur une preuve, une source ou un texte doctoral.' : '')},
      ...boundedHistory(history),
      currentUserMessage
    ];
    let answer = '';
    const maxPasses = Math.max(1, Math.min(Number(options.maxPasses || 3), 5));
    for (let pass = 0; pass < maxPasses; pass += 1) {
      const response = await fetch(config.llm.endpoint, {
        method: 'POST', signal: controller.signal,
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({model, stream: false, think: model.startsWith('qwen') ? false : undefined, keep_alive: options.imageBase64 ? (config.llm?.vision_keep_alive || '5m') : (config.llm.keep_alive || '30m'), options: {num_predict: Number(options.numPredict || (options.imageBase64 ? 1000 : (interactionMode === 'discussion' ? 760 : 1100)))}, messages})
      });
      if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
      const body = await response.json();
      const segment = body?.message?.content?.trim();
      if (segment) answer = answer ? `${answer}\n${segment}` : segment;
      if (body?.done_reason !== 'length' || !segment) break;
      console.log(`LLM: continuation automatique ${pass + 1}/${maxPasses - 1} (${instanceName})`);
      messages = [...messages, {role: 'assistant', content: segment}, {role: 'user', content: 'Continue exactement où tu t es arrêté. Termine la réponse sans répéter ce qui précède.'}];
    }
    return (answer || 'UNVERIFIED — le modèle n’a pas produit de réponse exploitable.') + `\n\n— AIOS · ${agent.id}${agent.skills.length ? ' · ' + agent.skills.join(', ') : ''}`;
  } catch (error) {
    return `UNVERIFIED — moteur local indisponible (${error.name === 'AbortError' ? 'délai dépassé' : error.message}).`;
  } finally { clearTimeout(timer); }
}

function boundedHistory(history, {maxMessages = 36, maxCharacters = 18000} = {}) {
  const selected = [];
  let characters = 0;
  for (let index = history.length - 1; index >= 0 && selected.length < maxMessages; index -= 1) {
    const item = history[index];
    const content = String(item?.content || '').slice(0, 5000);
    if (!content) continue;
    const remaining = maxCharacters - characters;
    if (remaining < 250) break;
    const kept = content.slice(0, remaining);
    selected.unshift({role: item.role === 'assistant' ? 'assistant' : 'user', content: kept});
    characters += kept.length;
  }
  return selected;
}

async function crossCheck(text, project) {
  const prompt = `Examine cette affirmation de facon critique : ${text}\nN invente aucune source, page, citation ou DOI. Indique ce qui devrait etre verifie dans une source primaire. Reponse concise.`;
  const results = await Promise.all(CROSS_FAMILY_MODELS.map(async model => {
    try {
      const response = await fetch(config.llm.endpoint, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({model, stream: false, think: model.startsWith('qwen') ? false : undefined, messages: [{role: 'system', content: systemPrompt + '\n' + (projectPrompts[project] || projectPrompts.general)}, {role: 'user', content: prompt}]})});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      return {model, text: (body?.message?.content || '').trim()};
    } catch (error) { return {model, text: `indisponible (${error.message})`}; }
  }));
  const findings = results.map(result => `• ${result.model} : ${result.text.slice(0, 850) || 'aucun resultat'}`).join('\n\n');
  return `CROSS-FAMILY CHECK\n\n${findings}\n\nStatut : UNVERIFIED. Un accord entre modeles ne constitue jamais une preuve. Pour passer a VERIFIED, il faut une source identifiable, un passage controle et une page ou un repere equivalent.`;
}
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function telegramCall(method, token, payload) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        signal: AbortSignal.timeout(method === 'getUpdates' ? 45000 : 30000),
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(payload)
      });
      const body = await response.json();
      if (body.ok) return body.result;
      const error = new Error(`Telegram ${method}: ${body.description || response.status}`);
      const retryAfter = Number(body?.parameters?.retry_after || 0);
      if (response.status === 429 && attempt < 3) {
        await wait(Math.max(1000, retryAfter * 1000));
        continue;
      }
      throw error;
    } catch (error) {
      lastError = error;
      const transient = error?.name === 'AbortError' || error?.name === 'TimeoutError' || error instanceof TypeError;
      if (!transient || attempt === 3) throw error;
      await wait(700 * attempt);
    }
  }
  throw lastError;
}

async function telegramUpload(method, token, fields, fileField, fileName, bytes, mimeType) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
  form.set(fileField, new Blob([bytes], {type: mimeType}), fileName);
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {method: 'POST', body: form});
  const body = await response.json();
  if (!body.ok) throw new Error(`Telegram ${method}: ${body.description || response.status}`);
  return body.result;
}

async function withTelegramAction(token, chatId, action, task) {
  const announce = () => telegramCall('sendChatAction', token, {chat_id: chatId, action}).catch(() => {});
  await announce();
  const heartbeat = setInterval(announce, 4000);
  try { return await task(); }
  finally { clearInterval(heartbeat); }
}

async function transcribeTelegramAudio(token, message, project) {
  const media = message.voice || message.audio;
  if (!media?.file_id) throw new Error('note vocale absente');
  const file = await telegramCall('getFile', token, {file_id: media.file_id});
  const download = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
  if (!download.ok) throw new Error(`téléchargement vocal HTTP ${download.status}`);
  const audio = Buffer.from(await download.arrayBuffer());
  const maxBytes = config.voice?.max_input_bytes ?? 20 * 1024 * 1024;
  if (!audio.length || audio.length > maxBytes) throw new Error('note vocale vide ou trop volumineuse');
  const endpoint = config.voice?.stt_endpoint || 'http://127.0.0.1:8788/transcribe';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {'content-type': message.voice ? 'audio/ogg' : (message.audio?.mime_type || 'application/octet-stream'), 'x-language': project === 'anglais' ? 'en' : 'fr', 'content-length': String(audio.length)},
    body: audio
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || `transcription HTTP ${response.status}`);
  const transcript = String(body.text || '').trim();
  if (!transcript) throw new Error('aucune parole reconnue');
  return transcript;
}

async function downloadTelegramImage(token, media) {
  const file = await telegramCall('getFile', token, {file_id: media.fileId});
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const download = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, {signal: AbortSignal.timeout(45000)});
      if (!download.ok) throw new Error(`téléchargement image HTTP ${download.status}`);
      const bytes = Buffer.from(await download.arrayBuffer());
      validateTelegramImage({byteLength: bytes.length, mimeType: media.mimeType, maxBytes: config.images?.max_input_bytes ?? 12 * 1024 * 1024});
      return bytes.toString('base64');
    } catch (error) {
      lastError = error;
      if (attempt === 3) break;
      await wait(700 * attempt);
    }
  }
  throw lastError;
}

async function synthesizeSpeech(input, project) {
  if (!input) throw new Error('réponse vocale vide');
  const endpoint = config.voice?.tts_endpoint || 'http://127.0.0.1:5050/v1/audio/speech';
  const voice = project === 'anglais'
    ? (config.voice?.english_voice || 'en-GB-SoniaNeural')
    : (config.voice?.french_voice || 'fr-FR-RemyMultilingualNeural');
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST', signal: AbortSignal.timeout(config.voice?.tts_timeout_ms ?? 45000),
        headers: {'content-type': 'application/json', authorization: `Bearer ${config.voice?.tts_api_key || 'aios-local-tts'}`},
        body: JSON.stringify({model: config.voice?.tts_model || 'tts-1', voice, input, response_format: 'mp3'})
      });
      if (!response.ok) throw new Error(`synthèse vocale HTTP ${response.status}`);
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new Error('synthèse vocale vide');
      return audio;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1200));
    }
  }
  throw lastError;
}

async function sendTelegramAnswer({token, chatId, answer, project, withVoice = false}) {
  for (const part of telegramChunks(answer)) await telegramCall('sendMessage', token, {chat_id: chatId, text: part});
  if (!withVoice) return;
  try {
    const parts = speechChunks(answer, config.voice?.max_spoken_characters ?? 520, config.voice?.max_voice_parts ?? 6);
    for (let index = 0; index < parts.length; index += 1) {
      const audio = await withTelegramAction(token, chatId, 'record_voice', () => synthesizeSpeech(parts[index], project));
      const caption = parts.length > 1 ? `Réponse vocale ${index + 1}/${parts.length}${index === parts.length - 1 ? ' · fin' : ''}` : undefined;
      try {
        await telegramUpload('sendVoice', token, {chat_id: chatId, ...(caption ? {caption} : {})}, 'voice', `reponse-aios-${index + 1}.mp3`, audio, 'audio/mpeg');
      } catch {
        await telegramUpload('sendAudio', token, {chat_id: chatId, title: caption || 'Réponse AIOS'}, 'audio', `reponse-aios-${index + 1}.mp3`, audio, 'audio/mpeg');
      }
    }
  } catch (error) {
    console.error(`Telegram vocal: ${error.message}`);
    await telegramCall('sendMessage', token, {chat_id: chatId, text: 'La réponse texte est disponible, mais la synthèse vocale est momentanément indisponible.'});
  }
}

function startLocalControlServer(token) {
  const instance = config.instance || 'central';
  const defaultPorts = {central: 8791, these: 8792, enseignement: 8793, anglais: 8794};
  const port = Number(process.env.AIOS_GATEWAY_HEALTH_PORT || defaultPorts[instance]);
  if (!port) return;
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, {'content-type': 'application/json'});
      return res.end(JSON.stringify({ok: true, instance, project: config.fixed_project || config.default_project || 'general'}));
    }
    if (req.method === 'POST' && req.url === '/mirror-conversation' && token) {
      let size = 0; const chunks = [];
      req.on('data', chunk => { size += chunk.length; if (size > 48000) req.destroy(); else chunks.push(chunk); });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const userText = String(payload.user || '').trim().slice(0, 7000);
          const answer = String(payload.answer || '').trim().slice(0, 14000);
          if (!userText || !answer) throw new Error('tour de conversation incomplet');
          const chatId = readState().telegram_user_ids[0];
          if (!chatId) throw new Error('aucun téléphone associé à ce bot');
          const project = config.fixed_project || config.default_project || 'personnel';
          const label = {these: 'Doctorat', enseignement: 'École', personnel: 'Personnel', anglais: 'Anglais'}[project] || project;
          const transcript = `AIOS Live · ${label}\n\nVous : ${userText}\n\nAIOS : ${answer}`;
          for (const part of telegramChunks(transcript)) await telegramCall('sendMessage', token, {chat_id: chatId, text: part});
          res.writeHead(200, {'content-type': 'application/json'}); res.end(JSON.stringify({success: true, project, chunks: telegramChunks(transcript).length}));
        } catch (error) {
          res.writeHead(400, {'content-type': 'application/json'}); res.end(JSON.stringify({success: false, error: error.message}));
        }
      });
      return;
    }
    if (instance === 'central' && req.method === 'POST' && req.url === '/supervisor-alert' && token) {
      let size = 0; const chunks = [];
      req.on('data', chunk => { size += chunk.length; if (size > 8192) req.destroy(); else chunks.push(chunk); });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const serviceLabels = {
            portal: 'Portail AIOS', ollama: 'Ollama', open_webui: 'Open WebUI',
            tailscale: 'Accès Tailscale', tts: 'Synthèse vocale',
            bot_personnel: 'Bot Personnel', bot_these: 'Bot Doctorat',
            bot_enseignement: 'Bot École', bot_anglais: 'Bot Anglais'
          };
          const eventLabels = {
            REPAIR_EXHAUSTED: 'Les trois tentatives locales de réparation ont échoué.',
            MANUAL_ATTENTION_REQUIRED: 'Le service demande une vérification humaine.'
          };
          const serviceId = String(payload.service_id || '');
          const event = String(payload.event || '');
          if (payload.source !== 'aios-supervisor' || !serviceLabels[serviceId] || !eventLabels[event]) throw new Error('alerte superviseur refusée');
          if (!/^[a-f0-9]{32}$/i.test(String(payload.event_id || ''))) throw new Error('identifiant d alerte invalide');
          const chatId = readState().telegram_user_ids[0];
          if (!chatId) throw new Error('aucun téléphone associé au bot personnel');
          const detected = payload.detected_at ? new Date(payload.detected_at).toLocaleString('fr-FR') : new Date().toLocaleString('fr-FR');
          const message = `⚠️ AIOS · intervention nécessaire\n\nService : ${serviceLabels[serviceId]}\nConstat : ${eventLabels[event]}\nDétection : ${detected}\n\nLe superviseur a arrêté les relances pour éviter une boucle. Les données de recherche n’ont pas été consultées ni modifiées.`;
          await telegramCall('sendMessage', token, {chat_id: chatId, text: message});
          res.writeHead(200, {'content-type': 'application/json'}); res.end(JSON.stringify({success: true, event_id: payload.event_id}));
        } catch (error) {
          res.writeHead(400, {'content-type': 'application/json'}); res.end(JSON.stringify({success: false, error: error.message}));
        }
      });
      return;
    }
    if (instance !== 'these' || !token) {
      res.writeHead(404, {'content-type': 'application/json'}); return res.end('{"error":"introuvable"}');
    }
    if (req.method !== 'POST' || req.url !== '/publish-watch') {
      res.writeHead(404, {'content-type': 'application/json'}); return res.end('{"error":"introuvable"}');
    }
    let size = 0; const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 64000) req.destroy(); else chunks.push(chunk);
    });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const report = String(payload.text || '').trim();
        if (!report || report.length > 50000) throw new Error('rapport absent ou trop volumineux');
        const chatId = readState().telegram_user_ids[0];
        if (!chatId) throw new Error('aucun téléphone associé au bot doctoral');
        const title = String(payload.title || 'Veille doctorale AIOS').slice(0, 120);
        const message = `${title}\n${new Date().toLocaleDateString('fr-FR')}\n\n${report}`;
        for (const part of telegramChunks(message)) await telegramCall('sendMessage', token, {chat_id: chatId, text: part});
        const archiveRoot = 'Z:\\AIOS\\07_MEMOIRE\\VEILLES_DOCTORALES';
        fs.mkdirSync(archiveRoot, {recursive: true});
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.writeFileSync(path.join(archiveRoot, `${stamp}.md`), `# ${title}\n\n${report}\n`, 'utf8');
        res.writeHead(200, {'content-type': 'application/json'}); res.end(JSON.stringify({success: true, chunks: telegramChunks(message).length}));
      } catch (error) {
        res.writeHead(400, {'content-type': 'application/json'}); res.end(JSON.stringify({success: false, error: error.message}));
      }
    });
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Santé ${instance} : http://127.0.0.1:${port}/health`);
    if (instance === 'these') console.log(`Veille doctorale Telegram : http://127.0.0.1:${port}/publish-watch`);
  });
}

async function startTelegram() {
  const settings = config.telegram;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!settings?.enabled) return console.log('Telegram: désactivé dans la configuration.');
  if (!token) return console.log('Telegram: token absent, connecteur non démarré.');
  const pairedUserIds = readState().telegram_user_ids;
  if ((!Array.isArray(settings.allowed_user_ids) || settings.allowed_user_ids.length === 0) && !settings.pairing_enabled && pairedUserIds.length === 0) return console.log('Telegram: liste autorisée vide, connecteur bloqué.');
  if (instanceName === 'these') {
    const dispatch = async () => {
      try {
        const chatId = readState().telegram_user_ids[0];
        if (!chatId) return;
        const result = await dispatchDueDoctoralReminders({send:(message)=>telegramCall('sendMessage',token,{chat_id:chatId,text:message})});
        if (result.sent) console.log(`Rappels doctoraux Telegram : ${result.sent} envoyé(s).`);
      } catch (error) { console.error(`Rappels doctoraux Telegram : ${error.message}`); }
    };
    await dispatch();
    setInterval(dispatch, 60 * 1000);
    console.log('Rappels doctoraux : surveillance active sur le bot de thèse.');
  }
  console.log('Telegram: long polling actif.');
  let offset = 0;
  while (true) {
    try {
      const updates = await telegramCall('getUpdates', token, {offset, timeout: 30, allowed_updates: ['message']});
      for (const update of updates) {
        offset = update.update_id + 1;
        const message = update.message;
        if (!message) continue;
        const pairCommand = String(message.text || '').match(/^\/pair\s+(.+)$/i);
        const pairCode = process.env[settings.pairing_code_env || 'AIOS_TELEGRAM_PAIRING_CODE'];
        if (!telegramAllowed(settings.allowed_user_ids, message.from?.id) && settings.pairing_enabled && pairCode && pairCommand && pairCommand[1] === pairCode) {
          const state = readState();
          if (!allowed(state.telegram_user_ids, message.from.id)) state.telegram_user_ids.push(String(message.from.id));
          writeState(state);
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Appareil associe a AIOS. Vous pouvez maintenant ecrire votre demande.'});
          continue;
        }
        if (!telegramAllowed(settings.allowed_user_ids, message.from?.id)) continue;
        let imageInput = false;
        let imageBase64 = null;
        const imageMedia = selectTelegramImage(message);
        if (imageMedia) {
          try {
            imageBase64 = await withTelegramAction(token, message.chat.id, 'typing', () => downloadTelegramImage(token, imageMedia));
            imageInput = true;
            message.text = buildTelegramImageQuestion(message);
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `🖼️ Image reçue. Analyse locale en cours dans le cerveau ${projectFor(message.from.id)}.`});
          } catch (error) {
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Je n’ai pas pu analyser cette image : ${error.message}`});
            continue;
          }
        }
        let voiceInput = false;
        if (!imageInput && !message.text && (message.voice || message.audio)) {
          try {
            const activeProject = projectFor(message.from.id);
            await telegramCall('sendChatAction', token, {chat_id: message.chat.id, action: 'typing'});
            message.text = await transcribeTelegramAudio(token, message, activeProject);
            voiceInput = true;
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `🎙️ J’ai compris : ${message.text.slice(0, 1200)}`});
          } catch (error) {
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Je n’ai pas pu transcrire ce vocal : ${error.message}`});
            continue;
          }
        }
        if (!message.text) continue;
        const powerCommand=imageInput ? null : parsePowerCommand(message.text);
        if(powerCommand){
          const personalPowerAllowed=instanceName==='central'&&projectFor(message.from.id)==='personnel';
          if(!personalPowerAllowed){
            await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:'Commande refusée : l’alimentation du PC est réservée au bot personnel, en mode Personnel.'});
            continue;
          }
          const key=String(message.from.id),state=readState();
          if(powerCommand.action==='request_shutdown'){
            const challenge=createShutdownChallenge({userId:key});
            state.power_actions[key]=challenge.record;writeState(state);
            await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:`⚠️ Arrêt du PC demandé. Les applications non enregistrées peuvent perdre leur travail.\n\nPour confirmer dans les deux minutes, envoyez exactement :\n/confirmer_arret ${challenge.code}\n\nPour abandonner : /annuler_arret`});
            continue;
          }
          if(powerCommand.action==='confirm_shutdown'){
            const verification=verifyShutdownChallenge(state.power_actions[key],{userId:key,code:powerCommand.code});
            delete state.power_actions[key];writeState(state);
            if(!verification.ok){
              const reason=verification.reason==='EXPIRED'?'Le code a expiré. Recommencez avec /eteindre.':'Code incorrect ou déjà utilisé. Aucun arrêt n’est programmé.';
              await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:reason});
              continue;
            }
            try{
              await runPowerAction('shutdown');
              await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:'Arrêt Windows confirmé et programmé dans deux minutes. Envoyez /annuler_arret avant l’expiration du délai pour l’annuler.'});
            }catch(error){
              await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:`L’arrêt n’a pas pu être programmé : ${error.message}`});
            }
            continue;
          }
          delete state.power_actions[key];writeState(state);
          try{
            await runPowerAction('cancel');
            await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:'Arrêt Windows annulé.'});
          }catch{
            await telegramCall('sendMessage',token,{chat_id:message.chat.id,text:'Aucun arrêt Windows en attente. La demande de confirmation a été effacée.'});
          }
          continue;
        }
        const projectCommand = message.text.match(/^\/projet\s+(these|enseignement|personnel|technique|anglais)$/i);
        if (projectCommand) {
          const project = projectCommand[1].toLowerCase();
          if (!setProject(message.from.id, project)) {
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Ce bot est réservé au projet : ${config.fixed_project}. Utilisez le bot correspondant pour changer de domaine.`});
          } else {
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Projet AIOS actif : ${project}. Vos messages suivants seront traites dans ce cadre.`});
          }
          continue;
        }
        const modeCommand = message.text.match(/^\/mode\s+(compagnon|discussion|travail|libre)$/i);
        if (modeCommand) {
          const requestedMode = modeCommand[1].toLowerCase();
          if (requestedMode === 'libre' && !uncensoredAllowed(projectFor(message.from.id))) {
            setMode(message.from.id, 'discussion');
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Mode libre refusé : il est strictement réservé au bot personnel. Ce bot reste en mode normal.'});
            continue;
          }
          const mode = requestedMode === 'compagnon' ? 'companion' : requestedMode === 'discussion' ? 'discussion' : requestedMode === 'libre' ? 'free' : 'work';
          setMode(message.from.id, mode);
          const messageByMode = {
            companion: 'Mode compagnon actif : échange naturel, mémoire doctorale conservée, formalisme scientifique seulement si vous le demandez.',
            discussion: 'Mode discussion actif : le directeur doctoral aide à raisonner et garde les repères scientifiques.',
            work: 'Mode travail actif : AIOS choisit Gemma ou Qwen selon la tâche.',
            free: 'Mode libre actif : Dolphin 3 répond avec des garde-fous de modèle réduits. Les règles AIOS de confidentialité, de provenance et de non-invention restent obligatoires.'
          };
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: messageByMode[mode]});
          continue;
        }
        const voiceCommand = message.text.match(/^\/voix\s+(on|off|auto)$/i);
        if (voiceCommand) {
          const preference = voiceCommand[1].toLowerCase();
          setVoicePreference(message.from.id, preference);
          const labels = {on: 'Toutes les réponses seront aussi vocales.', off: 'Les réponses resteront en texte.', auto: 'Un vocal recevra une réponse vocale ; un texte recevra une réponse texte.'};
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Mode vocal : ${preference}. ${labels[preference]}`});
          continue;
        }
        if (/^\/nouvelle(?:_conversation)?$/i.test(message.text)) {
          resetSession(message.from.id);
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Nouvelle conversation ouverte. La mémoire précédente reste archivée, mais elle ne sera pas injectée dans ce nouveau dialogue.'});
          continue;
        }
        if (/^\/reprendre$/i.test(message.text)) {
          const project = projectFor(message.from.id);
          const resumed = resumeLatestSession(message.from.id, project);
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: resumed ? 'Dernière conversation de ce bot reprise. Les autres cerveaux restent séparés.' : 'Aucune conversation antérieure n’est disponible pour ce bot.'});
          continue;
        }
        if (/^\/memoire$/i.test(message.text)) {
          const project = projectFor(message.from.id);
          const sessionId = sessionFor(message.from.id, project);
          const stats = conversationMemory.sessionStats({project, userId: message.from.id, sessionId});
          const last = stats.last_at ? new Date(stats.last_at).toLocaleString('fr-FR') : 'aucun échange archivé';
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Mémoire isolée active : bot ${instanceName}, cerveau ${project}. ${stats.turns} échange(s) archivé(s) dans la conversation active ; dernier échange : ${last}. Jusqu’à 18 échanges récents sont rechargés, dans une limite de contexte. Aucun historique d’un autre bot ou cerveau n’est chargé. Commandes : /nouvelle ou /reprendre.`});
          continue;
        }
        const rememberCommand = message.text.match(/^\/retenir(?:\s+([\s\S]+))?$/i);
        if (rememberCommand) {
          const project = memoryProjectFor(projectFor(message.from.id));
          if (!rememberCommand[1]?.trim()) {
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Indiquez le souvenir à conserver. Exemple : /retenir Je mobilise la professionnalité comme concept central.'});
          } else {
            try {
              const result = longTermMemory.remember({project, text:rememberCommand[1], human_confirmation:true, origin:`telegram:${instanceName}`});
              await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: result.duplicate ? `Ce souvenir existe déjà dans le cerveau ${project}.` : `Souvenir durable enregistré uniquement dans le cerveau ${project}. Identifiant : ${result.item.id}\nIl est privé, modifiable et ne constitue jamais une preuve.`});
            } catch (error) {
              await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Souvenir refusé : ${error.message}.`});
            }
          }
          continue;
        }
        if (/^\/souvenirs$/i.test(message.text)) {
          const project = memoryProjectFor(projectFor(message.from.id));
          const state = longTermMemory.list(project, {includeTrash:true});
          const lines = state.items.slice(0, 30).map(item => `${item.id} — ${item.text}`);
          const suffix = state.count > 30 ? `\n… et ${state.count - 30} autre(s), consultables dans Mémoire & archives.` : '';
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: lines.length ? `Souvenirs durables · ${project} (${state.count}/${state.max_items})\n\n${lines.join('\n')}${suffix}\n\nCorbeille récupérable : ${state.trash_count}.` : `Aucun souvenir durable dans le cerveau ${project}. Utilisez /retenir suivi du texte à conserver.`});
          continue;
        }
        const updateMemoryCommand = message.text.match(/^\/modifier\s+(mem-[a-z0-9-]+)\s+([\s\S]+)$/i);
        if (updateMemoryCommand) {
          const project = memoryProjectFor(projectFor(message.from.id));
          try {
            const result = longTermMemory.update({project, id:updateMemoryCommand[1], text:updateMemoryCommand[2], human_confirmation:true});
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Souvenir ${result.item.id} modifié dans le cerveau ${project}.`});
          } catch (error) { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text:`Modification refusée : ${error.message}.`}); }
          continue;
        }
        const forgetMemoryCommand = message.text.match(/^\/oublier\s+(mem-[a-z0-9-]+|tout)(?:\s+(CONFIRMER))?$/i);
        if (forgetMemoryCommand) {
          const project = memoryProjectFor(projectFor(message.from.id));
          try {
            const all = forgetMemoryCommand[1].toLowerCase() === 'tout';
            const result = longTermMemory.forget({project, id:all ? undefined : forgetMemoryCommand[1], all, confirmation:forgetMemoryCommand[2]});
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `${result.removed} souvenir(s) retiré(s) du cerveau ${project}. La suppression reste récupérable avec /restaurer identifiant.`});
          } catch (error) { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text:`Suppression refusée : ${error.message}. Pour tout retirer : /oublier tout CONFIRMER.`}); }
          continue;
        }
        const restoreMemoryCommand = message.text.match(/^\/restaurer\s+(mem-[a-z0-9-]+)$/i);
        if (restoreMemoryCommand) {
          const project = memoryProjectFor(projectFor(message.from.id));
          try {
            const result = longTermMemory.restore({project, id:restoreMemoryCommand[1]});
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text:`Souvenir ${result.item.id} restauré dans le cerveau ${project}.`});
          } catch (error) { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text:`Restauration impossible : ${error.message}.`}); }
          continue;
        }
        const levelCommand = message.text.match(/^\/niveau\s+(auto|a1|a2|b1|b2|c1|c2)$/i);
        if (levelCommand && projectFor(message.from.id) === 'anglais') {
          const profile = setEnglishProfile(message.from.id, {level: levelCommand[1].toUpperCase() === 'AUTO' ? 'auto' : levelCommand[1].toUpperCase()});
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Niveau de travail anglais : ${profile.level}. Il restera adaptable selon vos échanges.`});
          continue;
        }
        const goalCommand = message.text.match(/^\/objectif\s+(conversation|general|travel|professional|academic)$/i);
        if (goalCommand && projectFor(message.from.id) === 'anglais') {
          const profile = setEnglishProfile(message.from.id, {goal: goalCommand[1].toLowerCase()});
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Objectif anglais actif : ${profile.goal}.`});
          continue;
        }
        const crossCommand = message.text.match(/^\/croiser\s+(.+)$/i);
        if (crossCommand) {
          const reply = await crossCheck(crossCommand[1], projectFor(message.from.id));
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: reply.slice(0, 4000)});
          continue;
        }
        if (/^\/teetsh_aide$/i.test(message.text)) {
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Copilote Teetsh supervisé :\n/teetsh votre demande — crée un brouillon local\n/teetsh_liste — affiche les cinq derniers brouillons\n/teetsh_valider IDENTIFIANT — valide localement après relecture\nAucun mot de passe, aucune donnée d élève et aucune écriture automatique dans le compte Teetsh.'});
          continue;
        }
        if (/^\/teetsh_liste$/i.test(message.text)) {
          if (projectFor(message.from.id) !== 'enseignement') { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Cette commande est réservée au bot enseignement.'}); continue; }
          const drafts = listTeetshDrafts();
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: drafts.length ? drafts.map(item => `${item.id} — ${item.status}`).join('\n') : 'Aucun brouillon Teetsh local.'});
          continue;
        }
        const approveTeetshCommand = message.text.match(/^\/teetsh_valider\s+(TEETSH_\d{8}_\d{6}_[A-F0-9]{4})$/i);
        if (approveTeetshCommand) {
          if (projectFor(message.from.id) !== 'enseignement') { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Cette commande est réservée au bot enseignement.'}); continue; }
          try {
            const approved = approveTeetshDraft(approveTeetshCommand[1].toUpperCase());
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `${approved.id} validé localement. Statut APPROVED_LOCAL. Aucune écriture n a été effectuée dans Teetsh ; le transfert restera supervisé depuis le PC.`});
          } catch (error) { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Brouillon non validé : ${error.message}`}); }
          continue;
        }
        const teetshCommand = message.text.match(/^\/teetsh\s+([\s\S]+)$/i);
        if (teetshCommand) {
          if (projectFor(message.from.id) !== 'enseignement') { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Cette commande est réservée au bot enseignement.'}); continue; }
          const request = teetshCommand[1].trim();
          if (containsSensitiveStudentData(request)) { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Brouillon refusé : retirez les noms, résultats, LSU, identifiants ou données personnelles d élèves.'}); continue; }
          try {
            const content = await askAI(buildTeetshPrompt(request), 'enseignement', 'work');
            const draft = saveTeetshDraft({request, content});
            const preview = `${draft.id} créé — statut DRAFT.\n\n${content}\n\nRelisez puis envoyez /teetsh_valider ${draft.id}. Cette validation reste locale et ne modifie pas Teetsh.`;
            for (const part of telegramChunks(preview)) await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: part});
          } catch (error) { await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Brouillon Teetsh indisponible : ${error.message}`}); }
          continue;
        }
        const activeProject = projectFor(message.from.id);
        const sessionId = sessionFor(message.from.id, activeProject);
        const history = conversationMemory.recentMessages({project: activeProject, userId: message.from.id, sessionId});
        const userText = message.text.replace(/^\/aios\s*/i, '');
        const documentRequest = parseDocumentRequest(userText);
        if (documentRequest.requested && !documentRequest.request) {
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Indiquez ce que le document doit contenir. Exemple : /document Prépare une fiche de séance CM1 sur les fractions.'});
          continue;
        }
        if (documentRequest.requested && containsSensitiveDocumentData(documentRequest.request)) {
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: 'Document refusé : retirez les noms, identifiants, consentements, verbatims non anonymisés ou autres données permettant d’identifier un élève ou un participant.'});
          continue;
        }
        const savedMode = modeFor(message.from.id);
        const interactionMode = documentRequest.requested ? 'work' : (voiceInput && !['free', 'companion'].includes(savedMode) ? 'discussion' : savedMode);
        const modelInput = documentRequest.requested ? buildDocumentPrompt(documentRequest.request, activeProject) : userText;
        const aiOptions = documentRequest.requested
          ? {skipOrchestration: true, numPredict: 2200, maxPasses: 4}
          : (imageInput ? {skipOrchestration: true, imageBase64, numPredict: 1000, maxPasses: 3} : {});
        let reply;
        try {
          reply = await withTelegramAction(token, message.chat.id, documentRequest.requested ? 'upload_document' : 'typing', () => askAI(modelInput, activeProject, interactionMode, englishProfileFor(message.from.id), history, aiOptions));
        } catch (error) {
          console.error(`Telegram ${imageInput ? 'image' : 'answer'}: ${error.message}`);
          const received = imageInput ? 'J’ai bien reçu l’image, mais le modèle visuel local n’a pas terminé son analyse.' : 'Le moteur local n’a pas terminé la réponse.';
          await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `${received} Vous pouvez renvoyer la demande ; aucune donnée n’a été envoyée à un service d’IA externe. Détail : ${error.message}`});
          continue;
        }
        conversationMemory.appendTurn({project: activeProject, userId: message.from.id, sessionId, user: userText, assistant: reply, inputType: imageInput ? 'image' : (voiceInput ? 'voice' : 'text')});
        const voicePreference = voicePreferenceFor(message.from.id);
        const withVoice = voicePreference === 'on' || (voicePreference === 'auto' && voiceInput);
        if (documentRequest.requested) {
          try {
            const document = await withTelegramAction(token, message.chat.id, 'upload_document', () => renderTelegramDocument({
              request: documentRequest.request,
              content: reply,
              project: activeProject,
              rendererPath: TELEGRAM_DOCUMENT_RENDERER
            }));
            const caption = `Document Word AIOS prêt · ${activeProject}\nStatut : UNVERIFIED — à relire et valider\nEmpreinte : ${document.sha256.slice(0, 12)}`;
            await telegramUpload('sendDocument', token, {chat_id: message.chat.id, caption}, 'document', document.fileName, document.bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
            if (withVoice) await sendTelegramAnswer({token, chatId: message.chat.id, answer: 'Le document Word est prêt et joint à la conversation. Son contenu complet reste aussi archivé dans la mémoire de ce cerveau.', project: activeProject, withVoice: true});
          } catch (error) {
            console.error(`Telegram document: ${error.message}`);
            await telegramCall('sendMessage', token, {chat_id: message.chat.id, text: `Le fichier Word n’a pas pu être créé (${error.message}). Je vous envoie le contenu en texte pour ne pas perdre le travail.`});
            await sendTelegramAnswer({token, chatId: message.chat.id, answer: reply, project: activeProject, withVoice});
          }
          continue;
        }
        await sendTelegramAnswer({token, chatId: message.chat.id, answer: reply, project: activeProject, withVoice});
      }
    } catch (error) { console.error(`Telegram: ${error.message}`); await new Promise(resolve => setTimeout(resolve, 5000)); }
  }
}

async function discordRest(token, endpoint, payload) {
  const response = await fetch(`https://discord.com/api/v10${endpoint}`, {
    method: 'POST', headers: {authorization: `Bot ${token}`, 'content-type': 'application/json'}, body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`Discord HTTP ${response.status}`);
}

async function startDiscord() {
  const settings = config.discord;
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!settings?.enabled) return console.log('Discord: désactivé dans la configuration.');
  if (!token) return console.log('Discord: token absent, connecteur non démarré.');
  if (!Array.isArray(settings.allowed_user_ids) || settings.allowed_user_ids.length === 0) return console.log('Discord: liste autorisée vide, connecteur bloqué.');
  const gateway = await fetch('https://discord.com/api/v10/gateway/bot', {headers: {authorization: `Bot ${token}`}}).then(r => r.json());
  const ws = new WebSocket(`${gateway.url}?v=10&encoding=json`);
  let heartbeat;
  ws.addEventListener('message', async ({data}) => {
    const event = JSON.parse(data);
    if (event.op === 10) {
      heartbeat = setInterval(() => ws.send(JSON.stringify({op: 1, d: null})), event.d.heartbeat_interval);
      ws.send(JSON.stringify({op: 2, d: {token, intents: 37377, properties: {os: process.platform, browser: 'AIOS', device: 'AIOS'}}}));
      console.log('Discord: passerelle connectée.');
      return;
    }
    if (event.t !== 'MESSAGE_CREATE') return;
    const message = event.d;
    if (message.author?.bot || !allowed(settings.allowed_user_ids, message.author?.id)) return;
    const prefix = settings.command_prefix || '!aios';
    if (!message.content?.toLowerCase().startsWith(prefix.toLowerCase())) return;
    try {
      const reply = await askAI(message.content.slice(prefix.length).trim(), 'general', 'work');
      await discordRest(token, `/channels/${message.channel_id}/messages`, {content: reply.slice(0, 1900)});
    } catch (error) { console.error(`Discord: ${error.message}`); }
  });
  ws.addEventListener('close', () => { clearInterval(heartbeat); console.error('Discord: connexion fermée. Redémarrez la passerelle.'); });
  ws.addEventListener('error', () => console.error('Discord: erreur de connexion.'));
}

console.log(`AIOS Gateway — config: ${configPath}`);
startLocalControlServer(process.env.TELEGRAM_BOT_TOKEN);
await Promise.all([startTelegram(), startDiscord()]);















