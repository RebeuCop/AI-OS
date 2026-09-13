import assert from 'node:assert/strict';
import {speechChunks, telegramChunks} from '../src/telegram-delivery.mjs';

const longText = Array.from({length: 1400}, (_, index) => `mot${index}`).join(' ');
const textParts = telegramChunks(longText);
assert.ok(textParts.length > 1, 'une réponse longue doit être découpée');
assert.ok(textParts.every(part => part.length <= 3900), 'aucun message ne doit dépasser la limite Telegram');
assert.match(textParts[0], /^\[1\/\d+\]/, 'la première partie doit être numérotée');
assert.match(textParts.at(-1), /· fin\]/, 'la dernière partie doit signaler la fin');

const spoken = speechChunks(`${longText}\n\n— AIOS · test`);
assert.ok(spoken.length > 1, 'une longue réponse vocale doit produire plusieurs pistes');
assert.ok(spoken.every(part => part.length <= 2200), 'les pistes vocales doivent rester bornées');
assert.ok(!spoken.join(' ').includes('— AIOS'), 'la signature technique ne doit pas être lue');

console.log('telegram-delivery-contract: OK');
