import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSynthidBenchmarkLab } from '../src/synthid-benchmark-lab.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'test-contournement-'));
const lab = createSynthidBenchmarkLab({ root });

// config() exposes the attack ladder and never claims it can clean text.
const cfg = lab.config();
assert.ok(Array.isArray(cfg.attacks) && cfg.attacks.length > 0, 'la liste des attaques doit être non vide');
assert.strictEqual(cfg.exposes_attacked_text, true, 'le contrat doit afficher exposes_attacked_text: true');
assert.ok(/clé de démonstration/i.test(cfg.note), 'la note doit rappeler la limite de la clé de démonstration');
assert.ok(/pas destiné à (produire|être soumis)/i.test(cfg.note), 'la note doit rappeler que le texte attaqué ne sert pas à la soumission');

// analyze() refuses silently-defaulted research confirmation.
await assert.rejects(
  () => lab.analyze({ text: 'texte de test suffisamment long pour passer le seuil minimal.' }),
  /confirmez/i,
  "sans confirm_research_use, analyze() doit refuser",
);

// analyze() refuses a text too short to be meaningful.
await assert.rejects(
  () => lab.analyze({ text: 'trop court', confirm_research_use: true }),
  /court/i,
  'un texte de moins de 40 caractères doit être refusé',
);

// analyze() refuses an unknown attack id.
await assert.rejects(
  () => lab.analyze({ text: 'texte de test suffisamment long pour passer le seuil minimal.', attack: 'a_invente', confirm_research_use: true }),
  /inconnu/i,
  'un identifiant d\'attaque inconnu doit être refusé',
);

console.log('test-contournement-contract: OK');
