import assert from 'node:assert/strict';
import fs from 'node:fs';

const html=fs.readFileSync(new URL('../voice-console/synchronisation.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../voice-console/synchronisation.js',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../src/voice-console.mjs',import.meta.url),'utf8');
const start=fs.readFileSync(new URL('../scripts/start-aios.ps1',import.meta.url),'utf8');
const tailscaleRoutes=fs.readFileSync(new URL('../scripts/apply-tailscale-routes.ps1',import.meta.url),'utf8');
assert.match(html,/Préparer le mode voyage/);
assert.match(html,/Tailscale privé/);
assert.match(js,/human_confirmation:true/);
assert.doesNotMatch(js,/innerHTML/);
assert.match(server,/\/voice-api\/mobile-sync/);
assert.match(start,/apply-tailscale-routes\.ps1/);
assert.match(tailscaleRoutes,/set-path \/synchronisation /);
console.log('mobile-sync-ui-contract: OK');
