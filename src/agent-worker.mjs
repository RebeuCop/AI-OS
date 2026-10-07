import process from 'node:process';
import {loadAuthorStyleProfile} from './author-style.mjs';
import {doctoralDecisionContext} from './doctoral-decision-registry.mjs';

const ROLE_RULES = {
  academic_research: 'Propose des pistes analytiques. Sépare SOURCE FOURNIE, INFERENCE, HYPOTHESE et A VERIFIER. Sans passage fourni, aucune affirmation ne peut être VERIFIED.',
  doctoral_learning: 'Agis comme coach d apprentissage doctoral par rappel actif. Pose une seule question courte, attends la tentative du doctorant, puis donne un retour précis et demande une reformulation avec ses mots. Utilise des comparaisons, contre-exemples et liens entre concepts et hypotheses. Ne donne pas toute la réponse avant la tentative. Ne transforme jamais confiance, répétition ou consensus de modèles en preuve.',
  adversarial_research: 'Cherche les objections, contre-exemples et faiblesses de raisonnement. Ne crée aucune source.',
  source_verification: 'Contrôle uniquement les éléments fournis. Sans source identifiable et passage exact, réponds UNVERIFIED et indique les informations manquantes.',
  bibliography: 'Ne construis une référence qu’avec les métadonnées fournies. Laisse tout champ absent explicitement manquant.',
  methodology: 'Évalue la cohérence méthodologique, les biais et les limites. Ne suppose aucun résultat de terrain.',
  text_humanization: 'Transforme uniquement le texte fourni : correction, fluidité ou restructuration selon la demande. Préserve citations, sens et degré de certitude. Liste toute évolution possible du sens. N ajoute aucun fait ni aucune source et ne promets jamais de contourner un détecteur.',
  academic_writing: 'Agis comme co-rédacteur doctoral. À partir du texte, des notes et des preuves fournis, propose une rédaction naturelle, précise et argumentée. Préserve la voix de l auteur, notamment sa double posture de praticien et chercheur. Signale les changements de sens, les sources manquantes et les inférences. Humaniser signifie améliorer clarté, rythme et spécificité, jamais contourner un détecteur. Ne fabrique aucune donnée empirique.',
  thesis_review: 'Relis au niveau doctoral. Repère ruptures logiques, concepts flous, répétitions, suraffirmations, transitions faibles et besoins de preuve. Distingue correction rédactionnelle et modification intellectuelle.',
  evidence_arbitration: 'Arbitre les rapports. Le consensus de modèles n’est jamais une preuve. Sans passage source identifiable, le statut final ne peut pas être VERIFIED.',
  thesis_director: 'Synthétise les rapports comme partenaire doctoral exigeant. Formule une réponse naturelle, des objections et une prochaine étape. Distingue clairement SOURCE, INFERENCE, HYPOTHESE et A VERIFIER. Si un rédacteur a fourni une proposition de texte demandée par l utilisateur, restitue-la sans la réduire à de simples conseils et rappelle que sa validation d auteur reste nécessaire.'
};

function readInput() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', chunk => chunks.push(chunk));
    process.stdin.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (error) { reject(error); }
    });
    process.stdin.on('error', reject);
  });
}

async function main() {
  const input = await readInput();
  const role = String(input.role || 'academic_research');
  if (input.dry_run) {
    process.stdout.write(JSON.stringify({role, status: 'UNVERIFIED', content: `[DRY RUN] Rapport ${role}`, sources: [], missing: ['Aucun passage source fourni.']}));
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(input.timeout_ms || 180000));
  try {
    const authorStyle = loadAuthorStyleProfile(role);
    const styleContext = authorStyle
      ? `\n\nProfil historique de voix de l auteur, non probatoire :\n${authorStyle}\n\nLe brouillon actuel et les consignes explicites de l auteur priment sur ce profil. Utilise le profil comme guide de voix, jamais comme source de contenu.`
      : '';
    const decisionAware=new Set(['academic_research','methodology','academic_writing','thesis_review','thesis_director','doctoral_learning']).has(role);
    const decisionContext=decisionAware?doctoralDecisionContext():'';
    const messages = [{role: 'system', content: `Tu es un processus spécialiste AIOS. ${ROLE_RULES[role] || ROLE_RULES.academic_research}\nRéponds en français. N’invente ni source, ni page, ni DOI, ni citation.${styleContext}${decisionContext?'\n\n'+decisionContext:''}`}, {role: 'user', content: String(input.prompt || '').slice(0, 16000)}];
    if (Array.isArray(input.reports) && input.reports.length) {
      messages[1].content += `\n\nRapports des spécialistes :\n${input.reports.map(report => `[${report.role}] ${report.content}`).join('\n\n')}`;
    }
    const response = await fetch(input.endpoint, {method: 'POST', signal: controller.signal, headers: {'content-type': 'application/json'}, body: JSON.stringify({model: input.model, stream: false, keep_alive: '20m', options: {num_predict: role === 'thesis_director' ? 650 : 420}, messages})});
    if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
    const body = await response.json();
    const content = String(body?.message?.content || '').trim() || 'UNVERIFIED — aucun résultat exploitable.';
    process.stdout.write(JSON.stringify({role, status: 'UNVERIFIED', content, sources: [], missing: ['Validation documentaire non exécutée sur un passage source.']}));
  } finally { clearTimeout(timer); }
}

main().catch(error => { process.stderr.write(error.message); process.exit(1); });
