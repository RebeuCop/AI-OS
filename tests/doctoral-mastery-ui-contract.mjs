import assert from 'node:assert/strict';
import fs from 'node:fs';

const page=fs.readFileSync(new URL('../voice-console/maitrise-doctorale.html',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../src/voice-console.mjs',import.meta.url),'utf8');
const shell=fs.readFileSync(new URL('../voice-console/aios-shell.js',import.meta.url),'utf8');

for(const marker of ['Carte de maîtrise doctorale','Glossaire du corpus','Carte mentale','Parcours de maîtrise','/voice-api/learning','/voice-api/thesis-links','Me l’expliquer pas à pas']) assert.ok(page.includes(marker),`page: ${marker}`);
for(const marker of ["'/maitrise-doctorale'",'maitrise-doctorale.html']) assert.ok(server.includes(marker),`route: ${marker}`);
assert.ok(shell.includes("href:'/maitrise-doctorale'"),'menu global');
assert.doesNotMatch(page,/présentée comme vérifiée|consensus de modèles comme preuve/i);
console.log('doctoral-mastery-ui-contract: OK');
