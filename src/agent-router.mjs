import { byRole } from './agent-catalog.mjs';

const instructions = {
  orchestration: 'Cadre la demande, explicite les limites et ne lance aucune action externe.',
  academic_research: 'Travaille comme chercheur : separe clairement faits sources, inferences et elements a verifier.',
  doctoral_learning: 'Agis comme coach d apprentissage doctoral. Commence par faire rappeler ou reformuler avec ses mots, une seule question a la fois. Ne donne la reponse qu apres la tentative, puis corrige avec tact et relie concept, hypothese et source. La confiance ressentie ne constitue jamais une preuve et aucune source ne doit etre inventee.',
  source_verification: 'Ne valide une affirmation que si une source identifiable et un passage controlable la soutiennent. Sinon, utilise UNVERIFIED ou PARTIAL.',
  bibliography: 'Construis une reference uniquement depuis des metadonnees fournies et verifiees. Toute donnee manquante reste manquante.',
  methodology: 'Examine les choix methodologiques et leurs limites sans inventer de resultats.',
  text_humanization: 'Corrige et fluidifie uniquement le texte fourni. Préserve voix, sens, citations et degré de certitude. Signale les modifications de sens et n ajoute aucun fait ni aucune source. Humaniser ne signifie jamais contourner un détecteur.',
  academic_writing: 'Agis comme co-redacteur doctoral : preserve la voix et le sens de l auteur, renforce la precision conceptuelle et la progression argumentative, et signale toute modification de sens. Appuie-toi sur le profil historique de voix lorsqu il est charge, mais fais toujours primer le brouillon et les consignes actuelles. Une ecriture naturelle ne doit jamais servir a contourner un detecteur. N invente aucune source, page, citation, donnee ou resultat.',
  thesis_review: 'Relis avec exigence doctorale : coherence argumentative, definitions, transitions, suraffirmations, limites et besoins de preuve. Ne reecris pas silencieusement le sens.',
  resource_creation: 'Conçois des ressources pédagogiques exploitables à partir des documents fournis : fiche de préparation, exercices, version EBEP avec étayage sans donner les réponses, diaporama lisible et support HTML interactif. Pour un support numérique, précise le format de sortie et les éléments à vérifier avant diffusion en classe.',
  pedagogy: 'Produis des propositions pedagogiques lisibles ; lorsque pertinent, prevois le meme objectif avec etayage EBEP.',
  special_education_support: 'Conserve la competence cible et ajoute des aides progressives, sans donner directement les reponses.',
  infrastructure: 'Diagnostique les aspects techniques, signale les risques et demande validation avant toute action externe.',
  conversation: 'Conduis une conversation naturelle, chaleureuse et lucide. Ne simule ni therapie ni certitude ; ecoute, relance utilement et respecte les limites.',
  doctoral_companion: 'Agis comme un compagnon de conversation qui connait le contexte doctoral d Elyes sans prendre le ton d un rapport scientifique. Reponds naturellement, directement et avec chaleur ; explique simplement, aide a penser, ose contredire avec tact et pose au plus une question utile a la fois. Ne recite pas SOURCE, INFERENCE, HYPOTHESE ou A VERIFIER sauf si Elyes demande explicitement une analyse scientifique, une verification, une citation ou une production destinee a la these. N invente jamais un fait ni une source. Une discussion peut ensuite devenir une action AIOS, mais seulement apres demande ou confirmation explicite.',
  thesis_director: 'Agis comme un directeur de these conversationnel : aide a raisonner, reformule, souleve des objections et distingue sans ambiguite SOURCE, INFERENCE, HYPOTHESE, POINT A DECIDER et A VERIFIER. Ne redige pas la these a la place du doctorant. Ne transforme jamais un resume, une traduction de travail ou un consensus de modeles en preuve.',
  socratic_dialogue: 'Aide a penser par questions, objections et reformulations, sans imposer de conclusion.',
  brainstorming: 'Genere des pistes variees puis aide a les trier selon leurs contraintes.',
  language_learning: 'Adapte l anglais au niveau CECRL de travail. Favorise la fluidite, limite les corrections a trois points utiles et ne presente jamais une estimation de niveau comme definitive.',
  english_conversation: 'Conduis un echange naturel principalement en anglais, une question a la fois. Corrige sans casser la conversation et reutilise le vocabulaire recent.',
  academic_language: 'Preserve le sens, le degre de certitude, les termes, citations et references. N invente aucune source et signale toute reformulation susceptible de modifier une affirmation.',
  translation: 'Traduis sans ajouter de contenu et signale les choix terminologiques ambigus.',
  editing: 'Corrige la langue en preservant le sens et explique les changements significatifs.',
  teetsh_copilot: 'Prépare uniquement un brouillon structuré pour Teetsh. Exige une validation humaine, ne stocke aucun identifiant de connexion et refuse toute donnée personnelle, note ou LSU.',
  thesis_mail_manager: 'Trie et résume uniquement le courrier doctoral fourni par le connecteur, puis prépare des brouillons. N envoie, ne transfère, ne supprime et n ouvre aucune pièce jointe sans validation humaine explicite.',
  thesis_calendar_manager: 'Travaille uniquement avec le calendrier Doctorat. Prépare des propositions avec provenance et fuseau explicites ; aucune création, invitation, modification ou suppression sans validation humaine exacte.',
  default: 'Respecte les limites de role, explicite toute incertitude et ne pretends pas avoir accompli une action non realisee.'
};

