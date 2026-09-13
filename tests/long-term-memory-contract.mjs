import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {containsSensitiveResearchData, createLongTermMemory, LONG_TERM_MEMORY_PROJECTS} from '../src/long-term-memory.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-long-memory-'));
try {
  const memory = createLongTermMemory({root, maxItems: 4, contextCharacters: 900});
  assert.deepEqual(LONG_TERM_MEMORY_PROJECTS, ['these', 'enseignement', 'anglais', 'personnel']);
  assert.throws(() => memory.remember({project:'these', text:'Une préférence durable'}), /confirmation humaine/);
  const first = memory.remember({project:'these', text:'Je mobilise la professionnalité comme concept central.', human_confirmation:true});
  assert.equal(first.item.project, 'these');
  assert.equal(first.item.probative, false);
  assert.equal(first.item.evidence_status, 'UNVERIFIED');
  assert.equal(memory.remember({project:'these', text:'Je mobilise la professionnalité comme concept central.', human_confirmation:true}).duplicate, true);
  memory.remember({project:'enseignement', text:'La classe concernée est un double niveau CM1-CM2.', human_confirmation:true});
  memory.remember({project:'anglais', text:'Mon objectif est de progresser à l oral.', human_confirmation:true});
  memory.remember({project:'personnel', text:'Je préfère des réponses directes et naturelles.', human_confirmation:true});
  assert.equal(memory.list('these').count, 1);
  assert.equal(memory.list('enseignement').count, 1);
  assert.equal(memory.list('anglais').count, 1);
  assert.equal(memory.list('personnel').count, 1);
  assert.equal(memory.context('these').includes('CM1-CM2'), false);
  assert.match(memory.context('these'), /non probatoire, jamais une source ni une preuve/);
  const changed = memory.update({project:'these', id:first.item.id, text:'Je mobilise la professionnalité et la genèse instrumentale.', human_confirmation:true});
  assert.match(changed.item.text, /genèse instrumentale/);
  assert.throws(() => memory.update({project:'personnel', id:first.item.id, text:'Tentative croisée', human_confirmation:true}), /introuvable/);
  const removed = memory.forget({project:'these', id:first.item.id});
  assert.equal(removed.recoverable, true);
  assert.equal(memory.list('these', {includeTrash:true}).trash_count, 1);
  memory.restore({project:'these', id:first.item.id});
  assert.equal(memory.list('these').count, 1);
  assert.throws(() => memory.forget({project:'these', all:true}), /CONFIRMER/);
  assert.equal(memory.forget({project:'these', all:true, confirmation:'CONFIRMER'}).removed, 1);
  assert.equal(memory.list('these').count, 0);
  assert.equal(containsSensitiveResearchData('La méthodologie repose sur des entretiens semi-directifs.'), false);
  assert.equal(containsSensitiveResearchData('Participant nom Dupont téléphone 0600000000'), true);
  assert.throws(() => memory.remember({project:'these', text:'Consentement signé du participant conservé ici.', human_confirmation:true}), /refusé/);
  console.log('long-term-memory-contract: OK');
} finally {
  fs.rmSync(root, {recursive:true, force:true});
}
