import assert from 'node:assert/strict';
import {modelForAgent, MODEL_POOL, CROSS_FAMILY_MODELS} from '../src/model-pool.mjs';

const config = {instance: 'central', llm: {
  conversation_model: 'gemma3:12b-it-q4_K_M',
  theory_writing_model: 'gemma3:12b-it-q8_0',
  analysis_model: 'qwen3.5:9b-q8_0',
  coding_model: 'qwen3.5:9b-q8_0',
  uncensored_model: 'dolphin3:8b',
  allow_uncensored: true,
  model_by_class: {fast: 'qwen3.5:9b-q4_K_M', general: 'gemma3:12b-it-q4_K_M', reasoning: 'gemma3:12b-it-q8_0'}
}};

assert.equal(modelForAgent({role: 'conversation', model_class: 'general'}, 'discussion', config, 'Bonjour', 'personnel'), 'gemma3:12b-it-q4_K_M');
assert.equal(modelForAgent({role: 'methodology', model_class: 'reasoning'}, 'work', config, '[THEORIE] Discutons', 'these'), 'gemma3:12b-it-q8_0');
assert.equal(modelForAgent({role: 'qualitative_analysis', model_class: 'reasoning'}, 'work', config, 'Analyse ce corpus', 'these'), 'qwen3.5:9b-q8_0');
assert.equal(modelForAgent({role: 'academic_writing', model_class: 'reasoning'}, 'work', config, '[ANALYSE] Extrais les thèmes', 'these'), 'qwen3.5:9b-q8_0');
assert.equal(modelForAgent({role: 'planning', model_class: 'fast'}, 'work', config, 'Classe ceci', 'personnel'), 'qwen3.5:9b-q4_K_M');
assert.equal(modelForAgent({role: 'coding', model_class: 'reasoning'}, 'work', config, 'Crée le HTML', 'enseignement'), 'qwen3.5:9b-q8_0');
assert.equal(modelForAgent({role: 'conversation', model_class: 'general'}, 'free', config, 'Question libre', 'personnel'), 'dolphin3:8b');
assert.equal(modelForAgent({role: 'conversation', model_class: 'general'}, 'free', config, 'Question libre', 'these'), 'gemma3:12b-it-q4_K_M');
assert.equal(modelForAgent({role: 'conversation', model_class: 'general'}, 'work', config, '[LIBRE] Question', 'enseignement'), 'gemma3:12b-it-q4_K_M');
assert.equal(modelForAgent({role: 'conversation', model_class: 'general'}, 'discussion', {llm: {conversation_model: 'mistral-nemo:latest'}}, 'Hello'), 'mistral-nemo:latest');
assert.deepEqual(CROSS_FAMILY_MODELS, ['qwen3.5:9b-q8_0', 'gemma3:12b-it-q8_0', 'llama3.1:8b']);
assert.equal(MODEL_POOL.dolphin.models.uncensored, 'dolphin3:8b');

console.log('model-routing-contract: OK');
