import assert from 'node:assert/strict';
import fs from 'node:fs';
import {AGENT_CATALOG} from '../src/agent-catalog.mjs';
import {resolveAgentContext} from '../src/agent-router.mjs';

const root = 'Z:\\AIOS\\06_ASSISTANTS\\03_SKILLS';
const mail = fs.readFileSync(`${root}\\thesis_mail_manager\\instructions.md`, 'utf8');
const calendar = fs.readFileSync(`${root}\\thesis_calendar_manager\\instructions.md`, 'utf8');

assert.ok(AGENT_CATALOG.length >= 77, 'le catalogue doit exposer au moins 77 agents');
assert.ok(AGENT_CATALOG.some(agent => agent.role === 'doctoral_learning'), 'le catalogue doit exposer le coach doctoral');
assert.equal(resolveAgentContext('these', 'résume les emails de la thèse', 'work').role, 'thesis_mail_manager');
assert.equal(resolveAgentContext('these', 'planifie cette échéance dans mon agenda', 'work').role, 'thesis_calendar_manager');
assert.match(mail, /confirmation humaine/i);
assert.match(mail, /ne sont jamais implicites/i);
assert.match(calendar, /calendrier secondaire dédié `Doctorat`/i);
assert.match(calendar, /jamais supprimer automatiquement/i);
assert.doesNotMatch(mail + calendar, /mot de passe\s*:/i);

for (const skill of ['thesis_mail_manager','thesis_calendar_manager']) {
  for (const schema of ['input.schema.json','output.schema.json']) {
    JSON.parse(fs.readFileSync(`${root}\\${skill}\\${schema}`, 'utf8'));
  }
}

console.log('google agents contract: OK');
