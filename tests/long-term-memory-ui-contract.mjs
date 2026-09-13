import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=fs.readFileSync(path.join(root,'voice-console','archives.html'),'utf8');
const server=fs.readFileSync(path.join(root,'src','voice-console.mjs'),'utf8');
const gateway=fs.readFileSync(path.join(root,'src','gateway.mjs'),'utf8');
for(const marker of ['MÉMOIRE LONGUE EXPLICITE','memory-project','memory-confirm','memory-items','memory-trash','/voice-api/memory/long-term']) assert.ok(html.includes(marker),`archives.html: ${marker} absent`);
for(const marker of ['prepareMemory','Préparer comme souvenir','Relisez ou reformulez ce passage']) assert.ok(html.includes(marker),`parcours archive vers mémoire absent: ${marker}`);
for(const route of ['/api/memory/long-term','/api/memory/long-term/update','/api/memory/long-term/forget','/api/memory/long-term/restore']) assert.ok(server.includes(route),`route absente: ${route}`);
for(const command of ['/retenir','/souvenirs','/modifier','/oublier','/restaurer']) assert.ok(gateway.includes(command),`commande absente: ${command}`);
assert.ok(server.includes('longTermMemory.context(project)'),'mémoire durable non injectée dans AIOS Live');
assert.ok(gateway.includes('longTermMemory.context(memoryProjectFor(project))'),'mémoire durable non injectée dans Telegram');
const inlineScripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
assert.ok(inlineScripts.length,'script inline des archives absent');
for(const script of inlineScripts) new Function(script);
console.log('long-term-memory-ui-contract: OK');