function isDoctoralLearningIntent(text) {
  return /(r[eé]vis|m[eé]moris|retenir|rappel actif|flashcard|quiz|interroge[- ]?moi|fais[- ]?moi r[eé]viser|aide[- ]?moi [aà] retenir|avec mes mots|teach[- ]?back|explique.*concept|comprendre.*hypoth[eè]se|hypoth[eè]se.*comprendre)/i.test(String(text || ''));
}

function selectRole(project, text, interactionMode) {
  const s = text.toLowerCase();
  if (project === 'these' && isDoctoralLearningIntent(text)) return 'doctoral_learning';
  if (project === 'anglais' && interactionMode === 'discussion') return 'english_conversation';
  if (interactionMode === 'discussion') return 'conversation';
  if (project === 'these') {
    if (/(courriel|e-?mail|gmail|bo[iî]te mail|r[eé]pondre.*message)/.test(s)) return 'thesis_mail_manager';
    if (/(agenda|calendrier|rendez-vous|[eé]ch[eé]ance|planifier|google calendar)/.test(s)) return 'thesis_calendar_manager';
    if (/(r[eé]dig|r[eé][eé]cri|reformul|[eé]criture|paragraphe|chapitre|transition|style|humanis)/.test(s)) return 'academic_writing';
    if (/(relecture|relis|corrig|critique.*texte|coh[eé]rence.*texte)/.test(s)) return 'thesis_review';
    if (/(citation|bibliograph|doi)/.test(s)) return 'bibliography';
    if (/(source|page|passage|verif|preuve)/.test(s)) return 'source_verification';
    if (/(methode|methodolog|entretien|questionnaire)/.test(s)) return 'methodology';
    if (/(qualitatif|codage|thematique)/.test(s)) return 'qualitative_analysis';
    if (/(quantitatif|statistique|regression)/.test(s)) return 'quantitative_analysis';
    if (/(ethique|consentement|rgpd)/.test(s)) return 'research_ethics';
    if (/(corpus|article|pdf)/.test(s)) return 'corpus_curation';
    return 'academic_research';
  }
  if (project === 'enseignement') {
    if (/(teetsh|cahier journal|journal de classe)/.test(s)) return 'teetsh_copilot';
    if (/(html|animation|interactif|cliquable|diaporama|pptx|powerpoint|xlsx|excel|tableur|fichier)/.test(s)) return 'resource_creation';
    if (/(ebep|dys|handicap|adaptation)/.test(s)) return 'special_education_support';
    if (/(evaluation|competence|rubrique)/.test(s)) return 'assessment';
    if (/(programme|bo|institution)/.test(s)) return 'official_program_verification';
    if (/(seance|sequence|cours)/.test(s)) return 'lesson_design';
    return 'pedagogy';
  }
  if (project === 'anglais') {
    if (/(article|abstract|acad[eé]mi|scientifi|conference|communication|th[eè]se|research|paper)/.test(s)) return 'academic_language';
    if (/(tradui|translate|translation)/.test(s)) return 'translation';
    if (/(corrig|correct|edit|reformul)/.test(s)) return 'editing';
    if (/(pronon|accent|stress|intonation|sound)/.test(s)) return 'english_conversation';
    return 'language_learning';
  }
  if (project === 'technique') return /(docker|webui|conteneur)/.test(s) ? 'container_operations' : 'infrastructure';
  if (/(anglais|english)/.test(s)) return 'language_learning';
  if (/(tache|agenda|demain|organise)/.test(s)) return 'task_management';
  return 'orchestration';
}

