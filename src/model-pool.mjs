export const MODEL_POOL = {
  qwen: {family: 'Qwen', models: {fast: 'qwen3.5:9b-q4_K_M', analysis: 'qwen3.5:9b-q8_0', deep_analysis: 'qwen3:30b-a3b-q4_K_M'}, use: 'routage, extraction, analyse structuree, critique approfondie et traitement de corpus'},
  qwen_coder: {family: 'Qwen', models: {coding: 'qwen3.5:9b-q8_0'}, use: 'HTML, CSS, JavaScript, fichiers interactifs et automatisation de production avec latence maitrisee'},
  llama: {family: 'Llama', models: {independent: 'llama3.1:8b'}, use: 'regard contradictoire independant'},
  mistral: {family: 'Mistral', models: {english: 'mistral-nemo:latest', doctoral_challenger: 'mistral-small3.2:24b-instruct-2506-q4_K_M'}, use: 'conversation anglaise et contexte long'},
  nemotron: {family: 'NVIDIA Nemotron', models: {doctoral_expert: 'nemotron-3.5-lightning:30b-a3b-q4_K_M'}, use: 'architecture argumentative et contre-analyse doctorale complexe, sous garde-fou de ressources'},
  gemma: {family: 'Gemma', models: {conversation: 'gemma3:12b-it-q4_K_M', theory: 'gemma3:12b-it-q8_0', writing: 'gemma3:27b-it-q4_K_M', multimodal: 'gemma3:12b-it-q4_K_M'}, use: 'conversation, theorie, methodologie, redaction longue et vision'},
  dolphin: {family: 'Dolphin', models: {uncensored: 'dolphin3:8b'}, use: 'mode non censure personnel, local et explicitement selectionne ; jamais accessible aux espaces these, enseignement ou anglais'},
  embedding: {family: 'Nomic', models: {embedding: 'nomic-embed-text:latest'}, use: 'embeddings pour RAG avec provenance'}
};

const QWEN_ANALYSIS_ROLES = new Set([
  'source_verification', 'bibliography', 'academic_research', 'scientific_monitoring',
  'document_evidence', 'citation_builder', 'corpus_curation', 'qualitative_analysis',
  'quantitative_analysis', 'data_analysis'
]);

export function modelForAgent(agent, interactionMode = 'work', config = {}, text = '', project = 'general') {
  const request = String(text || '').trim();
  if (interactionMode === 'free' || /^\[LIBRE\]/i.test(request)) {
    const allowed = project === 'personnel' && config.instance === 'central' && config.llm?.allow_uncensored === true && Boolean(config.llm?.uncensored_model);
    return allowed ? config.llm.uncensored_model : (config.llm?.conversation_model || config.llm?.model || MODEL_POOL.gemma.models.conversation);
  }
  if (/^\[(THEORIE|METHODOLOGIE|REDACTION)\]/i.test(request)) {
    return config.llm?.theory_writing_model || MODEL_POOL.gemma.models.theory;
  }
  if (/^\[ANALYSE\]/i.test(request)) {
    return config.llm?.analysis_model || MODEL_POOL.qwen.models.analysis;
  }
  if (interactionMode === 'discussion') {
    return config.llm?.conversation_model || config.llm?.model || MODEL_POOL.gemma.models.conversation;
  }
  if (['coding', 'resource_creation', 'digital_accessibility'].includes(agent.role)) {
    return config.llm?.coding_model || MODEL_POOL.qwen_coder.models.coding;
  }
  if (agent.model_class === 'fast') return config.llm?.model_by_class?.fast || MODEL_POOL.qwen.models.fast;
  if (QWEN_ANALYSIS_ROLES.has(agent.role)) return config.llm?.analysis_model || MODEL_POOL.qwen.models.analysis;
  const byClass = {general: MODEL_POOL.gemma.models.conversation, reasoning: MODEL_POOL.gemma.models.theory};
  return config.llm?.model_by_class?.[agent.model_class] || byClass[agent.model_class] || MODEL_POOL.gemma.models.conversation;
}

export const CROSS_FAMILY_MODELS = [MODEL_POOL.qwen.models.analysis, MODEL_POOL.gemma.models.theory, MODEL_POOL.llama.models.independent];
