import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

export const MANUSCRIPT_ROOT = process.env.AIOS_MANUSCRIPT_ROOT || 'Z:\\AIOS\\05_PRODUCTIONS\\Manuscrit';
const ARCHIVE_ROOT = process.env.AIOS_MANUSCRIPT_ARCHIVE || 'Z:\\AIOS\\99_ARCHIVES\\manuscript-versions';
const QUARTO = process.env.AIOS_QUARTO || 'Z:\\AIOS\\outils\\quarto\\bin\\quarto.exe';
const CONFIG = path.join(MANUSCRIPT_ROOT, 'manuscript.json');
const BIBLIOGRAPHY = path.join(MANUSCRIPT_ROOT, 'references.bib');
const OUTPUT = path.join(MANUSCRIPT_ROOT, '_site');
const MAX_CHAPTER_BYTES = 2 * 1024 * 1024;

export const MANUSCRIPT_CHAPTERS = Object.freeze([
  {id:'accueil', title:'Page de titre et projet', file:'index.qmd'},
  {id:'introduction', title:'Introduction', file:'chapitres/01_introduction.qmd'},
  {id:'problematique', title:'Problématique', file:'chapitres/02_problematique.qmd'},
  {id:'cadre-theorique', title:'Cadre théorique', file:'chapitres/03_cadre_theorique.qmd'},
  {id:'methodologie', title:'Méthodologie', file:'chapitres/04_methodologie.qmd'},
  {id:'resultats', title:'Résultats et analyses', file:'chapitres/05_resultats.qmd'},
  {id:'discussion', title:'Discussion', file:'chapitres/06_discussion.qmd'},
  {id:'conclusion', title:'Conclusion', file:'chapitres/07_conclusion.qmd'},
  {id:'references', title:'Références', file:'references.qmd'}
]);

function chapterFor(id) {
  const chapter = MANUSCRIPT_CHAPTERS.find(item => item.id === id);
  if (!chapter) throw new Error('chapitre inconnu');
  return chapter;
}
function safeChapterPath(chapter) {
  const target = path.resolve(MANUSCRIPT_ROOT, chapter.file);
  const root = path.resolve(MANUSCRIPT_ROOT) + path.sep;
  if (!target.startsWith(root)) throw new Error('chemin de chapitre refusé');
  return target;
}
function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); }
  catch { return {title:'Projet de thèse', formatting_status:'A_CONFIRMER'}; }
}
function bibliographyKeys() {
  try {
    return new Set([...fs.readFileSync(BIBLIOGRAPHY, 'utf8').matchAll(/@[A-Za-z]+\s*\{\s*([^,\s]+)/g)].map(match => match[1]));
  } catch { return new Set(); }
}
function citationsFor(text) {
  return [...new Set([...String(text).matchAll(/(?:^|[^\w])@([A-Za-z0-9_:.+-]+)/g)].map(match => match[1].replace(/[.,;!?]+$/, '')))];
}
function wordCount(text) {
  return (String(text).replace(/```[\s\S]*?```/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
}
function audit(chapters) {
  const known = bibliographyKeys();
  const used = new Set(chapters.flatMap(item => item.citations));
  const missing = [...used].filter(key => !known.has(key)).sort();
  const unused = [...known].filter(key => !used.has(key)).sort();
  return {
    status: missing.length ? 'PARTIAL' : (used.size ? 'VERIFIED' : 'UNVERIFIED'),
    bibliography_keys: known.size,
    cited_keys: used.size,
    used_keys: [...used].sort(),
    unused_keys: unused,
    missing_keys: missing,
    note: missing.length ? 'Certaines citations ne correspondent à aucune entrée bibliographique.' : 'Les clés citées existent dans la bibliographie; les passages et pages restent à contrôler séparément.'
  };
}
function chapterSummary(chapter) {
  const file = safeChapterPath(chapter);
  const exists = fs.existsSync(file);
  const content = exists ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '';
  const stat = exists ? fs.statSync(file) : null;
  return {...chapter, exists, words:wordCount(content), citations:citationsFor(content), updated_at:stat?.mtime?.toISOString() || null};
}

export function getManuscriptState() {
  const chapters = MANUSCRIPT_CHAPTERS.map(chapterSummary);
  return {
    config: readConfig(),
    chapters,
    totals: {words:chapters.reduce((sum, item) => sum + item.words, 0), chapters:chapters.length},
    evidence: audit(chapters),
    outputs: listOutputs(),
    privacy_notice: 'Ne jamais verser ici les données brutes identifiantes, consentements ou informations participantes non anonymisées.'
  };
}

export function getManuscriptChapter(id) {
  const chapter = chapterFor(id);
  const file = safeChapterPath(chapter);
  const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '';
  return {...chapter, content, words:wordCount(content), citations:citationsFor(content)};
}

export function saveManuscriptChapter({id, content}) {
  const chapter = chapterFor(String(id || ''));
  const text = String(content ?? '');
  if (!text.trim()) throw new Error('contenu vide refusé');
  if (Buffer.byteLength(text, 'utf8') > MAX_CHAPTER_BYTES) throw new Error('chapitre trop volumineux');
  const target = safeChapterPath(chapter);
  fs.mkdirSync(path.dirname(target), {recursive:true});
  if (fs.existsSync(target)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const destination = path.join(ARCHIVE_ROOT, stamp, chapter.file);
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.copyFileSync(target, destination);
  }
  fs.writeFileSync(target, text.replace(/\r\n/g, '\n'), 'utf8');
  return {saved:true, chapter:getManuscriptChapter(chapter.id), evidence:getManuscriptState().evidence};
}

function listOutputs() {
  if (!fs.existsSync(OUTPUT)) return [];
  return fs.readdirSync(OUTPUT, {withFileTypes:true})
    .filter(item => item.isFile() && /\.(html|docx|pdf|epub)$/i.test(item.name))
    .map(item => ({name:item.name, size:fs.statSync(path.join(OUTPUT, item.name)).size}))
    .sort((a,b) => a.name.localeCompare(b.name));
}

export function renderManuscript(format = 'html') {
  const allowed = new Set(['html','docx']);
  if (!allowed.has(format)) throw new Error('format de sortie refusé');
  if (!fs.existsSync(QUARTO)) throw new Error('Quarto local introuvable');
  const result = spawnSync(QUARTO, ['render', MANUSCRIPT_ROOT, '--to', format], {
    cwd:MANUSCRIPT_ROOT, encoding:'utf8', timeout:180000, windowsHide:true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'échec du rendu').trim().slice(-2000));
  return {rendered:true, format, outputs:listOutputs(), log:String(result.stdout || '').trim().slice(-2000)};
}

export function resolveManuscriptOutput(name) {
  const safeName = path.basename(String(name || ''));
  if (!safeName || safeName !== name || !/\.(html|docx|pdf|epub)$/i.test(safeName)) throw new Error('sortie refusée');
  const target = path.resolve(OUTPUT, safeName);
  if (!target.startsWith(path.resolve(OUTPUT) + path.sep) || !fs.existsSync(target)) throw new Error('sortie introuvable');
  return target;
}

export const __test = {citationsFor, wordCount, audit, chapterFor};
