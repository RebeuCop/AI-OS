// Traduction de confort d'un passage source, pour l'atelier de preuves.
//
// Position epistemique, qui commande toute la conception de ce module :
// une traduction automatique n'est PAS la source. Elle aide a lire un
// passage en anglais au moment de le trancher ; elle ne peut jamais etre
// citee, ni se substituer au passage, ni entrer dans le dossier de preuve.
// En consequence :
// - le module ne persiste RIEN. Aucun fichier, aucun journal. La traduction
//   vit le temps de l'affichage et disparait.
// - la reponse porte citable:false et is_source:false, et l'interface les
//   affiche au lieu de les ranger dans un coin.
// - le modele a interdiction d'ajouter, d'interpreter, de resumer ou de
//   corriger la source ; les termes ambigus sont signales plutot que
//   tranches en silence (meme consigne que le role 'translation' de
//   agent-router.mjs : traduire sans ajouter de contenu et signaler les
//   choix terminologiques ambigus).

const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434/api/chat';
// Gemma Q8 est utilise par defaut pour la traduction scientifique : le test
// local confirme une restitution francaise fidele et un JSON stable, tandis
// que Qwen 9B renvoyait parfois le passage anglais inchange.
const DEFAULT_MODEL = process.env.AIOS_TRANSLATION_MODEL || 'gemma3:12b-it-q8_0';
const MAX_CHARS = 6000;

const SYSTEM = [
  "Tu traduis en francais un passage extrait d'une source scientifique, pour aider un chercheur a le lire.",
  '',
  'Regles absolues :',
  "- Traduis le passage, rien d'autre. N'ajoute aucun contenu, aucune glose, aucun commentaire.",
  "- N'interprete pas, ne resume pas, ne reformule pas pour ameliorer : la source peut etre maladroite ou incomplete, cela doit se voir dans la traduction.",
  '- Ne corrige pas la source, meme si elle contient une erreur apparente.',
  "- Traduis aussi les titres d'articles, d'ouvrages et de chapitres lorsqu'ils sont en anglais.",
  "- Dans une reference bibliographique, conserve les noms d'auteurs, la revue, l'editeur, l'annee, le volume, les pages et le DOI ; traduis seulement le titre et les segments linguistiques.",
  "- Conserve les noms propres et les sigles tels quels.",
  "- Si un terme est technique, polysemique ou sans equivalent francais etabli, garde-le et signale-le plutot que de trancher en silence.",
  '',
  'Reponds uniquement en JSON : {"traduction": "...", "ambiguites": [{"terme": "...", "raison": "..."}]}',
  'Le tableau ambiguites peut etre vide.',
].join('\n');

// Detection de langue volontairement grossiere : il ne s'agit pas de
// classifier, seulement d'eviter de faire tourner un modele sur un passage
// deja francais. En cas de doute, on traduit.
const FR = /\b(le|la|les|un|une|des|de|du|au|aux|en|et|ou|dans|qui|que|pour|est|sont|avec|ce|ces|cette|sur|par|leur|leurs|selon|plus|entre|ainsi|dont|ils|elles|nous|vous|se|etre|être|ete|été)\b/gi;
const EN = /\b(the|of|and|to|in|that|is|are|for|with|this|as|by|from|which|their|has|been|between|such)\b/gi;

export function looksFrench(text) {
  const value = String(text || '');
  const fr = (value.match(FR) || []).length;
  const en = (value.match(EN) || []).length;
  const accents = (value.match(/[àâçéèêëîïôûùüÿœ]/gi) || []).length;
  // Une marge nette est exigee avant de refuser la traduction.
  return fr + accents > en * 1.6 && fr + accents >= 3;
}

