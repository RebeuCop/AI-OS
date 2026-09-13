import assert from 'node:assert/strict';
import fs from 'node:fs';
for(const page of ["pilotage.html","manuscrit.html","bibliotheque.html","ecriture.html","aios-3d.html"]){const html=fs.readFileSync(new URL('../voice-console/'+page,import.meta.url),'utf8');for(const marker of ['class="aios-global-dock"','href="/univers"','href="/pilotage"','href="/apprentissage"','href="/manuscrit"','href="/bibliotheque"','/aios-live?project=these'])assert.ok(html.includes(marker),page+' : '+marker)}
console.log('global-doctoral-navigation-contract: ok');
