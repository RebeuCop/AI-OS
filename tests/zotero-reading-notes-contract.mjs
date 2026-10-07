import assert from 'node:assert/strict';import fs from 'node:fs';
const source=fs.readFileSync(new URL('../src/zotero-reading-notes.mjs',import.meta.url),'utf8');
assert.match(source,/confirmation humaine obligatoire/);assert.match(source,/evidence_status:'UNVERIFIED'/);assert.match(source,/relation_status:'INFERENCE'/);assert.match(source,/Vérifier le passage dans le PDF/);
console.log('zotero reading notes contract: ok');
