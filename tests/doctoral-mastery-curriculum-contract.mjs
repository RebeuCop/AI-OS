import assert from 'node:assert/strict';
import fs from 'node:fs';

const curriculum=fs.readFileSync(new URL('../voice-console/maitrise-curriculum.js',import.meta.url),'utf8');
const shell=fs.readFileSync(new URL('../voice-console/aios-shell.js',import.meta.url),'utf8');

assert.match(shell,/maitrise-curriculum\.js/);
for(const marker of [
  '25 notions pour comprendre la chaîne H1 → H4',
  'Fondations des usages',
  'Règles et coordination',
  'Différenciations sociales',
  'Rôles éducatifs',
  'Professionnalité enseignante',
  'Frontière école-famille',
  'Les définitions provisoires ne sont jamais transformées automatiquement en preuve scientifique'
]) assert.ok(curriculum.includes(marker),marker);

const orderBlock=curriculum.match(/const ORDER=\[([\s\S]*?)\];/)?.[1]||'';
const names=[...orderBlock.matchAll(/'([^']+)'/g)].map(match=>match[1]);
assert.equal(names.length,25,'le socle doit contenir exactement 25 notions');
assert.equal(new Set(names.map(name=>name.toLocaleLowerCase('fr'))).size,25,'les notions doivent être uniques');

console.log('doctoral-mastery-curriculum-contract: OK');
