import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const AIOS_ROOT=process.env.AIOS_ROOT||path.resolve(import.meta.dirname,'..','..','..','..');
const skill=path.join(AIOS_ROOT,'06_ASSISTANTS','03_SKILLS','doctoral_reasoning_architect');
// Ce contrat vérifie des fichiers du dépôt complet Z:\AIOS ; il est sauté dans le dépôt de code seul.
if(!fs.existsSync(path.join(AIOS_ROOT,'06_ASSISTANTS','03_SKILLS'))){console.log('doctoral-reasoning-architect-contract: sauté (dépôt de code seul)');process.exit(0)}
for(const name of ['skill.yaml','instructions.md','input.schema.json','output.schema.json'])assert.ok(fs.existsSync(path.join(skill,name)),name+' absent');
assert.ok(fs.statSync(path.join(skill,'tests')).isDirectory());
JSON.parse(fs.readFileSync(path.join(skill,'input.schema.json'),'utf8'));JSON.parse(fs.readFileSync(path.join(skill,'output.schema.json'),'utf8'));
const instructions=fs.readFileSync(path.join(skill,'instructions.md'),'utf8');assert.match(instructions,/consensus de plusieurs modèles ne constitue jamais une preuve/);
const agent=fs.readFileSync(path.join(AIOS_ROOT,'06_ASSISTANTS','02_AGENTS','AGENT_77_REASONING_ARCHITECT.yaml'),'utf8');assert.match(agent,/role: doctoral_reasoning_architect/);assert.match(agent,/modify_canonical_thesis/);
console.log('doctoral-reasoning-architect-contract: OK');
