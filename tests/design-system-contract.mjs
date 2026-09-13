import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = path.join(root, 'voice-console');
const css = fs.readFileSync(path.join(publicRoot, 'aios-design-system.css'), 'utf8');
const shell = fs.readFileSync(path.join(publicRoot, 'aios-shell.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'src', 'voice-console.mjs'), 'utf8');
const pages = fs.readdirSync(publicRoot).filter(name => name.endsWith('.html'));
const cognitiveGraph = fs.readFileSync(path.join(root, 'design', 'claude-proposals', 'propositions-accueil', 'reseau-3d-webgl-v2-avec-repli.html'), 'utf8');

assert.match(css, /data-aios-context="these"/);
assert.match(css, /data-aios-context="enseignement"/);
assert.match(css, /data-aios-context="personnel"/);
assert.match(css, /data-aios-context="anglais"/);
assert.match(css, /data-aios-view="focus"/);
assert.match(css, /prefers-reduced-motion/);
assert.match(shell, /aios-system-dock/);
assert.match(shell, /localStorage\.setItem\('aios-view-mode'/);
assert.match(shell, /project=enseignement/);
assert.match(server, /\/aios-design-system\.css/);
assert.match(server, /text\/css; charset=utf-8/);
assert.match(server, /\/aios-shell\.js/);
assert.match(cognitiveGraph, /href="\/aios-design-system\.css"/);
assert.match(cognitiveGraph, /src="\/aios-shell\.js"/);

for (const page of pages) {
  const html = fs.readFileSync(path.join(publicRoot, page), 'utf8');
  assert.match(html, /href="\/aios-design-system\.css"/, `${page}: feuille de style commune absente`);
  assert.match(html, /src="\/aios-shell\.js"/, `${page}: navigation commune absente`);
}

console.log(`design-system-contract: ok (${pages.length} pages)`);
