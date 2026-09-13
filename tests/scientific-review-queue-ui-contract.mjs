import assert from 'node:assert/strict';
import fs from 'node:fs';

const html=fs.readFileSync('voice-console/validation-scientifique.html','utf8'),client=fs.readFileSync('voice-console/validation-scientifique.js','utf8'),server=fs.readFileSync('src/voice-console.mjs','utf8'),universe=fs.readFileSync('voice-console/univers.html','utf8'),podcasts=fs.readFileSync('voice-console/podcasts.html','utf8'),startup=fs.readFileSync('scripts/start-aios.ps1','utf8');
for(const marker of ['File de validation scientifique','passages documentaires','scripts de podcasts','affirmations','liaisons conceptuelles','ne transforme jamais automatiquement le contenu en preuve'])assert.ok(html.includes(marker),'marqueur UI absent: '+marker);
for(const marker of ['/validation-scientifique','/voice-api/scientific-review-queue','validation-scientifique.js'])assert.ok(server.includes(marker),'route serveur absente: '+marker);
assert.equal(/\.innerHTML\s*=/.test(client),false,'la nouvelle file ne doit pas injecter de HTML utilisateur');
assert.ok(client.includes("href=item.url")||client.includes('open.href=item.url'),'les cartes doivent ouvrir le workflow source');
assert.ok(universe.includes('href="/validation-scientifique"'),'la file doit être visible dans Mon Univers');
assert.ok(podcasts.includes('href="/validation-scientifique"'),'Podcast Lab doit conduire vers la file');
assert.ok(startup.includes('--set-path /validation-scientifique '),'la page doit être accessible sur Tailscale');
assert.ok(startup.includes('--set-path /voice-api/scientific-review-queue '),'les données de la file doivent être accessibles sur Tailscale');
console.log('Scientific review queue UI contract: OK');
