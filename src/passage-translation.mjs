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
// Modele de conversation par defaut : il est maintenu charge en memoire par
// warm-conversation-model.ps1, ce qui compte dans une boucle de tri ou la
// traduction est demandee passage apres passage.
const DEFAULT_MODEL = process.env.AIOS_TRANSLATION_MODEL || 'gemma3:12b-it-q4_K_M';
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
const FR = /\b(le|la|les|des|une|dans|qui|que|pour|est|sont|avec|cette|sur|par|aux|leur|plus|entre|ainsi|dont|etre|être|ete|été)\b/gi;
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
            model, stream: false, format: 'json', keep_alive: '10m',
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
          throw new Error('réponse du modèle illisible');
        }
        const translation = String(parsed.traduction || parsed.translation || '').trim();
        if (!translation) throw new Error('traduction vide');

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
