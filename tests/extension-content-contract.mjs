import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = 'Z:\\AIOS';
const voice = fs.readFileSync(`${root}\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\src\\voice-console.mjs`, 'utf8');
const ui = fs.readFileSync(`${root}\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\voice-console\\index.html`, 'utf8');
const graph = fs.readFileSync(`${root}\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\design\\claude-proposals\\propositions-accueil\\reseau-3d-webgl-v2-avec-repli.html`, 'utf8');

for (const id of ['question:central','hypothesis:h1','hypothesis:h2','hypothesis:h3','hypothesis:h4','theory:uses','theory:childhood','theory:families','actor:teachers','actor:parents','actor:pupils','method:multisite','method:longitudinal','posture:practitioner']) {
  assert.ok(voice.includes(`id:'${id}'`), `nœud doctoral absent : ${id}`);
}
assert.ok(ui.includes('id="englishDiagnostic"'), 'bouton de diagnostic anglais absent');
assert.ok(ui.includes('PROVISIONAL CEFR'), 'prudence CECRL absente');
assert.ok(graph.includes("fetch(`/voice-api/node-detail?id="), 'détails sémantiques du graphe non affichés');
assert.ok(graph.includes('Sources et traces'), 'provenance des fiches de nœud non affichée');
assert.ok(graph.includes('id="kindFilter"'), 'filtres de bibliothèque absents');
assert.ok(graph.includes('id="sourceLink"'), 'accès à la source externe absent');
assert.ok(graph.includes('id="talkLink"'), 'accès à la conversation contextualisée absent');
assert.ok(graph.includes('initWebGLPath'), 'rendu 3D WebGL absent');
assert.ok(graph.includes('initCanvas2DPath'), 'repli 2D absent');
for (const filter of ['all','these','teaching','personal','english']) assert.ok(graph.includes(`data-filter="${filter}"`), `vue ${filter} absente`);
assert.ok(voice.includes("from './knowledge-library.mjs'"), 'bibliothèque documentaire non intégrée au graphe');
assert.ok(!voice.includes('/library-document'), 'un téléchargement générique de documents locaux ne doit pas être exposé');

const templateRoot = `${root}\\05_PRODUCTIONS\\ENSEIGNEMENT\\TEETSH\\MODELES`;
for (const name of ['MODELE_CAHIER_JOURNAL_CM1_CM2.md','MODELE_FICHE_PREPARATION_CM1_CM2.md','MODELE_BILAN_HEBDOMADAIRE.md']) {
  const content = fs.readFileSync(`${templateRoot}\\${name}`, 'utf8');
  assert.ok(content.includes('DRAFT'), `${name} doit rester un brouillon`);
  assert.ok(!/nom de l[’']?élève\s*:/i.test(content), `${name} ne doit pas demander un nom d élève`);
}

console.log('extension content contract: OK');
