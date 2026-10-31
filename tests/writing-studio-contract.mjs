import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { __test } from '../src/writing-studio.mjs';
const AIOS_ROOT=process.env.AIOS_ROOT||path.resolve(import.meta.dirname,'..','..','..','..');

const root = path.resolve(import.meta.dirname, '..');
const skill = path.join(AIOS_ROOT,'06_ASSISTANTS','03_SKILLS','text_humanization');
const agent = path.join(AIOS_ROOT,'06_ASSISTANTS','02_AGENTS','AGENT_75_TEXT_EDITOR.yaml');
// Les fichiers de compétence et d'agent vivent dans le dépôt complet Z:\AIOS ; dans le dépôt de code seul, ces vérifications sont sautées.
const FULL_REPO = fs.existsSync(skill);

for (const file of (FULL_REPO ? ['skill.yaml','instructions.md','input.schema.json','output.schema.json','tests/contract-cases.json'] : [])) {
  assert.ok(fs.existsSync(path.join(skill, file)), `missing ${file}`);
}
if (FULL_REPO) JSON.parse(fs.readFileSync(path.join(skill, 'input.schema.json'), 'utf8'));
if (FULL_REPO) JSON.parse(fs.readFileSync(path.join(skill, 'output.schema.json'), 'utf8'));
if (FULL_REPO) JSON.parse(fs.readFileSync(path.join(skill, 'tests', 'contract-cases.json'), 'utf8'));
if (FULL_REPO) assert.match(fs.readFileSync(agent, 'utf8'), /role:\s*text_humanization/);
assert.match(fs.readFileSync(path.join(root, 'src', 'voice-console.mjs'), 'utf8'), /\/api\/writing\/rewrite/);
const studioSource=fs.readFileSync(path.join(root, 'src', 'writing-studio.mjs'), 'utf8');
assert.match(studioSource, /contourner un détecteur/);
assert.match(studioSource, /doctoral_preserve/);
assert.match(studioSource, /audit_scientifique/);
assert.match(studioSource, /protected_elements_preserved/);
if (FULL_REPO) assert.match(fs.readFileSync(path.join(skill, 'instructions.md'), 'utf8'), /Passe Humanizer adaptée/);
const protectedSource='Selon Dupont (2024, p. 12), voir https://example.org et « passage exact ».';
const protectedValue=__test.protectSegments(protectedSource,true);
assert.equal(__test.restoreSegments(protectedValue.text,protectedValue.segments),protectedSource);
assert.ok(protectedValue.segments.includes('Selon Dupont (2024, p. 12),'));
assert.throws(()=>__test.restoreSegments('texte sans marqueur',protectedValue.segments),/élément protégé supprimé/);
const studioUi=fs.readFileSync(path.join(root, 'voice-console', 'ecriture.html'), 'utf8');
assert.match(studioUi, /Studio d’écriture/);
assert.match(studioUi, /Améliorer sans dénaturer/);
assert.match(studioUi, /Contradicteur exigeant/);
assert.match(studioUi, /Affirmations à vérifier/);
assert.match(fs.readFileSync(path.join(root, 'voice-console', 'univers.html'), 'utf8'), /href="\/ecriture"/);
console.log('writing-studio-contract: ok');
