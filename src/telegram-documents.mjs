import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

const DEFAULT_PYTHON = 'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';
const DEFAULT_OUTPUT_ROOT = 'Z:\\AIOS\\05_PRODUCTIONS\\AIOS_TELEGRAM';

const CREATION_VERBS = /\b(?:prépare(?:r)?|preparer|crée(?:r)?|creer|génère(?:r)?|generer|fais|faire|conçois|concevoir|produis|produire|rédige(?:r)?|rediger)\b/i;
const DOCUMENT_NOUNS = /\b(?:document|fiche|cahier\s+journal|préparation|preparation|exercice|séquence|sequence|séance|seance|rapport|synthèse|synthese|note|cours|évaluation|evaluation|questionnaire|support|compte\s+rendu|plan\s+de\s+travail)\b/i;
const SENSITIVE_DATA = /\b(?:noms?\s+(?:de\s+l['’]|d['’]|des?\s+)?élèves?|prénoms?\s+(?:de\s+l['’]|d['’]|des?\s+)?élèves?|lsu|identifiant\s+élève|donnée(?:s)?\s+personnelle(?:s)?\s+d['’]?élève|consentement\s+signé|verbatim\s+non\s+anonymisé|participant\s+identifiable)\b/i;

export function parseDocumentRequest(text) {
  const source = String(text || '').trim();
  const command = source.match(/^\/document(?:@\w+)?(?:\s+([\s\S]+))?$/i);
  if (command) return {requested: true, explicit: true, request: String(command[1] || '').trim()};
  if (CREATION_VERBS.test(source) && DOCUMENT_NOUNS.test(source)) return {requested: true, explicit: false, request: source};
  return {requested: false, explicit: false, request: ''};
}

export function containsSensitiveDocumentData(text) {
  return SENSITIVE_DATA.test(String(text || ''));
}

export function buildDocumentPrompt(request, project) {
  const common = `Crée le contenu complet d'un document Word répondant à la demande ci-dessous.
Écris directement le document en Markdown, sans préambule du type « voici » et sans commentaire sur ta méthode.
Commence par un titre de niveau 1 (#), puis utilise une hiérarchie claire de titres et des paragraphes rédigés.
N'utilise des listes que lorsqu'elles améliorent réellement la compréhension ; évite une succession de tirets.
Le document doit être autonome, exploitable et terminé. N'invente aucune source, citation, page, DOI, URL ou donnée.
Si une information devrait être vérifiée, écris explicitement UNVERIFIED. Distingue les informations issues d'une source des inférences.`;
  const special = {
    these: `Niveau attendu : doctorant en sciences sociales, style naturel et analytique. Ne transforme pas une inférence en résultat. Pour toute référence absente des éléments fournis, utilise un emplacement clairement marqué [source à vérifier] plutôt que d'inventer.`,
    enseignement: `Contexte : CM1-CM2. Si pertinent, prévois une version enseignant, une version élève et une version EBEP visant exactement la même compétence. La version EBEP ajoute de l'étayage (QCM, texte à trous, choix guidés, aides visuelles) sans donner directement les réponses. Respecte strictement les méthodes ou documents fournis et ne reconstitue jamais une page absente.`,
    anglais: `Adapte le document au niveau CECRL connu de l'apprenant. Les explications peuvent être bilingues si cela facilite l'apprentissage, sans annoncer un niveau définitif.`,
    personnel: `Produis un document pratique, clair et directement réutilisable, sans demander ni inclure de données sensibles.`,
    general: `Produis un document pratique, clair et directement réutilisable.`
  }[project] || `Produis un document pratique, clair et directement réutilisable.`;
  return `${common}\n${special}\n\nDemande :\n${String(request || '').trim()}`;
}

export function cleanDocumentContent(content) {
  return String(content || '')
    .replace(/\n+— AIOS ·[^\n]*\s*$/i, '')
    .trim();
}

function safeSegment(value, fallback = 'document') {
  const clean = String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 52);
  return clean || fallback;
}

function runRenderer(pythonPath, rendererPath, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonPath, [rendererPath], {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('génération Word : délai dépassé'));
    }, timeoutMs);
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`génération Word impossible (${stderr.trim() || `code ${code}`})`));
      resolve(stdout.trim());
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

export async function renderTelegramDocument({request, content, project, rendererPath, pythonPath = process.env.AIOS_DOCUMENT_PYTHON || DEFAULT_PYTHON, outputRoot = process.env.AIOS_DOCUMENT_OUTPUT || DEFAULT_OUTPUT_ROOT, timeoutMs = 90000}) {
  if (!request || !content) throw new Error('demande ou contenu du document absent');
  if (!rendererPath || !fs.existsSync(rendererPath)) throw new Error('générateur Word introuvable');
  if (!fs.existsSync(pythonPath)) throw new Error('Python documentaire introuvable');

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const clock = now.toISOString().slice(11, 19).replace(/:/g, '');
  const projectDir = safeSegment(project, 'general');
  const targetDir = path.join(outputRoot, projectDir, day);
  fs.mkdirSync(targetDir, {recursive: true});
  const baseName = `${clock}-${safeSegment(request)}`;
  const outputPath = path.join(targetDir, `${baseName}.docx`);
  const cleanContent = cleanDocumentContent(content);
  await runRenderer(pythonPath, rendererPath, {output_path: outputPath, project, request, content: cleanContent, generated_at: now.toISOString()}, timeoutMs);

  const bytes = fs.readFileSync(outputPath);
  if (bytes.length < 1000 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('le fichier Word produit est invalide');
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const metadata = {
    schema_version: '1.0',
    status: 'UNVERIFIED',
    generated_at: now.toISOString(),
    project,
    request,
    request_sha256: crypto.createHash('sha256').update(String(request), 'utf8').digest('hex'),
    document_sha256: sha256,
    document_path: outputPath,
    provenance: 'Contenu généré par le moteur local AIOS à partir de la demande Telegram. Relecture et validation des sources requises.'
  };
  fs.writeFileSync(`${outputPath}.meta.json`, JSON.stringify(metadata, null, 2), 'utf8');
  return {path: outputPath, fileName: path.basename(outputPath), bytes, sha256, metadata};
}
