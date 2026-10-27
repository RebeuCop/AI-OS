import assert from 'node:assert/strict';
import fs from 'node:fs';
const source = fs.readFileSync(new URL('../src/voice-console.mjs', import.meta.url), 'utf8');
for (const marker of ["'/api/telegram-document'", 'containsSensitiveDocumentData(request)', 'renderTelegramDocument', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) assert.ok(source.includes(marker), marker);
console.log('telegram-hybrid-document-contract: ok');
