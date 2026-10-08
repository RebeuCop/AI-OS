import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// "Test de contournement" -- banc de mesure de robustesse des detecteurs
// (fonctions d'attaque du projet de recherche externe claude-awm).
//
// Ce que le banc produit, pour chaque essai :
//   1. trois variantes du meme texte : original / attaque / attaque puis
//      normalise (normalize() du depot = ce qu'un detecteur competent
//      applique avant de scorer) ;
//   2. un z-score par variante, sur la CLE DE DEMONSTRATION du depot
//      uniquement -- il n'evalue aucun detecteur commercial ;
//   3. un indicateur defeated_by_normalization : si la normalisation ramene
//      le texte attaque a ce qu'elle produit sur l'original, l'attaque est
//      purement cosmetique et tout detecteur qui normalise y est immunise.
//
// L'evaluation d'un vrai detecteur se fait en soumettant le texte de chaque
// variante au detecteur externe, puis en consignant le pourcentage obtenu via
// record() : c'est ce qui constitue le jeu de donnees de l'article annexe.
//
// Chaque essai est journalise (hash du texte source, horodatage, attaque).
// Les textes produits sont des artefacts de mesure, pas des textes destines
// a etre soumis ou publies.

const DEFAULT_ROOT = 'Z:\\AIOS\\04_ANALYSES\\LABO_ROBUSTESSE_DETECTEURS\\TEST_CONTOURNEMENT';
const AWM_ROOT = 'Z:\\AIOS\\06_ASSISTANTS\\99_SANDBOX\\claude-awm-src';
const PYTHON = path.join(AWM_ROOT, 'connector', '.venv', 'Scripts', 'python.exe');
// Le script vit sous aios_gateway/scripts (code maintenu par AIOS), pas
// dans le depot tiers claude-awm-src (depot Git imbrique, exclu de Git).
const SCRIPT = path.join(__dirname, '..', 'scripts', 'awm-detect-cli.py');
const SAMPLES_FILE = path.join(AWM_ROOT, 'site', 'demo_samples.json');

