import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {orchestrateThesisTask} from '../src/director-orchestrator.mjs';

const taskRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-orchestrator-'));
const result = await orchestrateThesisTask({prompt: 'Vérifie cette citation et discute la méthodologie.', endpoint: 'http://127.0.0.1:11434/api/chat', model: 'qwen2.5:14b', taskRoot, dryRun: true});
assert.equal(result.envelope.status, 'COMPLETED');
assert.equal(result.envelope.evidence_status, 'UNVERIFIED');
assert.ok(result.envelope.roles.includes('source_verification'));
assert.ok(result.envelope.roles.includes('bibliography'));
assert.ok(result.envelope.roles.includes('methodology'));
assert.match(result.answer, /Statut probatoire : UNVERIFIED/);
assert.ok(fs.existsSync(path.join(taskRoot, 'ENVELOPES', `${result.envelope.task_id}.json`)));
console.log('Orchestrateur Vague 1 : contrat valide.');
