import fs from 'node:fs';
import path from 'node:path';

const REGISTRY = 'Z:\\AIOS\\03_CORPUS\\04_CLASSEMENT_BIBLIOTHEQUE.json';
export const CLASSIFICATION_SECTIONS = {
  intake: 'À classer',
  reading: 'À lire',
  university_access: 'Accès universitaire requis',
  fulltext: 'Textes intégraux disponibles',
  analyzed: 'Documents analysés',
  theory: 'Cadre théorique',
  history_ai: 'Histoire critique de l’IA',
  history_teaching: 'Histoire et transformations du métier enseignant',
  methods: 'Méthodologie',
  thesis_corpus: 'Corpus doctoral classé',
  working: 'Documents de travail',
  pilotage: 'Pilotage doctoral',
  manuscript: 'Rédaction et manuscrit'
};
const ALLOWED_ROLES = new Set(['source','working_document']);

function readRegistry() {
  try { const value = JSON.parse(fs.readFileSync(REGISTRY,'utf8')); return value && typeof value === 'object' ? value : {}; }
  catch { return {}; }
}
function writeRegistry(value) {
  fs.mkdirSync(path.dirname(REGISTRY),{recursive:true});
  const temporary = `${REGISTRY}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');
  fs.renameSync(temporary,REGISTRY);
}
function clean(value, limit=400) { return String(value||'').trim().slice(0,limit); }
function cleanTags(value) { return [...new Set((Array.isArray(value)?value:[]).map(v=>clean(v,80)).filter(Boolean))].slice(0,20); }

export function suggestClassification(file) {
  const value = `${file.name} ${file.relative_path}`.toLowerCase();
  const tags = (file.tags || file.linked_concepts || []).join(' ').toLowerCase();
  if (/(protocole|questionnaire|entretien|m[eé]thod|analyse qualitative|[eé]chantillon|terrain|grille.?observation|paille|mucchielli|blanchet|gotman|lazarsfeld)/i.test(`${value} ${tags}`)) return {section:'methods',reason:'Source méthodologique repérée par son titre, ses auteurs ou ses concepts.'};
  if (/(histoire[_ -]?ia|g[eé]n[eé]alogie[_ -]?ia|artificial intelligence history)/i.test(`${value} ${tags}`)) return {section:'history_ai',reason:'Source repérée pour la généalogie critique de l’intelligence artificielle.'};
  if (/(histoire[_ -]?(?:m[eé]tier[_ -]?)?enseign|instituteur|professeur[_ -]?des[_ -]?[eé]coles|professionnalisation[_ -]?enseign)/i.test(`${value} ${tags}`)) return {section:'history_teaching',reason:'Source repérée pour l’histoire et les transformations du métier enseignant.'};
  if (/(bourdieu|durkheim|weber|max weber|mauss|rabardel|proulx|jaur[eé]guiberry|appropriation|professionnalit[eé]|sociologie|sch[eè]mes?|gen[eè]se instrumentale|usages? et enjeux|cadre th[eé]orique)/i.test(`${value} ${tags}`)) return {section:'theory',reason:'Auteur, concept ou ouvrage structurant du cadre théorique repéré automatiquement.'};
  if (/(r[eé]tro.?planning|pilotage|suivi.?th[eè]se|manifeste.?provenance)/i.test(value)) return {section:'pilotage',reason:'Document de pilotage ou de gouvernance repéré par son titre.'};
  if (/(introduction|manuscrit|chapitre|conclusion|brouillon.?r[eé]daction)/i.test(value)) return {section:'manuscript',reason:'Texte de rédaction ou partie du manuscrit repéré par son titre.'};
  if (file.document_role === 'working_document') return {section:'working',reason:'Document de travail : il ne doit pas être présenté comme une source scientifique.'};
  return {section:'thesis_corpus',reason:'Source candidate : rattachement thématique à confirmer par le chercheur.'};
}

export function applyLibraryClassifications(files) {
  const registry = readRegistry();
  return files.map(file => {
    const suggestion = suggestClassification(file);
    const assignment = registry[file.id];
    if (!assignment) {
      const usefulness=Number(file.usefulness_percent);
      const priority=Number.isFinite(usefulness) ? (usefulness>=75?'high':usefulness>=45?'medium':'low') : (file.priority||'medium');
      // Une référence sans fichier garde la section fixée à sa création (section
      // explicite, accès universitaire requis ou à lire) ; le robot ne la
      // déplace pas, sa suggestion reste visible dans suggested_section.
      const section=file.asset_kind==='scientific_source'&&!file.virtual_reference ? suggestion.section : file.section;
      return {...file,section,section_label:CLASSIFICATION_SECTIONS[section]||file.section_label,priority,
        suggested_section:suggestion.section,suggestion_reason:suggestion.reason,
        classification:{section,document_role:file.document_role||'source',priority,tags:file.tags||[],classified_by:'robot',reversible:true},
        classification_source:'robot'};
    }
    const section = CLASSIFICATION_SECTIONS[assignment.section] ? assignment.section : file.section;
    return {...file,
      section, section_label: CLASSIFICATION_SECTIONS[section] || file.section_label,
      document_role: ALLOWED_ROLES.has(assignment.document_role) ? assignment.document_role : file.document_role,
      tags: assignment.tags || [], classification_note: assignment.note || '',
      priority: ['high','medium','low'].includes(assignment.priority) ? assignment.priority : (file.priority || null),
      classification: assignment, suggested_section:suggestion.section,suggestion_reason:suggestion.reason
    };
  });
}

export function classifyLibraryDocument(input) {
  if (input.human_confirmation !== true) throw new Error('confirmation humaine obligatoire');
  const id = clean(input.id,2000); if (!id) throw new Error('identifiant absent');
  const section = clean(input.section,80); if (!CLASSIFICATION_SECTIONS[section]) throw new Error('destination inconnue');
  const registry = readRegistry();
  if (section === 'intake') { delete registry[id]; writeRegistry(registry); return {success:true,id,section,removed:true}; }
  const previous = registry[id];
  registry[id] = {
    section,
    document_role: ALLOWED_ROLES.has(input.document_role) ? input.document_role : 'source',
    tags: cleanTags(input.tags), note: clean(input.note,1500),
    priority: ['high','medium','low'].includes(input.priority) ? input.priority : 'medium',
    classified_at: new Date().toISOString(), classified_by:'human_confirmed',
    previous_section: previous?.section || 'intake', reversible:true
  };
  writeRegistry(registry);
  return {success:true,id,...registry[id]};
}

export const LIBRARY_CLASSIFICATION_REGISTRY = REGISTRY;