export function createPassageTranslator({ endpoint = DEFAULT_ENDPOINT, model = DEFAULT_MODEL, timeoutMs = 90000 } = {}) {
  return {
    config() {
      return {
        model,
        persists_nothing: true,
        citable: false,
        note: "Traduction automatique de confort. Elle n'est pas la source : elle ne peut pas être citée, ne remplace pas le passage original, et n'est enregistrée nulle part.",
      };
    },

    async translate(input = {}) {
      const text = String(input.text || '').trim();
      if (!text) throw new Error('passage absent');
      if (text.length > MAX_CHARS) throw new Error(`passage trop long (${MAX_CHARS} caractères maximum)`);

      if (input.force !== true && looksFrench(text)) {
        return {
          already_french: true,
          translation: '',
          ambiguities: [],
          model,
          citable: false,
          is_source: false,
          note: 'Ce passage semble déjà en français ; aucune traduction produite.',
        };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model, stream: false, think: false, format: 'json', keep_alive: '10m',
            options: { num_predict: 1600, temperature: 0.1 },
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content: 'Passage à traduire :\n\n' + text },
            ],
          }),
        });
        if (!response.ok) throw new Error(`moteur local HTTP ${response.status}`);
        const body = await response.json();
        const raw = body?.message?.content?.trim() || '';
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          const withoutFence = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
          const first = withoutFence.indexOf('{');
          const last = withoutFence.lastIndexOf('}');
          try {
            parsed = JSON.parse(first >= 0 && last > first ? withoutFence.slice(first, last + 1) : withoutFence);
          } catch {
            // Certains modèles locaux respectent le fond mais omettent
            // exceptionnellement l'enveloppe JSON. On n'accepte alors qu'une
            // traduction française brute, sans accolade et de longueur
            // cohérente ; tous les contrôles anti-copie et anti-invention
            // ci-dessous restent appliqués.
            const candidate = withoutFence.replace(/^(?:traduction(?: française)?|french translation)\s*:\s*/i, '').trim();
            const lengthRatio = candidate.length / Math.max(1, text.length);
            if (candidate && !/[{}]/.test(candidate) && looksFrench(candidate) && lengthRatio >= 0.35 && lengthRatio <= 2.8) {
              parsed = { traduction: candidate, ambiguites: [{ terme: 'format de sortie', raison: 'Le modèle local a renvoyé une traduction brute sans enveloppe JSON ; contenu conservé après contrôles structurels.' }] };
            } else {
              throw new Error('réponse du modèle illisible');
            }
          }
        }
        const translation = String(parsed.traduction || parsed.translation || '').trim();
        if (!translation) throw new Error('traduction vide');

        // Ne jamais afficher un passage anglais inchange comme une traduction.
        const comparable = value => String(value).replace(/\s+/g, ' ').trim().toLowerCase();
        const neutralShortLabel=text.length<=80&&!/\b(the|and|with|from|which|this|that|for|are|was|were|has|have)\b/i.test(text);
        if (!looksFrench(text) && comparable(translation) === comparable(text) && !neutralShortLabel) {
          throw new Error('le modèle a renvoyé le passage sans le traduire');
        }

        // Controle structurel anti-invention : une traduction ne peut pas
        // introduire une URL ou un DOI qui n'existe pas dans la source.
        const repairPdfUrlBreaks = value => String(value)
          .replace(/(https?:\/\/[^\s]+[-_/])\s+(?=[a-z0-9])/gi, '$1');
        const references = value => repairPdfUrlBreaks(value).match(/https?:\/\/[^\s)\]}]+|\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi) || [];
        const normalizeReference = value => String(value).toLowerCase().replace(/[.,;:]+$/g, '');
        const sourceReferences = new Set(references(text).map(normalizeReference));
        const invented = references(translation).filter(value => !sourceReferences.has(normalizeReference(value)));
        if (invented.length) throw new Error('traduction rejetée : URL ou DOI ajouté par le modèle');

        return {
          already_french: false,
          translation,
          ambiguities: (Array.isArray(parsed.ambiguites) ? parsed.ambiguites : [])
            .slice(0, 12)
            .map(item => ({
              term: String(item?.terme || item?.term || '').slice(0, 120),
              reason: String(item?.raison || item?.reason || '').slice(0, 400),
            }))
            .filter(item => item.term),
          model,
          generated_at: new Date().toISOString(),
          // Repris tels quels par l'interface : ce ne sont pas des details
          // de mise en oeuvre mais le statut epistemique du texte rendu.
          citable: false,
          is_source: false,
          persisted: false,
          note: "Traduction automatique de confort — ce n'est pas la source. Citez le passage original.",
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
