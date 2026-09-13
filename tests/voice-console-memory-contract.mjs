import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/voice-console.mjs', import.meta.url), 'utf8');

assert.match(source, /function recentConversationContext\(/);
assert.match(source, /messages\.slice\(0, -1\)\.slice\(-maxMessages\)/);
assert.match(source, /Contexte récent de la même conversation doctorale/);
assert.match(source, /Demande actuelle/);
assert.match(source, /knowledge: `\$\{thesisKnowledgeContext\(project\)\}/);

console.log('voice-console-memory-contract: OK (contexte doctoral conservé et séparé).');
