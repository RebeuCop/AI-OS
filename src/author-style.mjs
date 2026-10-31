import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

export const DEFAULT_AUTHOR_STYLE_PROFILE = 'Z:\\AIOS\\06_ASSISTANTS\\00_CORE\\AUTHOR_STYLE_PROFILE_ELYES.md';
export const DEFAULT_AUTHOR_SAMPLES_FILE = path.join(process.env.AIOS_LEARNING_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL', 'learning.json');

const STYLE_AWARE_ROLES = new Set(['academic_writing', 'thesis_review', 'thesis_director', 'text_humanization']);

// Textes réellement écrits par Elyès dans le module d'apprentissage : définitions
// personnelles des fiches et réponses de rappel. Selon la hiérarchie du profil,
// un échantillon récent prime sur le profil historique de 2017-2019.
export function loadAuthorSamples(filePath = process.env.AIOS_AUTHOR_SAMPLES_FILE || DEFAULT_AUTHOR_SAMPLES_FILE, {maxSamples = 6, maxChars = 2000} = {}) {
  let data;
  try { data = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')); } catch { return []; }
  const definitions = (Array.isArray(data?.concepts) ? data.concepts : [])
    .filter(item => String(item?.personal_definition || '').trim().split(/\s+/).length >= 12)
    .map(item => ({at: item.updated_at || '', origin: `définition personnelle — ${item.name}`, text: String(item.personal_definition).trim()}));
  const answers = (Array.isArray(data?.sessions) ? data.sessions : [])
    .filter(item => String(item?.learner_answer || '').trim().split(/\s+/).length >= 12)
    .map(item => ({at: item.reviewed_at || '', origin: 'réponse de rappel', text: String(item.learner_answer).trim()}));
  const samples = []; let used = 0;
  for (const sample of [...definitions, ...answers].sort((a, b) => String(b.at).localeCompare(String(a.at)))) {
    if (samples.length >= maxSamples || used >= maxChars) break;
    const text = sample.text.slice(0, Math.min(500, maxChars - used));
    samples.push({...sample, text}); used += text.length;
  }
  return samples;
}

function samplesBlock(samples) {
  if (!samples.length) return '';
  return `ÉCHANTILLONS RÉCENTS ÉCRITS PAR ELYÈS (prioritaires sur le profil historique ; à utiliser pour le rythme, le lexique et la manière de raisonner, jamais comme source ni comme contenu à recopier) :\n${samples.map(s => `- [${s.origin}] ${s.text}`).join('\n')}\n\n`;
}

export function loadAuthorStyleProfile(role, filePath = process.env.AIOS_AUTHOR_STYLE_PROFILE || DEFAULT_AUTHOR_STYLE_PROFILE, {samplesFile} = {}) {
  if (!STYLE_AWARE_ROLES.has(String(role || ''))) return '';
  try {
    const content = fs.readFileSync(filePath, 'utf8').trim();
    if (!content) return '';
    return (samplesBlock(loadAuthorSamples(samplesFile)) + content).slice(0, 14000);
  } catch {
    return '';
  }
}

// Version courte pour les prompts à budget serré : échantillons récents, puis
// l'instruction compacte (section 9), les défauts à corriger (6), les traits
// stables (3) et le lexique (4) du profil, dans cet ordre, jusqu'au budget.
// Auparavant, ces prompts recevaient seulement le début du fichier (sources,
// hiérarchie), sans l'instruction écrite pour le modèle.
function profileSection(content, number) {
  const match = content.match(new RegExp(`##\\s*${number}\\.[^\\n]*\\n+([\\s\\S]*?)(?=\\n##\\s+\\d+\\.|$)`));
  return match ? match[1].replace(/^>\\s?/gm, '').trim() : '';
}

export function loadCompactAuthorStyle(role, filePath = process.env.AIOS_AUTHOR_STYLE_PROFILE || DEFAULT_AUTHOR_STYLE_PROFILE, {samplesFile, maxChars = 3500} = {}) {
  if (!STYLE_AWARE_ROLES.has(String(role || ''))) return '';
  let content;
  try { content = fs.readFileSync(filePath, 'utf8').trim(); } catch { return ''; }
  if (!content) return '';
  let out = samplesBlock(loadAuthorSamples(samplesFile));
  const parts = [[9, 'Instruction'], [6, 'Défauts à corriger, jamais à imiter'], [3, 'Traits stables'], [4, 'Lexique']]
    .map(([n, label]) => [label, profileSection(content, n)]).filter(([, text]) => text);
  if (!parts.length) return (out + content).slice(0, maxChars);
  for (const [label, text] of parts) {
    const block = `${label} :\n${text}\n\n`;
    if (out.length + block.length > maxChars) { if (out.length < maxChars - 200) out += block.slice(0, maxChars - out.length); break; }
    out += block;
  }
  return out.trim();
}
