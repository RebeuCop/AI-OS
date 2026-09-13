import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const skill = 'Z:\\AIOS\\06_ASSISTANTS\\03_SKILLS\\text_humanization';
const agent = 'Z:\\AIOS\\06_ASSISTANTS\\02_AGENTS\\AGENT_75_TEXT_EDITOR.yaml';

for (const file of ['skill.yaml','instructions.md','input.schema.json','output.schema.json','tests/contract-cases.json']) {
  assert.ok(fs.existsSync(path.join(skill, file)), `missing ${file}`);
}
JSON.parse(fs.readFileSync(path.join(skill, 'input.schema.json'), 'utf8'));
JSON.parse(fs.readFileSync(path.join(skill, 'output.schema.json'), 'utf8'));
JSON.parse(fs.readFileSync(path.join(skill, 'tests', 'contract-cases.json'), 'utf8'));
assert.match(fs.readFileSync(agent, 'utf8'), /role:\s*text_humanization/);
assert.match(fs.readFileSync(path.join(root, 'src', 'voice-console.mjs'), 'utf8'), /\/api\/writing\/rewrite/);
assert.match(fs.readFileSync(path.join(root, 'src', 'writing-studio.mjs'), 'utf8'), /contourner un détecteur/);
assert.match(fs.readFileSync(path.join(root, 'voice-console', 'ecriture.html'), 'utf8'), /Studio d’écriture/);
assert.match(fs.readFileSync(path.join(root, 'voice-console', 'univers.html'), 'utf8'), /href="\/ecriture"/);
console.log('writing-studio-contract: ok');
