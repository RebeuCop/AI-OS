import assert from 'node:assert/strict';
import {routeConversation} from '../src/conversation-director.mjs';

const models=['gemma3:12b-it-q4_K_M','mistral-small3.2:24b-instruct-2506-q4_K_M','nemotron-3.5-lightning:30b-a3b-q4_K_M','command-r:35b-08-2024-q4_K_M'];
assert.equal(routeConversation({text:'Salut, je suis un peu perdu',project:'these',availableModels:models}).mode,'conversation');
assert.equal(routeConversation({text:'Explique-moi simplement la genèse instrumentale',project:'these',availableModels:models}).mode,'explanation');
assert.equal(routeConversation({text:'Compare les sources et donne-moi les pages',project:'these',availableModels:models}).model,'command-r:35b-08-2024-q4_K_M');
assert.equal(routeConversation({text:'Contredis mon raisonnement méthodologique',project:'these',availableModels:models}).model,'nemotron-3.5-lightning:30b-a3b-q4_K_M');
assert.equal(routeConversation({text:'Aide-moi à structurer un chapitre',project:'these',availableModels:models}).mode,'writing');
console.log('conversation-director-contract: OK');
