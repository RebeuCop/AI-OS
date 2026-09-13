import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const page = read('voice-console/pilotage.html');
const library = read('voice-console/bibliotheque.html');
const universe = read('voice-console/univers.html');
const server = read('src/voice-console.mjs');

for (const marker of ['id="readingList"', 'id="taskList"', 'id="timeline"', "const pilotageApi='/voice-api/pilotage'", 'href="/univers"']) {
  assert.ok(page.includes(marker), `pilotage.html incomplet: ${marker}`);
}
assert.ok(!library.includes('<section class="pilotage" id="pilotage">'), 'le pilotage reste intégré à la bibliothèque');
assert.ok(!library.includes("const pilotageApi='/voice-api/pilotage'"), 'le script de pilotage reste intégré à la bibliothèque');
assert.ok(library.includes('href="/pilotage"'), 'la bibliothèque ne pointe pas vers le pilotage séparé');
assert.ok(!universe.includes('/bibliotheque#pilotage'), 'l’univers pointe encore vers l’ancien pilotage intégré');
for (const link of ['/pilotage', '/pilotage#readingList', '/pilotage#taskList', '/pilotage#timeline']) {
  assert.ok(universe.includes(`href="${link}"`), `lien univers manquant: ${link}`);
}
assert.ok(server.includes("url.pathname === '/pilotage'"), 'route /pilotage absente');
assert.ok(server.includes("path.join(PUBLIC, 'pilotage.html')"), 'pilotage.html non servi');
console.log('Pilotage page contract: OK');
