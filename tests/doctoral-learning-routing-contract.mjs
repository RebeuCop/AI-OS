import assert from 'node:assert/strict';
import {AGENT_CATALOG} from '../src/agent-catalog.mjs';
import {resolveAgentContext} from '../src/agent-router.mjs';

const coach = AGENT_CATALOG.find(agent => agent.role === 'doctoral_learning');
assert.ok(coach, 'Le coach doctoral doit être visible dans le catalogue.');

const revision = resolveAgentContext('these', 'Fais-moi réviser la genèse instrumentale avec mes mots', 'discussion');
assert.equal(revision.role, 'doctoral_learning');
assert.ok(revision.skills.includes('doctoral_learning_companion'));
assert.ok(revision.skills.includes('research_question_coach'));
assert.match(revision.instruction, /une seule question/i);

const hypothesis = resolveAgentContext('these', 'Aide-moi à clarifier ma question de recherche et mon hypothèse', 'work');
assert.ok(hypothesis.skills.includes('research_question_coach'));

const ordinaryDiscussion = resolveAgentContext('these', 'Discutons de mon terrain doctoral', 'discussion');
assert.equal(ordinaryDiscussion.id, 'directeur_de_these');

const companion = resolveAgentContext('these', 'Je doute un peu, parlons simplement de ce que je fais', 'companion');
assert.equal(companion.id, 'compagnon_doctoral');
assert.equal(companion.role, 'conversation');
assert.equal(companion.skills.length, 0);
assert.match(companion.instruction, /naturellement/i);

console.log('doctoral-learning-routing-contract: ok');
