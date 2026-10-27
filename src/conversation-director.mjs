const clean=(value,limit=7000)=>String(value??'').replace(/\s+/gu,' ').trim().slice(0,limit);

// Table unique de routage tache -> modele. Toute demande de choix de modele dans
// AIOS passe par ici : un seul endroit a mettre a jour quand un modele change,
// au lieu de valeurs eparpillees dans chaque module appelant. "preferred" est
// ordonne du modele le mieux adapte au plus modeste ; chooseModel() retient le
// premier reellement installe et retombe sur le dernier de la liste sinon
// (jamais une erreur bloquante - un modele absent degrade, il ne casse rien).
const MODEL_PROFILES={
  conversation:{preferred:['gemma3:12b-it-q4_K_M','qwen3.5:9b-q4_K_M'],label:'Conversation naturelle',agent:'Compagnon AIOS',strict:false,use_rag:false,temperature:.55,num_ctx:12288,num_predict:1200},
  // Echange libre mais dans l espace these : meme une question posee simplement
  // merite le modele le mieux dimensionne pour le doctorat plutot que le plus
  // rapide, puisque rien dans ce domaine n est vraiment anecdotique.
  conversation_doctorat:{preferred:['gemma3:27b-it-q4_K_M','gemma3:12b-it-q8_0','gemma3:12b-it-q4_K_M'],label:'Conversation doctorale',agent:'Compagnon AIOS',strict:false,use_rag:false,temperature:.5,num_ctx:16384,num_predict:1400},
  explanation:{preferred:['gemma3:12b-it-q8_0','mistral-small3.2:24b-instruct-2506-q4_K_M','gemma3:12b-it-q4_K_M'],label:'Explication pédagogique',agent:'Pédagogue AIOS',strict:false,use_rag:false,temperature:.4,num_ctx:16384,num_predict:1600},
  grounded:{preferred:['command-r:35b-08-2024-q4_K_M','mistral-small3.2:24b-instruct-2506-q4_K_M','gemma3:12b-it-q8_0'],label:'Lecture documentaire sourcée',agent:'Documentaliste AIOS',strict:true,use_rag:true,temperature:.2,num_ctx:32768,num_predict:1800},
  writing:{preferred:['mistral-small3.2:24b-instruct-2506-q4_K_M','gemma3:27b-it-q4_K_M','gemma3:12b-it-q8_0'],label:'Conseil rédactionnel',agent:'Rédacteur AIOS',strict:true,use_rag:true,temperature:.32,num_ctx:24576,num_predict:1900},
  critique:{preferred:['nemotron-3.5-lightning:30b-a3b-q4_K_M','qwen3:30b-a3b-q4_K_M','mistral-small3.2:24b-instruct-2506-q4_K_M'],label:'Contradiction et méthode',agent:'Contradicteur AIOS',strict:true,use_rag:true,temperature:.18,num_ctx:24576,num_predict:1800},
  english:{preferred:['mistral-nemo:latest','gemma3:12b-it-q4_K_M'],label:'Conversation anglaise',agent:'English Coach',strict:false,use_rag:false,temperature:.55,num_ctx:12288,num_predict:1200},
  vision:{preferred:['gemma3:12b-it-q4_K_M'],label:'Analyse visuelle',agent:'Vision AIOS',strict:false,use_rag:false,temperature:.25,num_ctx:12288,num_predict:1200}
};
function has(pattern,value){return pattern.test(value)}
function chooseModel(preferred,available=[]){
  const names=new Set((available||[]).map(item=>typeof item==='string'?item:item?.name).filter(Boolean));
  const match=preferred.find(name=>names.has(name));
  if(match)return {model:match,is_preferred:match===preferred[0]};
  // Aucun modele de la liste n est installe : on ne bloque jamais la conversation,
  // mais on le signale (is_preferred=false) pour que l appelant puisse le relayer
  // dans ses journaux plutot que de degrader silencieusement sans que personne
  // ne s en rende compte - c est exactement ce qui est arrive avec GROBID.
  return {model:preferred.at(-1),is_preferred:false};
}
export function routeConversation({text,project='personnel',image=false,availableModels=[]}={}){
  const input=clean(text).toLocaleLowerCase('fr-FR');let mode='conversation',reason='échange libre et naturel';
  if(image){mode='vision';reason='une image a été fournie explicitement'}
  else if(project==='anglais'){mode='english';reason='espace Anglais sélectionné'}
  else if(has(/\b(?:critique|contredis|contradictions?|biais|fragilit[eé]s?|limites?|contre[- ]arguments?|méthodologie|méthodes?|échantillons?|validité)\b/iu,input)){mode='critique';reason='demande critique ou méthodologique'}
  else if(has(/\b(?:r[eé]dig|r[eé][eé]cri|reformul|chapitres?|paragraphes?|introduction|conclusion|problématique|plan de thèse|transitions?|style académique|manuscrit)\b/iu,input)){mode='writing';reason='demande liée à la rédaction'}
  else if(has(/\b(?:articles?|rapports?|documents?|ouvrages?|auteurs?|citations?|sources?|bibliograph\w*|doi|pages?|corpus|biblioth[eè]ques?|preuves?|compare|analyse)\b/iu,input)){mode='grounded';reason='la réponse doit être reliée aux documents'}
  else if(has(/\b(?:explique|comprendre|c'est quoi|qu'est[- ]ce que|notions?|concepts?|hypothèses?|pourquoi|comment fonctionne)\b/iu,input)){mode='explanation';reason='demande pédagogique sans production spécialisée'}
  const profile=(mode==='conversation'&&project==='these'&&MODEL_PROFILES.conversation_doctorat)?MODEL_PROFILES.conversation_doctorat:MODEL_PROFILES[mode];
  const choice=chooseModel(profile.preferred,availableModels);
  return {mode,model:choice.model,model_is_preferred:choice.is_preferred,label:profile.label,agent:profile.agent,reason,strict:profile.strict,use_rag:profile.use_rag,temperature:profile.temperature,num_ctx:profile.num_ctx,num_predict:profile.num_predict};
}
export const __test={MODEL_PROFILES,chooseModel};
