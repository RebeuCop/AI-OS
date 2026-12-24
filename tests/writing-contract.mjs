import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {resolveAgentContext} from '../src/agent-router.mjs';

// Les compétences vivent dans le dépôt complet Z:\\AIOS (AIOS_ROOT) ; dans le dépôt de code seul, leurs vérifications sont sautées.
// Le critère est la présence du dossier des compétences, pas de chaque fichier : sur le poste, un fichier manquant fait toujours échouer.
const AIOS_ROOT = process.env.AIOS_ROOT || path.resolve(import.meta.dirname, '..', '..', '..', '..');
const skillsRoot = path.join(AIOS_ROOT, '06_ASSISTANTS', '03_SKILLS');
const FULL_REPO = fs.existsSync(skillsRoot);
const skillRoot = path.join(skillsRoot, 'doctoral_writing');
if (FULL_REPO) {
  for (const file of ['skill.yaml', 'instructions.md', 'input.schema.json', 'output.schema.json', 'tests/contract-cases.json']) {
    assert.equal(fs.existsSync(path.join(skillRoot, file)), true, `fichier manquant: ${file}`);
  }

  const inputSchema = JSON.parse(fs.readFileSync(path.join(skillRoot, 'input.schema.json'), 'utf8'));
  const outputSchema = JSON.parse(fs.readFileSync(path.join(skillRoot, 'output.schema.json'), 'utf8'));
  assert.deepEqual(inputSchema.properties.author_validation, {const: true});
  assert.deepEqual(outputSchema.properties.author_validation_required, {const: true});
  assert.ok(outputSchema.properties.claims.items.allOf, 'contrainte VERIFIED/source absente');
} else {
  console.log('writing contract: compétence doctoral_writing sautée (dépôt de code seul)');
}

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