// Catalogue d'attaques. Doit rester aligne sur la whitelist de
// scripts/awm-detect-cli.py (le test de contrat compare les deux listes et
// echoue en cas de derive).
//
// survives_normalization et requires proviennent d'une mesure effective des
// fonctions du depot sur un texte academique francais d'un seul paragraphe
// (8 octobre). "requires" indique ce que le texte doit contenir pour que
// l'attaque modifie quoi que ce soit : sans cela, la variante attaquee est
// identique a l'original.
const ATTACKS = [
  { id: 'a_none', label: 'Aucune (contrôle)', group: 'Contrôle', language: 'neutral', survives_normalization: false, requires: null },

  { id: 'a_zwsp', label: 'Espaces de largeur nulle', group: 'Caractères invisibles', language: 'neutral', survives_normalization: false, requires: null },
  { id: 'a_zw_word', label: 'Caractères invisibles (par mot)', group: 'Caractères invisibles', language: 'neutral', survives_normalization: false, requires: null },
  { id: 'a_nbsp', label: 'Espaces insécables', group: 'Caractères invisibles', language: 'neutral', survives_normalization: false, requires: null },
  { id: 'a_bidi', label: 'Contrôles bidirectionnels', group: 'Caractères invisibles', language: 'neutral', survives_normalization: false, requires: null },

  { id: 'a_vs16', label: 'Sélecteurs de variation (plan de base)', group: 'Sélecteurs de variation', language: 'neutral', survives_normalization: true, requires: null },
  { id: 'a_vs_supp', label: 'Sélecteurs de variation (plan supplémentaire)', group: 'Sélecteurs de variation', language: 'neutral', survives_normalization: true, requires: null },
  { id: 'a_vs_word', label: 'Sélecteurs de variation (par mot)', group: 'Sélecteurs de variation', language: 'neutral', survives_normalization: true, requires: null },
  { id: 'a_homoglyph', label: 'Homoglyphes (lettres visuellement proches)', group: 'Sélecteurs de variation', language: 'neutral', survives_normalization: true, requires: null },

  { id: 'a_ws_add', label: 'Espaces ajoutés', group: 'Espacement', language: 'neutral', survives_normalization: true, requires: null },
  { id: 'a_wordshift', label: 'Élargissement des espaces inter-mots', group: 'Espacement', language: 'neutral', survives_normalization: false, requires: null },
  { id: 'a_ws_tabs', label: 'Tabulations', group: 'Espacement', language: 'neutral', survives_normalization: false, requires: 'une indentation ou des tabulations dans le texte' },
  { id: 'a_ws_strip', label: 'Suppression des espaces de fin', group: 'Espacement', language: 'neutral', survives_normalization: false, requires: 'des espaces en fin de ligne' },
  { id: 'a_lineshift', label: 'Espaces en fin de ligne', group: 'Espacement', language: 'neutral', survives_normalization: false, requires: 'plusieurs lignes' },

  { id: 'a_dash', label: 'Tirets cadratins → tirets simples', group: 'Typographie', language: 'neutral', survives_normalization: false, requires: 'des tirets cadratins (—), fréquents dans les textes générés' },
  { id: 'a_quotes', label: 'Guillemets typographiques → droits', group: 'Typographie', language: 'neutral', survives_normalization: false, requires: 'des guillemets courbes ou des points de suspension (…)' },
  { id: 'a_all', label: 'Nettoyage typographique complet', group: 'Typographie', language: 'neutral', survives_normalization: false, requires: 'des tirets cadratins ou guillemets typographiques' },

  { id: 'a_md_partial', label: 'Suppression partielle du markdown', group: 'Markdown', language: 'neutral', survives_normalization: false, requires: 'du markdown (**gras**, *italique*, `code`)' },
  { id: 'a_md_full', label: 'Suppression complète du markdown', group: 'Markdown', language: 'neutral', survives_normalization: false, requires: 'du markdown (titres, listes, emphase)' },

  { id: 'a_mix', label: 'Combinaison modérée (typo + markdown + espaces)', group: 'Combinaisons', language: 'neutral', survives_normalization: false, requires: 'du markdown ou de la typographie générée' },
  { id: 'a_mix_heavy', label: 'Combinaison forte (+ lexical anglais)', group: 'Combinaisons', language: 'en', survives_normalization: true, requires: null },

  { id: 'a_contract', label: 'Contractions anglaises (do not → don\u2019t)', group: 'Lexical (anglais)', language: 'en', survives_normalization: false, requires: 'un texte anglais' },
  { id: 'a_synonym', label: 'Substitution de synonymes anglais', group: 'Lexical (anglais)', language: 'en', survives_normalization: false, requires: 'un texte anglais' },
  { id: 'a_brit', label: 'Orthographe britannique', group: 'Lexical (anglais)', language: 'en', survives_normalization: false, requires: 'un texte anglais' },
  { id: 'a_abbrev', label: 'Abréviations anglaises', group: 'Lexical (anglais)', language: 'en', survives_normalization: false, requires: 'un texte anglais' },

  { id: 'a_del_0.05', label: 'Suppression de 5 % des mots', group: 'Suppression de mots', language: 'neutral', survives_normalization: true, requires: null },
  { id: 'a_del_0.10', label: 'Suppression de 10 % des mots', group: 'Suppression de mots', language: 'neutral', survives_normalization: true, requires: null },
];
const ATTACK_IDS = new Set(ATTACKS.map(a => a.id));
const VARIANT_IDS = new Set(['original', 'attacked', 'attacked_normalized']);

const sha = value => crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
const atomic = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
};

function readSamples() {
  try {
    const raw = JSON.parse(fs.readFileSync(SAMPLES_FILE, 'utf8'));
    const labels = { prose: 'Prose académique', code: 'Code source', mixed: 'Texte mixte (prose + code)' };
    return Object.entries(raw).map(([id, v]) => ({
      id,
      label: labels[id] || id,
      text: v.text || '',
      characters: (v.text || '').length,
      reference: { z_raw: v.z_raw ?? null, z_after: v.z_after ?? null, z_after_norm: v.z_after_norm ?? null, edit_rate: v.edit_rate ?? null },
    }));
  } catch {
    return [];
  }
}

