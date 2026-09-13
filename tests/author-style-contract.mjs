import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {loadAuthorStyleProfile} from '../src/author-style.mjs';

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
