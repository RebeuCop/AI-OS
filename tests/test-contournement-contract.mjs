import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSynthidBenchmarkLab } from '../src/synthid-benchmark-lab.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'test-contournement-'));
const lab = createSynthidBenchmarkLab({ root });

// --- contrat de config() ---------------------------------------------------
const cfg = lab.config();
assert.ok(Array.isArray(cfg.attacks) && cfg.attacks.length > 0, 'la liste des attaques doit être non vide');
assert.strictEqual(cfg.exposes_attacked_text, true, 'le contrat doit afficher exposes_attacked_text: true');
assert.ok(/clé de démonstration/i.test(cfg.note), 'la note doit rappeler la limite de la clé de démonstration');
assert.ok(/pas destinés à être soumis/i.test(cfg.note), 'la note doit rappeler que les textes ne servent pas à la soumission');
assert.ok(/reformulation/i.test(cfg.methodological_caveat), 'la limite méthodologique doit mentionner la reformulation non couverte');
assert.deepStrictEqual(cfg.variants.map(v => v.id), ['original', 'attacked', 'attacked_normalized'], 'les trois variantes doivent être annoncées');
for (const attack of cfg.attacks) {
  assert.ok(attack.label && attack.group, 'chaque attaque doit avoir un libellé et un groupe: ' + attack.id);
  assert.ok(['neutral', 'en'].includes(attack.language), 'langue d\'attaque invalide: ' + attack.id);
  assert.strictEqual(typeof attack.survives_normalization, 'boolean', 'survives_normalization manquant: ' + attack.id);
}

// --- garde-fou anti-dérive entre le catalogue Node et la whitelist Python --
// Les deux listes vivent dans deux fichiers distincts ; une divergence ne se
// verrait sinon qu'au moment d'un essai, sous la forme d'un "attaque inconnue".
const pythonSource = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'awm-detect-cli.py'), 'utf8');
const pythonIds = new Set();
for (const block of ['ATTACKS_NEUTRAL', 'ATTACKS_EN_ONLY']) {
  const tuple = pythonSource.match(new RegExp(block + '\\s*=\\s*\\(([\\s\\S]*?)\\)'));
  assert.ok(tuple, 'bloc ' + block + ' introuvable dans awm-detect-cli.py');
  for (const m of tuple[1].matchAll(/"([^"]+)"/g)) pythonIds.add(m[1]);
}
const paramBlock = pythonSource.match(/ATTACKS_PARAM\s*=\s*\{([\s\S]*?)\n\}/);
assert.ok(paramBlock, 'bloc ATTACKS_PARAM introuvable dans awm-detect-cli.py');
for (const m of paramBlock[1].matchAll(/"([^"]+)":\s*\(/g)) pythonIds.add(m[1]);

const nodeIds = new Set(cfg.attacks.map(a => a.id));
assert.deepStrictEqual(
  [...nodeIds].sort(),
  [...pythonIds].sort(),
  'dérive entre le catalogue Node et la whitelist Python de awm-detect-cli.py',
);

// --- contrat de analyze() : refus avant tout appel Python ------------------
await assert.rejects(
  () => lab.analyze({ text: 'texte de test suffisamment long pour passer le seuil minimal.' }),
  /confirmez/i,
  "sans confirm_research_use, analyze() doit refuser",
);
await assert.rejects(
  () => lab.analyze({ text: 'trop court', confirm_research_use: true }),
  /court/i,
  'un texte de moins de 40 caractères doit être refusé',
);
await assert.rejects(
  () => lab.analyze({ text: 'texte de test suffisamment long pour passer le seuil minimal.', attack: 'a_invente', confirm_research_use: true }),
  /inconnue/i,
  'un identifiant d\'attaque inconnu doit être refusé',
);

// --- contrat de record() --------------------------------------------------
// On fabrique un rapport minimal a la main : record() ne doit pas dependre
// d'un appel Python reussi pour etre testable.
const fakeId = 'CONT-20260101000000-deadbeef';
fs.writeFileSync(path.join(root, fakeId + '.json'), JSON.stringify({
  id: fakeId, created_at: '2026-01-01T00:00:00.000Z', source: 'test', attack: 'a_none',
  variants: [{ id: 'original', label: 'Original', text: 'abc', characters: 3, edit_rate_vs_original: 0, z_score: 1.2, detected: false }],
  external_measurements: [],
}), 'utf8');

assert.throws(() => lab.record({ report_id: fakeId, variant: 'inconnue', detector: 'x', ai_percent: 10 }), /variante inconnue/i);
assert.throws(() => lab.record({ report_id: fakeId, variant: 'original', detector: '', ai_percent: 10 }), /nommez le détecteur/i);
assert.throws(() => lab.record({ report_id: fakeId, variant: 'original', detector: 'x', ai_percent: 142 }), /entre 0 et 100/i);
assert.throws(() => lab.record({ report_id: fakeId, variant: 'original', detector: 'x', ai_percent: 'abc' }), /entre 0 et 100/i);
assert.throws(() => lab.record({ report_id: '../evasion', variant: 'original', detector: 'x', ai_percent: 10 }), /invalide/i);

const recorded = lab.record({ report_id: fakeId, variant: 'original', detector: 'Mon détecteur', ai_percent: 87.5, note: 'verdict affiché' });
assert.strictEqual(recorded.measurement_count, 1, 'la mesure doit être consignée');
assert.strictEqual(lab.get(fakeId).external_measurements[0].ai_percent, 87.5, 'le pourcentage doit être persisté');

// list() ne doit pas renvoyer le texte des variantes (charge inutile cote page)
const listed = lab.list().find(r => r.id === fakeId);
assert.ok(listed, 'le rapport doit apparaître dans list()');
assert.ok(!('text' in listed.variants[0]), 'list() ne doit pas exposer le texte des variantes');

// --- contrat de exportCsv() ----------------------------------------------
const csv = lab.exportCsv();
const [header, ...lines] = csv.trim().split('\n');
assert.ok(header.startsWith('report_id;created_at'), 'le CSV doit commencer par ses en-têtes');
assert.ok(header.includes('ai_percent'), 'le CSV doit contenir la colonne ai_percent');
assert.ok(lines.some(l => l.includes('87.5') && l.includes('Mon détecteur')), 'le CSV doit contenir la mesure consignée');

console.log('test-contournement-contract: OK');