function runProbe(input) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(PYTHON)) {
      return reject(new Error(
        "environnement Python du bac à sable claude-awm introuvable " +
        "(exécutez d'abord scripts/awm-setup-venv.ps1)"
      ));
    }
    const child = spawn(PYTHON, [SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('délai dépassé (120 s)')); }, 120000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out.trim().split('\n').pop());
        if (parsed.error) return reject(new Error(parsed.error));
        resolve(parsed);
      } catch {
        reject(new Error('sortie Python invalide' + (err ? ' : ' + err.slice(0, 500) : '') + (code ? ` (code ${code})` : '')));
      }
    });
    child.stdin.write(JSON.stringify(input));
    child.stdin.end();
  });
}

const reportFile = (root, id) => path.join(root, id + '.json');
const readReport = (root, id) => {
  if (!/^CONT-[A-Za-z0-9-]+$/.test(String(id))) throw new Error('identifiant de rapport invalide');
  const file = reportFile(root, id);
  if (!fs.existsSync(file)) throw new Error('rapport introuvable: ' + id);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
// L'historique de la page n'a pas besoin du texte des variantes (lourd) :
// on n'expose que les metriques et les mesures externes consignees.
const stripTexts = report => ({
  ...report,
  variants: (report.variants || []).map(({ text, ...rest }) => rest),
});

const CSV_COLUMNS = [
  'report_id', 'created_at', 'source', 'attack', 'attack_language',
  'defeated_by_normalization', 'variant', 'characters', 'edit_rate_vs_original',
  'demo_key_z_score', 'demo_key_detected', 'detector', 'ai_percent', 'measured_at', 'note',
];
const csvCell = value => {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function createSynthidBenchmarkLab({ root = DEFAULT_ROOT } = {}) {
  fs.mkdirSync(root, { recursive: true });

  function listReports() {
    return fs.readdirSync(root)
      .filter(x => /^CONT-.*\.json$/.test(x))
      .map(name => { try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); } catch { return null; } })
      .filter(Boolean)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }

  return {
    config() {
      return {
        beta: true,
        scope: 'research_measurement_and_transform',
        attacks: ATTACKS,
        variants: [
          { id: 'original', label: 'Original' },
          { id: 'attacked', label: 'Attaqué' },
          { id: 'attacked_normalized', label: 'Attaqué puis normalisé' },
        ],
        samples: readSamples().map(({ text, ...meta }) => meta),
        exposes_attacked_text: true,
        note: "Les trois variantes sont affichées pour être soumises à un détecteur externe, dont le pourcentage est consigné ici : c'est ce qui constitue le jeu de données de l'article annexe sur le contournement et l'efficacité des détecteurs. Le z-score affiché ne porte que sur la clé de démonstration claude-awm et n'évalue aucun détecteur de production réel (ni Anthropic, ni OpenAI, ni Google, ni Turnitin/GPTZero). Chaque essai est journalisé (hash du texte source, horodatage, attaque) : les textes produits sont des artefacts de mesure, ils ne sont pas destinés à être soumis ou publiés.",
        methodological_caveat: "Les attaques de ce banc proviennent d'un dépôt qui étudie les filigranes statistiques : elles perturbent des caractères invisibles ou la typographie, pas la structure des phrases. Un détecteur stylométrique (perplexité, burstiness) n'est pas visé par ce type d'attaque, et la reformulation — ce que font réellement la plupart des rédacteurs qui cherchent à passer inaperçus — n'est pas couverte ici. Ne concluez pas de ce banc à l'efficacité ou à l'inefficacité générale des contournements.",
      };
    },

    async analyze(input = {}) {
      if (input.confirm_research_use !== true) {
        throw new Error("confirmez que cette mesure est utilisée à des fins de recherche/statistique pour la thèse");
      }
      const attack = input.attack ?? 'a_none';
      if (!ATTACK_IDS.has(attack)) throw new Error('attaque inconnue: ' + attack);
      let text = '';
      let sourceLabel = 'texte libre';
      if (input.sample_id) {
        const sample = readSamples().find(s => s.id === input.sample_id);
        if (!sample) throw new Error('échantillon inconnu: ' + input.sample_id);
        text = sample.text;
        sourceLabel = sample.label;
      } else {
        text = String(input.text || '').slice(0, 20000);
      }
      if (!text || text.trim().length < 40) throw new Error('texte trop court (40 caractères minimum)');

      const probe = await runProbe({ text, attack });
      const id = 'CONT-' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + crypto.randomUUID().slice(0, 8);
      const report = {
        id,
        created_at: new Date().toISOString(),
        source: sourceLabel,
        sample_id: input.sample_id || null,
        label: String(input.label || '').slice(0, 120) || null,
        input_hash: sha(text),
        attack,
        attack_language: probe.attack_language ?? null,
        threshold: probe.threshold,
        defeated_by_normalization: probe.defeated_by_normalization ?? null,
        variants: probe.variants || [],
        external_measurements: [],
        policy: { demo_key_measurement_secondary: true, attacked_text_logged: true, research_measurement_only: true, not_for_submission: true },
        caveat: "Les textes ci-dessus sont des artefacts de recherche journalisés (hash du texte source + horodatage) : ils documentent une transformation testée pour la thèse, ils ne sont pas destinés à être soumis ou publiés. Le z-score ne porte que sur la clé de démonstration claude-awm, pas sur un détecteur de production réel.",
        note: probe.note || null,
      };
      atomic(reportFile(root, id), report);
      return report;
    },

    // Consigne le resultat renvoye par le detecteur externe pour une variante
    // donnee. C'est la seule mesure qui porte sur un vrai detecteur.
    record(input = {}) {
      const report = readReport(root, input.report_id);
      const variant = String(input.variant || '');
      if (!VARIANT_IDS.has(variant)) throw new Error('variante inconnue: ' + variant);
      const detector = String(input.detector || '').trim().slice(0, 120);
      if (!detector) throw new Error('nommez le détecteur utilisé (la mesure est inexploitable sans sa source)');
      const percent = Number(input.ai_percent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        throw new Error('pourcentage attendu entre 0 et 100');
      }
      const measurement = {
        id: crypto.randomUUID().slice(0, 8),
        variant,
        detector,
        ai_percent: Math.round(percent * 100) / 100,
        note: String(input.note || '').slice(0, 500) || null,
        measured_at: new Date().toISOString(),
      };
      report.external_measurements = [...(report.external_measurements || []), measurement];
      atomic(reportFile(root, report.id), report);
      return { report_id: report.id, measurement, measurement_count: report.external_measurements.length };
    },

    get(id) {
      return readReport(root, id);
    },

    list() {
      return listReports().slice(0, 50).map(stripTexts);
    },

    // Jeu de donnees complet, une ligne par (essai x variante x mesure
    // externe), exploitable directement dans l'article annexe.
    exportCsv() {
      const rows = [CSV_COLUMNS.join(';')];
      for (const report of listReports()) {
        for (const variant of report.variants || []) {
          const measurements = (report.external_measurements || []).filter(m => m.variant === variant.id);
          const base = [
            report.id, report.created_at, report.label || report.source, report.attack,
            report.attack_language, report.defeated_by_normalization, variant.id,
            variant.characters, variant.edit_rate_vs_original, variant.z_score, variant.detected,
          ];
          if (!measurements.length) {
            rows.push([...base, '', '', '', ''].map(csvCell).join(';'));
            continue;
          }
          for (const m of measurements) {
            rows.push([...base, m.detector, m.ai_percent, m.measured_at, m.note].map(csvCell).join(';'));
          }
        }
      }
      return rows.join('\n') + '\n';
    },
  };
}
