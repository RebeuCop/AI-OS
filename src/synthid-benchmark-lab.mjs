import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// "Test de contournement" -- sonde statistique de filigrane de texte
// (projet de recherche externe claude-awm, mode defensif uniquement).
//
// Portee et limites, a afficher cote interface :
// - Mesure uniquement la survie d'une cle de DEMONSTRATION propre au depot
//   claude-awm. Aucun rapport avec un filigrane de production reel.
// - Ne produit jamais de texte "pret a soumettre" : seulement des
//   statistiques (z-score, mean-g) pour documenter la fragilite des
//   filigranes statistiques dans le cadre de la these.
// - synthetic_only / no_evasion_export / no_detector_bypass, meme politique
//   que le labo de robustesse des detecteurs deja en place.

const DEFAULT_ROOT = 'Z:\\AIOS\\04_ANALYSES\\LABO_ROBUSTESSE_DETECTEURS\\TEST_CONTOURNEMENT';
const AWM_ROOT = 'Z:\\AIOS\\06_ASSISTANTS\\99_SANDBOX\\claude-awm-src';
const PYTHON = path.join(AWM_ROOT, 'connector', '.venv', 'Scripts', 'python.exe');
// Le script vit sous aios_gateway/scripts (code maintenu par AIOS), pas
// dans le depot tiers claude-awm-src (depot Git imbrique, exclu de Git).
const SCRIPT = path.join(__dirname, '..', 'scripts', 'awm-detect-cli.py');
const SAMPLES_FILE = path.join(AWM_ROOT, 'site', 'demo_samples.json');

const ATTACKS = [
  { id: 'a_none', label: 'Aucune (texte tel quel)' },
  { id: 'a_zwsp', label: 'Caractères invisibles (zero-width space)' },
  { id: 'a_zw_word', label: 'Caractères invisibles (par mot)' },
  { id: 'a_vs16', label: 'Sélecteurs de variation Unicode' },
  { id: 'a_vs_supp', label: 'Sélecteurs de variation (supplémentaires)' },
  { id: 'a_homoglyph', label: 'Homoglyphes (lettres visuellement proches)' },
  { id: 'a_bidi', label: 'Contrôles bidirectionnels' },
  { id: 'a_md_full', label: 'Suppression complète du markdown' },
  { id: 'a_md_partial', label: 'Suppression partielle du markdown' },
  { id: 'a_ws_add', label: 'Espaces ajoutés' },
  { id: 'a_ws_tabs', label: 'Tabulations' },
  { id: 'a_mix', label: 'Combinaison modérée' },
  { id: 'a_mix_heavy', label: 'Combinaison forte' },
];
const ATTACK_IDS = new Set(ATTACKS.map(a => a.id));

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
        "(exécutez d'abord 99_SANDBOX/claude-awm-src/connector/setup-venv.ps1)"
      ));
    }
    const child = spawn(PYTHON, [SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('délai dépassé (60 s)')); }, 60000);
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

export function createSynthidBenchmarkLab({ root = DEFAULT_ROOT } = {}) {
  fs.mkdirSync(root, { recursive: true });
  return {
    config() {
      return {
        beta: true,
        scope: 'research_measurement_and_transform',
        attacks: ATTACKS,
        samples: readSamples().map(({ text, ...meta }) => meta),
        exposes_attacked_text: true,
        note: "Le texte attaqué est affiché pour permettre une mesure externe (le détecteur personnel de l'utilisateur) dans le cadre de l'article annexe de la thèse sur le contournement et l'efficacité des détecteurs. Chaque mesure est journalisée (hash du texte source, horodatage, attaque appliquée) : cet outil documente une transformation testée à des fins de recherche, il n'est pas destiné à produire un texte prêt à être soumis ou publié. Le z-score fourni ici reste secondaire et ne porte que sur la clé de démonstration claude-awm : il n'évalue aucun détecteur de production réel (ni celui d'Anthropic, d'OpenAI, de Google, ni un outil comme Turnitin/GPTZero).",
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
        input_hash: sha(text),
        attack,
        attacked_text: probe.attacked_text,
        attacked_text_persisted: true,
        z_score: probe.z_score,
        mean_g: probe.mean_g,
        tokens_scored: probe.tokens_scored,
        threshold: probe.threshold,
        detected: probe.detected,
        policy: { demo_key_measurement_secondary: true, attacked_text_logged: true, research_measurement_only: true, not_for_submission: true },
        caveat: "Le texte attaqué ci-dessus est un artefact de recherche journalisé (hash du texte source + horodatage) : il documente une transformation testée pour la thèse, il n'est pas destiné à être soumis ou publié comme texte « nettoyé ». Le z-score ne porte que sur la clé de démonstration claude-awm, pas sur un détecteur de production réel.",
      };
      atomic(path.join(root, id + '.json'), report);
      return report;
    },
    list() {
      return fs.readdirSync(root)
        .filter(x => /^CONT-.*\.json$/.test(x))
        .map(name => { try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); } catch { return null; } })
        .filter(Boolean)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, 50);
    },
  };
}
