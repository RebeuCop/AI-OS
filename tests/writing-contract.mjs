import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolveAgentContext} from '../src/agent-router.mjs';

const skillRoot = 'Z:\\AIOS\\06_ASSISTANTS\\03_SKILLS\\doctoral_writing';
for (const file of ['skill.yaml', 'instructions.md', 'input.schema.json', 'output.schema.json', 'tests/contract-cases.json']) {
  assert.equal(fs.existsSync(`${skillRoot}\\${file}`), true, `fichier manquant: ${file}`);
}

const inputSchema = JSON.parse(fs.readFileSync(`${skillRoot}\\input.schema.json`, 'utf8'));
const outputSchema = JSON.parse(fs.readFileSync(`${skillRoot}\\output.schema.json`, 'utf8'));
assert.deepEqual(inputSchema.properties.author_validation, {const: true});
assert.deepEqual(outputSchema.properties.author_validation_required, {const: true});
assert.ok(outputSchema.properties.claims.items.allOf, 'contrainte VERIFIED/source absente');

for (const request of [
  'Aide-moi à rédiger ce paragraphe de thèse',
  'Reformule ce passage dans un style doctoral naturel',
  'Humanise ce chapitre sans changer mon raisonnement'
]) {
  const resolved = resolveAgentContext('these', request, 'work');
  assert.equal(resolved.role, 'academic_writing');
  assert.ok(resolved.skills.includes('doctoral_writing'));
  assert.ok(resolved.instruction.includes('detecteur'));
}

console.log('writing contract: OK');
