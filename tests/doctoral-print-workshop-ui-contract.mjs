import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../voice-console/atelier-papier.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../voice-console/atelier-papier.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../voice-console/atelier-papier.css',import.meta.url),'utf8');
for(const value of ['Atelier papier doctoral','Fiche suggérée maintenant','Composer la fiche','Fiches déjà préparées'])assert.ok(html.includes(value),value);
for(const value of ['/voice-api/print-workshop','window.open','pack_type','source_id'])assert.ok(js.includes(value),value);
for(const value of ['@media(max-width:900px)','template-preview','history-grid'])assert.ok(css.includes(value),value);
console.log('doctoral print workshop UI contract: ok');
