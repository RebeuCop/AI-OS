import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/voice-console.mjs', import.meta.url), 'utf8');

// Depuis b56eb38, localChat ne recopie plus l'historique dans le texte du prompt : les tours précédents de la même
// conversation sont transmis au modèle comme messages distincts, avec leur rôle, et la demande actuelle reste le
// dernier message, séparée de ce contexte. Le savoir doctoral et la mémoire restent dans le message système.
const localChat = source.slice(source.indexOf('async function localChat('), source.indexOf('\n}', source.indexOf('async function localChat(')));
assert.ok(localChat.length > 0, 'localChat introuvable');

// Contexte récent de la même conversation : les tours précédents, sans la demande actuelle, rôles conservés.
assert.match(localChat, /\.\.\.messages\.slice\(-10, ?-1\)\.map\(item ?=> ?\(\{role: ?item\.role ?=== ?'assistant' ?\? ?'assistant' ?: ?'user'/);
// Demande actuelle : dernier message, distinct du contexte.
assert.match(localChat, /:\{role:'user',content:userText\}\]\}/);
// Savoir doctoral et mémoire : dans le message système, pas mêlés aux tours de conversation.
assert.match(localChat, /messages:\[\{role:'system',content\}/);
assert.match(localChat, /const content=`\$\{baseRules\}[^;]*\$\{thesisKnowledgeContext\(project\)\}\$\{memoryRule\}/);
assert.match(localChat, /Mémoire locale AIOS \(contexte privé de travail, non probatoire/);

console.log('voice-console-memory-contract: OK (contexte doctoral conservé et séparé).');
