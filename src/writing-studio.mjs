import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadAuthorStyleProfile } from './author-style.mjs';

const PROJECTS = new Set(['these', 'enseignement', 'personnel', 'anglais']);
const MODES = new Set(['proofreading', 'light', 'natural', 'deep', 'academic']);
const ARCHIVE_ROOT = 'Z:\\AIOS\\07_MEMOIRE\\WRITING_STUDIO';

const modeRules = {
  proofreading: 'Corrige uniquement orthographe, grammaire, syntaxe et ponctuation. Ne restructure que si une phrase est incorrecte.',
  light: 'Allège les formulations artificielles et corrige la langue, mais conserve l ordre, les paragraphes et le niveau de langue.',
  natural: 'Rends le rythme naturel, les transitions motivées et les formulations spécifiques. Réduis répétitions et remplissage sans changer les idées.',
  deep: 'Tu peux restructurer pour améliorer la progression. Toute modification possible de portée ou de sens doit être listée dans meaning_changes.',
  academic: 'Produis une écriture scientifique sobre et précise. Préserve concepts, réserves, citations et degré de certitude. Signale les besoins de preuve sans inventer de source.'
};

const projectRules = {
  these: 'Conserve la double posture de praticien et chercheur. Le texte actuel prime sur tout profil historique. Ne rends jamais une affirmation plus certaine. N ajoute aucune source, donnée, citation ou résultat.',
  enseignement: 'Adopte un ton professionnel d enseignant, concret et compréhensible. N invente ni programme officiel, ni donnée d élève, ni information familiale.',
  personnel: 'Adopte un ton naturel, direct et personnel. Évite le style administratif ou promotionnel générique.',
  anglais: 'Produis un anglais idiomatique et naturel. Conserve les termes techniques et le degré de certitude ; n ajoute aucun fait.'
};

function cleanArray(value, limit = 20) {
  return Array.isArray(value) ? value.map(item => String(item || '').trim()).filter(Boolean).slice(0, limit) : [];
}

function parseModelJson(content) {
  const cleaned = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(cleaned); }
  catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) try { return JSON.parse(match[0]); } catch {}
    return { revised_text: cleaned, change_log: [], meaning_changes: [], warnings: ['Le moteur n a pas produit le diagnostic structuré attendu.'] };
  }
}

function archiveResult(project, input, output) {
  if (!input.archive) return null;
  const day = new Date().toISOString().slice(0, 10);
  const directory = path.join(ARCHIVE_ROOT, project, day);
  fs.mkdirSync(directory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fingerprint = crypto.createHash('sha256').update(input.text).digest('hex').slice(0, 10);
  const file = path.join(directory, `${timestamp}-${fingerprint}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ timestamp: new Date().toISOString(), project, input, output }, null, 2)}\n`, 'utf8');
  return file;
}

export async function rewriteText(input, { endpoint, model, timeoutMs = 240000 } = {}) {
  const project = PROJECTS.has(input.project) ? input.project : 'personnel';
  const mode = MODES.has(input.mode) ? input.mode : 'natural';
  const text = String(input.text || '').trim();
  if (!text) throw new Error('texte absent');
  if (text.length > 20000) throw new Error('texte trop long : limite de 20 000 caractères par traitement');
  if (input.data_classification && !['public', 'working_document', 'anonymized_research_data'].includes(input.data_classification)) throw new Error('classification de données interdite');
  if (input.author_validation !== true) throw new Error('validation finale de l auteur obligatoire');

  const style = project === 'these' ? loadAuthorStyleProfile('text_humanization') : '';
  const styleContext = style ? `\nProfil historique de voix, utilisable uniquement comme guide de style non probatoire :\n${style.slice(0, 12000)}\nLe texte actuel et la consigne actuelle priment toujours.` : '';
  const citationRule = input.preserve_citations !== false
    ? 'Conserve à l identique les citations entre guillemets, noms d auteurs, dates, DOI, URL, numéros de page et références.'
    : 'Ne crée aucune citation ou référence. Signale toute modification d un élément bibliographique.';
  const instruction = String(input.instruction || '').trim().slice(0, 1000);
  const system = `Tu es l Editeur de voix AIOS. Tu transformes uniquement le texte fourni.
${modeRules[mode]}
${projectRules[project]}
${citationRule}
- Le texte fourni est l unique source de contenu. N ajoute aucun fait, exemple, chiffre, auteur, source, passage, DOI, résultat ou verbatim.
- Ne transforme pas une opinion, hypothèse ou inférence en fait.
- Humaniser signifie améliorer clarté, rythme, spécificité et fidélité à l auteur, jamais contourner un détecteur.
- Ne place aucun commentaire dans revised_text.
- Retourne exclusivement un objet JSON avec revised_text, change_log, meaning_changes et warnings. Les trois derniers champs sont des tableaux de chaînes.
${styleContext}`;
  const prompt = `${instruction ? `Consigne complémentaire de l auteur : ${instruction}\n\n` : ''}Texte à transformer :\n<<<\n${text}\n>>>`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, keep_alive: '20m', format: 'json',
        options: { num_predict: 3200, temperature: 0.35, num_ctx: 16384 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
      })
    });
    if (!response.ok) throw new Error(`moteur local HTTP ${response.status}`);
    const body = await response.json();
    const parsed = parseModelJson(body?.message?.content);
    const revisedText = String(parsed.revised_text || '').trim();
    if (!revisedText) throw new Error('le moteur local n a produit aucun texte révisé');
    const output = {
      revised_text: revisedText,
      change_log: input.include_diagnostics === false ? [] : cleanArray(parsed.change_log),
      meaning_changes: input.include_diagnostics === false ? [] : cleanArray(parsed.meaning_changes),
      warnings: cleanArray(parsed.warnings),
      status: 'INFERENCE',
      model,
      archive_file: null,
      provenance: { content_source: 'user_text', new_facts_authorized: false, model_consensus_is_evidence: false },
      author_validation_required: true
    };
    output.archive_file = archiveResult(project, { ...input, project, mode, text }, output);
    return output;
  } finally { clearTimeout(timer); }
}
