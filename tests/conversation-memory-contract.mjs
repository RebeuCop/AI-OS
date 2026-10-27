import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createConversationMemory} from '../src/conversation-memory.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-memory-'));
try {
  const thesis = createConversationMemory({root, channel: 'telegram', instance: 'these'});
  const personal = createConversationMemory({root, channel: 'telegram', instance: 'central'});
  thesis.appendTurn({project: 'these', userId: '42', sessionId: 'session-a', user: 'Question doctorale', assistant: 'Réponse doctorale', inputType: 'voice'});
  thesis.appendTurn({project: 'these', userId: '42', sessionId: 'session-b', user: 'Question doctorale récente', assistant: 'Réponse doctorale récente'});
  personal.appendTurn({project: 'personnel', userId: '42', sessionId: 'session-a', user: 'Question personnelle', assistant: 'Réponse personnelle'});

  assert.equal(thesis.recentMessages({project: 'these', userId: '42', sessionId: 'session-a'}).length, 2);
  assert.equal(thesis.recentMessages({project: 'personnel', userId: '42', sessionId: 'session-a'}).length, 0);
  assert.equal(personal.recentMessages({project: 'personnel', userId: '42', sessionId: 'session-a'})[0].content, 'Question personnelle');
  assert.notEqual(
    thesis.fileFor({project: 'these', userId: '42', sessionId: 'session-a'}),
    personal.fileFor({project: 'personnel', userId: '42', sessionId: 'session-a'})
  );
  assert.ok(!thesis.fileFor({project: 'these', userId: '42', sessionId: 'session-a'}).includes('42'));
  assert.equal(thesis.latestSession({project: 'these', userId: '42'}), 'session-b');
  const synced = thesis.syncMessages({project:'these', userId:'owner', sessionId:'web-session', messages:[{role:'user',content:'Depuis le PC'},{role:'assistant',content:'Réponse commune'}]});
  assert.equal(synced.imported_turns, 1);
  assert.equal(thesis.syncMessages({project:'these', userId:'owner', sessionId:'web-session', messages:[{role:'user',content:'Doublon'},{role:'assistant',content:'Ignoré'}]}).imported, false);
  assert.equal(thesis.recentMessages({project:'these', userId:'owner', sessionId:'web-session'}).at(-1).content, 'Réponse commune');
  const stats = thesis.sessionStats({project: 'these', userId: '42', sessionId: 'session-b'});
  assert.equal(stats.exists, true);
  assert.equal(stats.turns, 1);
  assert.ok(stats.first_at && stats.last_at);
  assert.equal(thesis.sessionStats({project: 'these', userId: '42', sessionId: 'missing'}).turns, 0);
  console.log('conversation-memory-contract: OK');
} finally {
  fs.rmSync(root, {recursive: true, force: true});
}


