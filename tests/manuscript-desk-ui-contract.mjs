import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../voice-console/manuscrit.html', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../voice-console/manuscrit.js', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('../src/voice-console.mjs', import.meta.url), 'utf8');

for (const marker of [
  'Bureau du manuscrit',
  'id="manuscrit-app"',
  'id="totalWords"',
  'id="overallCoverage"',
  'id="citationCount"',
  'id="linkedEvidence"',
  'id="gapCount"',
  'data-mode="split"',
  'id="preview"',
  'Objectif provisoire',
  'pas une validation scientifique',
  '/aios-design-system.css',
  '/aios-shell.js'
]) assert.ok(html.includes(marker), 'marqueur du bureau manquant : ' + marker);

for (const marker of [
  '/voice-api/manuscript-coverage',
  '/voice-api/manuscript-suggestions',
  '/voice-api/manuscript-basket',
  "event.key.toLowerCase()==='s'",
  'textContent=',
  'escapeHtml',
  'replaceState'
]) assert.ok(js.includes(marker), 'fonction du bureau manquante : ' + marker);

new vm.Script(js, { filename: 'manuscrit.js' });
assert.ok(server.includes("url.pathname === '/manuscrit.js'"), 'route du script Manuscrit absente');
assert.ok(server.includes("path.join(PUBLIC, 'manuscrit.js')"), 'fichier Manuscrit non servi par la route');
assert.doesNotMatch(html + js, /sk_[A-Za-z0-9_-]{20,}/, 'secret potentiel exposé côté client');
assert.doesNotMatch(js, /innerHTML\s*=\s*(?:file|chapter|item|suggestion)\b/, 'donnée documentaire brute injectée dans le HTML');
console.log('manuscript-desk-ui-contract: ok');
