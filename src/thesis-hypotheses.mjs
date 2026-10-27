import fs from 'node:fs';

// Hypotheses de la these, lues a la source.
//
// Le projet de recherche V4 est la seule source : rien n'est recopie ici, de
// sorte qu'une revision du projet se repercute sans edition de code. Si le
// document devient illisible ou change de structure, le module renvoie une
// liste vide plutot que des enonces perimes -- une hypothese fausse affichee
// au moment de ranger une preuve serait pire que pas d'hypothese du tout.
//
// Contrainte reprise du projet lui-meme : « Les quatre hypotheses ne sont pas
// paralleles : elles s'enchainent. H1 caracterise les usages, H2 explique leur
// absence de coordination, H3 en decrit la distribution sociale, H4 en tire la
// consequence sur les roles educatifs. » L'ordre et la fonction de chaque
// hypothese font donc partie des donnees, et l'interface doit les montrer
// comme une chaine, jamais comme quatre cases equivalentes.

const DEFAULT_FILE = process.env.AIOS_THESIS_PROJECT_FILE
  || 'Z:\\AIOS\\01_RECHERCHE\\THESE\\00_PILOTAGE\\ACTIF_V4\\Projet-de-recherche_V4.md';

const CHAIN = {
  H1: { position: 1, role: 'caractérise', relation: 'les usages' },
  H2: { position: 2, role: 'explique', relation: "leur absence de coordination" },
  H3: { position: 3, role: 'distribue', relation: 'la différenciation sociale' },
  H4: { position: 4, role: 'conclut', relation: 'sur les rôles éducatifs' },
};

const firstSentence = (text, max = 320) => {
  const clean = String(text || '').split(/\n(?:---|#{1,6}\s)/)[0].replace(/\s+/g, ' ').trim();
  const stop = clean.search(/\.\s+[A-ZÀ-Ü]/);
  const cut = stop > 60 ? clean.slice(0, stop + 1) : clean;
  return cut.length > max ? cut.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : cut;
};

export function parseHypotheses(markdown) {
  const out = [];
  // Sections de la forme : ## H1 — Titre
  const source = String(markdown || '').replace(/^\s*##\s+(?=H[1-4]\s*[—-])/, '\n## ');
  const blocks = source.split(/\n##\s+(?=H[1-4]\s*[—-])/);
  for (const block of blocks) {
    const head = block.match(/^(H[1-4])\s*[—-]\s*(.+)/);
    if (!head) continue;
    const id = head[1];
    const title = head[2].replace(/\s+/g, ' ').trim();
    const body = block.slice(head[0].length);
    // Le premier paragraphe avant **Mécanisme.** porte l'enonce.
    const statementRaw = body.split(/\*\*Mécanisme\.\*\*/)[0] || '';
    const refutationRaw = (body.split(/\*\*Réfutation\.\*\*/)[1] || '');
    out.push({
      id,
      ...CHAIN[id],
      title,
      statement: firstSentence(statementRaw),
      refutation: firstSentence(refutationRaw, 300),
    });
  }
  return out.sort((a, b) => (a.position || 9) - (b.position || 9));
}

export function createThesisHypotheses({ file = DEFAULT_FILE } = {}) {
  return {
    read() {
      let hypotheses = [];
      let error = null;
      try {
        hypotheses = parseHypotheses(fs.readFileSync(file, 'utf8'));
      } catch (e) {
        error = e.message;
      }
      return {
        source_file: file,
        generated_at: new Date().toISOString(),
        chain_note: "Les quatre hypothèses ne sont pas parallèles : elles s'enchaînent. H1 caractérise → H2 explique → H3 distribue → H4 conclut.",
        hypotheses,
        // Rendu explicite : une liste vide signifie que la source n'a pas pu
        // etre lue, pas qu'il n'y a pas d'hypotheses.
        available: hypotheses.length > 0,
        error,
      };
    },
  };
}
