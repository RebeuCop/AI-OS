import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {loadAuthorStyleProfile, loadAuthorSamples, loadCompactAuthorStyle} from '../src/author-style.mjs';

test('loads the profile only for writing-aware thesis roles', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-style-'));
  const profile = path.join(dir, 'profile.md');
  fs.writeFileSync(profile, '# Profil\nVoix située et réflexive.', 'utf8');

  assert.match(loadAuthorStyleProfile('academic_writing', profile), /Voix située/);
  assert.match(loadAuthorStyleProfile('thesis_review', profile), /Voix située/);
  assert.match(loadAuthorStyleProfile('thesis_director', profile), /Voix située/);
  assert.equal(loadAuthorStyleProfile('source_verification', profile), '');

  fs.rmSync(dir, {recursive: true, force: true});
});

test('fails closed when the profile is unavailable', () => {
  assert.equal(loadAuthorStyleProfile('academic_writing', 'Z:\\missing\\profile.md'), '');
});

test('recent texts written by Elyès come first, short or empty ones are ignored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-style-samples-'));
  const profile = path.join(dir, 'profile.md'), learning = path.join(dir, 'learning.json');
  fs.writeFileSync(profile, '# Profil\n\n## 3. Traits\n\nVoix située.\n\n## 6. Défauts\n\nÉviter « nous verrons ».\n\n## 9. Instruction compacte\n\n> Écris dans la voix d Elyès.\n\n## 10. Limite\n\nProfil daté.', 'utf8');
  fs.writeFileSync(learning, JSON.stringify({concepts:[
    {name:'H1', personal_definition:'', updated_at:'2026-11-01'},
    {name:'H2', personal_definition:'Trop court.', updated_at:'2026-11-02'},
    {name:'H3', personal_definition:'Dans ma classe je vois que les familles n encadrent pas l outil de la même manière selon leur rapport à l école.', updated_at:'2026-11-03'}],
    sessions:[{learner_answer:'Le script c est ce que le concepteur imagine comme usage, et moi je m en sers autrement pour préparer mes fiches.', reviewed_at:'2026-11-04'}]}), 'utf8');
  const samples = loadAuthorSamples(learning);
  assert.equal(samples.length, 2);
  assert.match(samples[0].text, /concepteur/);
  const full = loadAuthorStyleProfile('academic_writing', profile, {samplesFile: learning});
  assert.ok(full.indexOf('ÉCHANTILLONS RÉCENTS') < full.indexOf('# Profil'));
  const compact = loadCompactAuthorStyle('text_humanization', profile, {samplesFile: learning});
  assert.match(compact, /classe/);
  assert.ok(compact.indexOf('voix d Elyès') < compact.indexOf('nous verrons'));
  assert.doesNotMatch(compact, /Profil daté/);
  assert.equal(loadCompactAuthorStyle('source_verification', profile, {samplesFile: learning}), '');
  assert.equal(loadCompactAuthorStyle('academic_writing', path.join(dir, 'absent.md'), {samplesFile: learning}), '');
  fs.rmSync(dir, {recursive: true, force: true});
});
