import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {approveTeetshDraft, buildTeetshPrompt, containsSensitiveStudentData, listTeetshDrafts, saveTeetshDraft} from '../src/teetsh-copilot.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-teetsh-'));
try {
  assert.equal(containsSensitiveStudentData('Prépare lundi pour CM1-CM2'), false);
  assert.equal(containsSensitiveStudentData('Ajoute le prénom de l élève et son LSU'), true);
  assert.match(buildTeetshPrompt('mathématiques'), /validation humaine obligatoire/i);
  const draft = saveTeetshDraft({request: 'Prépare une séance de fractions CM1-CM2', content: 'Proposition de test', root, now: new Date('2026-08-24T12:00:00Z')});
  assert.match(draft.id, /^TEETSH_20260824_120000_[A-F0-9]{4}$/);
  assert.equal(listTeetshDrafts(root)[0].status, 'DRAFT');
  assert.equal(approveTeetshDraft(draft.id, root).external_write, false);
  assert.equal(listTeetshDrafts(root)[0].status, 'APPROVED_LOCAL');
  assert.throws(() => saveTeetshDraft({request: 'Ajoute le mot de passe Teetsh', content: '', root}), /sensibles/);
  console.log('teetsh contract: OK');
} finally { fs.rmSync(root, {recursive: true, force: true}); }

