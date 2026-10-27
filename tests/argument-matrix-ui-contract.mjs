import assert from 'node:assert/strict';
import fs from 'node:fs';

const html=fs.readFileSync(new URL('../voice-console/matrice-argumentative.html',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../src/voice-console.mjs',import.meta.url),'utf8');
assert.match(html,/aios-design-system\.css/);
assert.match(html,/aios-shell\.js/);
assert.match(html,/Matrice argumentative vivante/);
assert.match(html,/Carte de travail, pas verdict scientifique/);
assert.match(html,/voice-api\/argument-matrix/);
assert.match(html,/Soutiens potentiels/);
assert.match(html,/Objections et cas mixtes/);
assert.match(html,/Questions de terrain proposées/);
assert.match(server,/matrice-argumentative\.html/);
assert.match(server,/voice-api\/argument-matrix/);
assert.doesNotMatch(html,/sk-[A-Za-z0-9_-]{16,}/);
console.log('argument-matrix-ui-contract: ok');
