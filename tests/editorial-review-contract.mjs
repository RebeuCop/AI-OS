import assert from 'node:assert/strict';
import {__test} from '../src/editorial-review.mjs';

const content='# Chapitre\n\nIntroduction.\n\n## Section A\n\nTexte A.\n\n### Sous-section\n\nTexte B.\n\n## Section B\n\nTexte C.';
const sections=__test.headings(content,'chapter');
assert.equal(sections.length,4);
assert.equal(__test.position(content,'chapter',sections[1].id,'section_end'),sections[1].end);
assert.ok(__test.position(content,'chapter',sections[2].id,'section_start')>sections[2].heading_end);
const source={marker:'RAG-1',source_path:'Z:\\AIOS\\article.pdf',bibliographic_metadata:{title:'Article vérifié',authors:['Dupont, Alice'],year:2025,doi:'10.1234/example'}};
const key=__test.keyFor(source);
assert.match(key,/^aios_/);
const entry=__test.bibEntry(source,key);
assert.match(entry,/Article vérifié/);
assert.match(entry,/10\.1234\/example/);
const once=__test.bibliographyAfter('',[source]),twice=__test.bibliographyAfter(once.after,[source]);
assert.equal(once.added.length,1);
assert.equal(twice.added.length,0);
console.log('editorial-review-contract: OK');
