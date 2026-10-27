import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createConversationMemory} from '../src/conversation-memory.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-agora-'));
try{
  const memory=createConversationMemory({root,channel:'native',instance:'test'});
  memory.appendTurn({project:'these',userId:'owner',sessionId:'session-professionnalite',specialist:'researcher',user:'Comment définir la professionnalité enseignante ?',assistant:'Une définition de travail sourcée.'});
  memory.appendTurn({project:'these',userId:'owner',sessionId:'session-hypothese',specialist:'critic',user:'Comment relier la professionnalité à H2 ?',assistant:'Il faut tester ce lien et ses limites.'});
  memory.appendTurn({project:'personnel',userId:'owner',sessionId:'session-privee',specialist:'director',user:'Conversation personnelle',assistant:'Réponse privée.'});
  const sessions=memory.listSessions({project:'these',userId:'owner'});
  assert.equal(sessions.length,2);
  assert.equal(sessions.some(item=>item.specialist==='researcher'),true);
  assert.equal(memory.listSessions({project:'these',userId:'owner',query:'H2'}).length,1);
  const related=memory.relatedSessions({project:'these',userId:'owner',query:'professionnalité enseignante et hypothèse',excludeSession:'session-hypothese'});
  assert.equal(related[0].session_id,'session-professionnalite');
  assert.equal(related.some(item=>item.session_id==='session-privee'),false);
  console.log('agora-memory-contract: OK');
}finally{fs.rmSync(root,{recursive:true,force:true})}