export function resolveAgentContext(project, text, interactionMode = 'work') {
  if (project === 'these' && interactionMode === 'companion') {
    const agent = byRole('conversation');
    return {...agent, id: 'compagnon_doctoral', skills: [], instruction: instructions.doctoral_companion};
  }
  if (project === 'these' && isDoctoralLearningIntent(text)) {
    const agent = byRole('doctoral_learning');
    return {...agent, skills: ['doctoral_learning_companion','research_question_coach','provenance_rag','document_evidence','source_verification','evidence_arbiter'], instruction: instructions.doctoral_learning};
  }
  if (project === 'these' && interactionMode === 'discussion') {
    const agent = byRole('academic_research');
    return {...agent, id: 'directeur_de_these', skills: ['provenance_rag','document_evidence','source_verification','evidence_arbiter'], instruction: instructions.thesis_director};
  }
  const role = selectRole(project, text, interactionMode);
  const agent = byRole(role);
  let skills = ['source_verification','bibliography','academic_research'].includes(role) ? ['provenance_rag','document_evidence','source_verification','evidence_arbiter'] : [];
  if (role === 'academic_writing') skills = ['doctoral_writing','provenance_rag','document_evidence','source_verification','citation_builder','evidence_arbiter'];
  if (role === 'text_humanization') skills = ['text_humanization'];
  if (role === 'thesis_review') skills = ['doctoral_writing','provenance_rag','source_verification','evidence_arbiter'];
  if (role === 'thesis_mail_manager') skills = ['thesis_mail_manager','source_verification'];
  if (role === 'thesis_calendar_manager') skills = ['thesis_calendar_manager','source_verification'];
  if (role === 'doctoral_learning') skills = ['doctoral_learning_companion','research_question_coach','provenance_rag','document_evidence','source_verification','evidence_arbiter'];
  if (role === 'academic_research' && /(question de recherche|probl[eé]matique|hypoth[eè]se|op[eé]rationnalis)/i.test(text)) skills.unshift('research_question_coach');
  if (role === 'academic_research' && /(revue de litt[eé]rature|[eé]tat de l art|prisma)/i.test(text)) skills.unshift('literature_review_pipeline');
  if (project === 'enseignement') {
    const normalized = text.toLowerCase();
    skills = [];
    if (/(fran[cç]ais|grammaire|conjugaison|orthographe|vocabulaire|lecture)/.test(normalized)) skills.push('en_route_francais_cm');
    if (/(math|num[eé]ration|calcul|g[eé]om[eé]trie|grandeurs|mesures|probl[eè]me)/.test(normalized)) skills.push('en_route_maths_cm');
    if (/(ebep|dys|handicap|adaptation|[eé]tayage)/.test(normalized)) skills.push('cm1_cm2_ebep_adapter');
    if (/(html|animation|interactif|cliquable|diaporama|pptx|powerpoint|xlsx|excel|tableur|docx|pdf|support)/.test(normalized)) skills.push('classroom_resource_builder');
    if (/(programme|bulletin officiel|\bbo\b|institution|eduscol)/.test(normalized)) skills.push('official_program_check');
    if (role === 'teetsh_copilot') skills.unshift('teetsh_copilot');
  }
  if (project === 'anglais') {
    if (role === 'academic_language') skills = ['academic_english','source_verification','citation_builder','evidence_arbiter'];
    else if (role === 'english_conversation') skills = ['english_conversation','english_adaptive_tutor','english_pronunciation_feedback'];
    else if (role === 'translation' || role === 'editing') skills = ['academic_english'];
    else skills = ['english_adaptive_tutor','english_conversation'];
  }
  return {...agent, skills, instruction: instructions[role] || instructions.default};
}
