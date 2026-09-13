import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const graphPath = new URL('../design/claude-proposals/propositions-accueil/reseau-3d-webgl-v2-avec-repli.html', import.meta.url);
const html = await readFile(graphPath, 'utf8');

const requiredMarkers = [
  'id="hypothesisFilter"',
  'value="h1"',
  'value="h2"',
  'value="h3"',
  'value="h4"',
  'Le halo indique le rattachement',
  'function nodeShape',
  'const sprites=',
  'hypothesisFilter.onchange',
];

for (const marker of requiredMarkers) {
  assert.ok(html.includes(marker), `Marqueur visuel manquant: ${marker}`);
}

assert.match(html, /n\.kind==='inference'\?'diamond'/, 'Les inférences doivent être des losanges.');
assert.match(html, /n\.kind==='agent'\?'ring'/, 'Les agents doivent être des anneaux.');

console.log('Cognitive network visual contract: OK');
