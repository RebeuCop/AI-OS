import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {buildTelegramImageQuestion, selectTelegramImage, validateTelegramImage} from '../src/telegram-images.mjs';

const selected = selectTelegramImage({photo: [
  {file_id: 'small', width: 90, height: 90, file_size: 1000},
  {file_id: 'large', width: 1280, height: 720, file_size: 50000}
]});
assert.equal(selected.fileId, 'large');
assert.equal(selected.mimeType, 'image/jpeg');
assert.equal(selectTelegramImage({document: {file_id: 'png', mime_type: 'image/png'}}).fileId, 'png');
assert.equal(selectTelegramImage({document: {file_id: 'pdf', mime_type: 'application/pdf'}}), null);
assert.match(buildTelegramImageQuestion({caption: 'Explique ce schéma'}), /Explique ce schéma/);
assert.match(buildTelegramImageQuestion({}), /Distingue/);
assert.equal(validateTelegramImage({byteLength: 1024, mimeType: 'image/webp'}), true);
assert.throws(() => validateTelegramImage({byteLength: 0, mimeType: 'image/jpeg'}), /vide/);
assert.throws(() => validateTelegramImage({byteLength: 20, mimeType: 'image/gif'}), /format/);
assert.throws(() => validateTelegramImage({byteLength: 20_000_000, mimeType: 'image/jpeg', maxBytes: 10_000_000}), /volumineuse/);

const gateway = fs.readFileSync(path.join(process.cwd(), 'src', 'gateway.mjs'), 'utf8');
const memory = fs.readFileSync(path.join(process.cwd(), 'src', 'conversation-memory.mjs'), 'utf8');
assert.match(gateway, /selectTelegramImage\(message\)/);
assert.match(gateway, /currentUserMessage\.images/);
assert.match(gateway, /vision_model/);
assert.match(gateway, /imageBase64/);
assert.match(gateway, /Image reçue\. Analyse locale en cours/);
assert.match(gateway, /attempt <= 3/);
assert.match(gateway, /modèle visuel local n’a pas terminé son analyse/);
assert.match(memory, /\['voice', 'image'\]/);
console.log('telegram-images-contract: OK');
