import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const skillsRoot='Z:\\AIOS\\06_ASSISTANTS\\03_SKILLS';
const ids=['research_question_coach','literature_review_pipeline','academic_peer_review','claim_evidence_audit','doctoral_pipeline','doctoral_learning_companion'];
for(const id of ids){
  const dir=path.join(skillsRoot,id);
  for(const file of ['skill.yaml','instructions.md','input.schema.json','output.schema.json'])assert.ok(fs.existsSync(path.join(dir,file)),`${id}/${file}`);
  assert.ok(fs.existsSync(path.join(dir,'tests','contract-cases.json')),`${id}/tests`);
  const input=JSON.parse(fs.readFileSync(path.join(dir,'input.schema.json'),'utf8'));const output=JSON.parse(fs.readFileSync(path.join(dir,'output.schema.json'),'utf8'));const cases=JSON.parse(fs.readFileSync(path.join(dir,'tests','contract-cases.json'),'utf8'));
  assert.equal(input.$schema,'https://json-schema.org/draft/2020-12/schema');assert.equal(output.$schema,'https://json-schema.org/draft/2020-12/schema');assert.ok(cases.valid_input);assert.ok(cases.valid_output);
  const yaml=fs.readFileSync(path.join(dir,'skill.yaml'),'utf8');assert.match(yaml,/reviewed_commit: 5debcd2/);assert.match(yaml,/license: CC-BY-NC-4.0/);
}
const registry=fs.readFileSync('Z:\\AIOS\\06_ASSISTANTS\\00_CORE\\AGENT_REGISTRY.yaml','utf8');assert.match(registry,/AGENT_76_DOCTORAL_LEARNING/);assert.match(registry,/treat_confidence_as_evidence/);
console.log('academic-research-skills-contract: OK');
