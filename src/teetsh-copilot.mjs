import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_TEETSH_DRAFT_ROOT = 'Z:\\AIOS\\05_PRODUCTIONS\\ENSEIGNEMENT\\TEETSH\\BROUILLONS';
const ID_PATTERN = /^TEETSH_\d{8}_\d{6}_[A-F0-9]{4}$/;
const SENSITIVE_PATTERNS = [
  /\bINE\b/i, /date de naissance/i, /adresse (?:de l[’']?élève|postale)/i,
  /carnet de notes/i, /\bLSU\b/i, /mot de passe/i, /cookie/i,
  /(?:nom|prénom)\s+(?:de l[’']?élève|élève)/i
];

export function containsSensitiveStudentData(text) {
  return SENSITIVE_PATTERNS.some(pattern => pattern.test(String(text || '')));
}

export function buildTeetshPrompt(request) {
  return `Prépare un BROUILLON pour Teetsh à partir de cette demande :\n${request}\n\nStructure obligatoire : contexte et informations manquantes ; tableau des séances avec horaires, domaine, compétence, objectif, matériel et déroulement ; différenciation CM1/CM2 ; adaptation EBEP sur la même compétence ; évaluation ou bilan ; sources/pages effectivement fournies ; vérifications avant transfert. N invente aucun contenu de méthode, programme, page ou donnée d élève. N utilise aucun nom d élève, note, LSU ou diagnostic. Termine par : STATUT : DRAFT — validation humaine obligatoire, aucune écriture effectuée dans Teetsh.`;
}

function newDraftId(now = new Date()) {
  const compact = now.toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  return `TEETSH_${compact}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function saveTeetshDraft({request, content, root = DEFAULT_TEETSH_DRAFT_ROOT, now = new Date()}) {
  if (!String(request || '').trim()) throw new Error('demande Teetsh absente');
  if (containsSensitiveStudentData(request)) throw new Error('données sensibles ou identifiantes détectées ; brouillon refusé');
  const id = newDraftId(now);
  fs.mkdirSync(root, {recursive: true});
  const file = path.join(root, `${id}.md`);
  const document = `---\nid: ${id}\nstatus: DRAFT\napproval_required: true\nstudent_data_included: false\ncreated_at: ${now.toISOString()}\n---\n\n# Brouillon Teetsh\n\n## Demande\n\n${String(request).trim()}\n\n## Proposition AIOS\n\n${String(content || '').trim()}\n\n## Contrôle\n\n- [ ] Horaires et date vérifiés\n- [ ] Compétences et programme vérifiés\n- [ ] Pages de méthode effectivement fournies\n- [ ] Adaptation EBEP sur la même compétence\n- [ ] Aucune donnée personnelle d'élève\n- [ ] Validation humaine avant transfert\n`;
  fs.writeFileSync(file, document, 'utf8');
  return {id, file, status: 'DRAFT'};
}

export function approveTeetshDraft(id, root = DEFAULT_TEETSH_DRAFT_ROOT) {
  if (!ID_PATTERN.test(String(id || ''))) throw new Error('identifiant de brouillon invalide');
  const file = path.join(root, `${id}.md`);
  if (!fs.existsSync(file)) throw new Error('brouillon introuvable');
  const content = fs.readFileSync(file, 'utf8');
  if (!content.includes('status: DRAFT')) throw new Error('brouillon déjà traité ou statut invalide');
  fs.writeFileSync(file, content.replace('status: DRAFT', 'status: APPROVED_LOCAL'), 'utf8');
  return {id, file, status: 'APPROVED_LOCAL', external_write: false};
}

export function listTeetshDrafts(root = DEFAULT_TEETSH_DRAFT_ROOT, limit = 5) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter(name => ID_PATTERN.test(name.replace(/\.md$/, '')) && name.endsWith('.md')).map(name => {
    const file = path.join(root, name); const content = fs.readFileSync(file, 'utf8');
    return {id: name.slice(0, -3), status: content.match(/^status:\s*(\S+)/m)?.[1] || 'UNKNOWN', modified_at: fs.statSync(file).mtime.toISOString()};
  }).sort((a, b) => b.modified_at.localeCompare(a.modified_at)).slice(0, limit);
}

