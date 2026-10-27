import assert from 'node:assert/strict';
import fs from 'node:fs';

const html=fs.readFileSync(new URL('../voice-console/reception-scientifique.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../voice-console/reception-scientifique.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../voice-console/reception-scientifique.css',import.meta.url),'utf8');
for(const marker of ['Boîte de réception scientifique','Arbitrage personnel','countPending','id="kind"','id="decision"','reception-scientifique.js'])assert.ok(html.includes(marker),marker);
for(const marker of ['/voice-api/scientific-inbox/decision','human_confirmation:true','replaceChildren','Conserver','Reporter','Traité','Ignorer'])assert.ok(js.includes(marker),marker);
assert.doesNotMatch(js,/innerHTML\s*=/);
assert.match(css,/@media\(max-width:680px\)/);
console.log('scientific-inbox-ui-contract: OK');
