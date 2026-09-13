import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const voiceConsole = fs.readFileSync(
  new URL('../src/voice-console.mjs', import.meta.url),
  'utf8'
);

test('the native app exposes private conversation lifecycle routes', () => {
  assert.match(voiceConsole, /\/voice-api\/conversations/);
  assert.match(voiceConsole, /\/voice-api\/conversations\/new/);
  assert.match(voiceConsole, /input\.client === 'native-app'/);
  assert.match(voiceConsole, /nativeConversationMemory\.appendTurn/);
});

test('native conversations are isolated by the four explicit projects', () => {
  assert.match(
    voiceConsole,
    /\['these','enseignement','personnel','anglais'\]/
  );
  assert.match(voiceConsole, /channel: 'native'/);
  assert.match(voiceConsole, /instance: 'aios-app'/);
  assert.match(voiceConsole, /isolation:'project'/);
});

test('the native app does not expose participant research folders', () => {
  assert.doesNotMatch(voiceConsole, /Donnees_brutes|Consentements/);
});
