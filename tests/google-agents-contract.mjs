import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {AGENT_CATALOG} from '../src/agent-catalog.mjs';
import {resolveAgentContext} from '../src/agent-router.mjs';

// Les compétences vivent dans le dépôt complet Z:\\AIOS (AIOS_ROOT) ; dans le dépôt de code seul, leurs vérifications sont sautées.
// Le critère est la présence du dossier des compétences, pas de chaque fichier : sur le poste, un fichier manquant fait toujours échouer.
const AIOS_ROOT = process.env.AIOS_ROOT || path.resolve(import.meta.dirname, '..', '..', '..', '..');
const skillsRoot = path.join(AIOS_ROOT, '06_ASSISTANTS', '03_SKILLS');
const FULL_REPO = fs.existsSync(skillsRoot);

assert.ok(AGENT_CATALOG.length >= 77, 'le catalogue doit exposer au moins 77 agents');
assert.ok(AGENT_CATALOG.some(agent => agent.role === 'doctoral_learning'), 'le catalogue doit exposer le coach doctoral');
assert.equal(resolveAgentContext('these', 'résume les emails de la thèse', 'work').role, 'thesis_mail_manager');
assert.equal(resolveAgentContext('these', 'planifie cette échéance dans mon agenda', 'work').role, 'thesis_calendar_manager');
if (FULL_REPO) {
  const mail = fs.readFileSync(path.join(skillsRoot, 'thesis_mail_manager', 'instructions.md'), 'utf8');
  const calendar = fs.readFileSync(path.join(skillsRoot, 'thesis_calendar_manager', 'instructions.md'), 'utf8');
  assert.match(mail, /confirmation humaine/i);
  assert.match(mail, /ne sont jamais implicites/i);
  assert.match(calendar, /calendrier secondaire dédié `Doctorat`/i);
  assert.match(calendar, /jamais supprimer automatiquement/i);
  assert.doesNotMatch(mail + calendar, /mot de passe\s*:/i);

  for (const skill of ['thesis_mail_manager','thesis_calendar_manager']) {
    for (const schema of ['input.schema.json','output.schema.json']) {
      JSON.parse(fs.readFileSync(path.join(skillsRoot, skill, schema), 'utf8'));
    }
  }
} else {
  console.log('google agents contract: compétences mail/agenda sautées (dépôt de code seul)');
}

console.log('google agents contract: OK');
