import assert from 'node:assert/strict';
import fs from 'node:fs';

const universe = fs.readFileSync(new URL('../voice-console/univers.html', import.meta.url), 'utf8');
const pilotage = fs.readFileSync(new URL('../voice-console/pilotage.html', import.meta.url), 'utf8');

for (const marker of [
  'class="pilotage-hub"',
  '/voice-api/pilotage',
  '/pilotage#readingList',
  '/pilotage#taskList',
  '/pilotage#timeline',
  'Observatoire doctoral · temps réel',
  'id="qualityScore"',
  'class="journey"',
  'id="quickTitle"',
  'id="globalSearch"',
  'id="dailyNotion"',
  '/voice-api/learning',
  '/voice-api/manuscript'
]) assert.ok(universe.includes(marker), `élément de pilotage absent : ${marker}`);

for (const anchor of ['id="readingList"', 'id="taskList"', 'id="timeline"']) {
  assert.ok(pilotage.includes(anchor), `ancre de destination absente : ${anchor}`);
}

for (const match of universe.matchAll(/<script>([\s\S]*?)<\/script>/g)) Function(match[1]);
for (const match of pilotage.matchAll(/<script>([\s\S]*?)<\/script>/g)) Function(match[1]);

console.log('universe-pilotage-contract: ok');
