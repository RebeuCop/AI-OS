#!/usr/bin/env node
// Suite de validation de l'instrument AIOS.
//
// Ce n'est pas une suite de tests unitaires : chaque cas verifie une PROPRIETE
// EPISTEMIQUE nommee, de celles qu'un chapitre de methodologie affirme et qu'un
// rapporteur peut demander d'etayer. La sortie est une attestation datee et
// rattachee a un commit : « au 8 octobre 2026, sur le commit X, les N
// proprietes suivantes de l'instrument sont verifiees ».
//
// Usage :
//   node evals/run-evals.mjs            (rapport dans 04_ANALYSES/VALIDATION_INSTRUMENT)
//   node evals/run-evals.mjs --no-write (affichage seul)
//
// Garanties de la suite elle-meme :
// - aucun cas n'ecrit dans les donnees reelles : tous les chemins de travail
//   sont rediriges vers un bac a sable temporaire AVANT le chargement des
//   modules testes, et chaque fichier de cas verifie cette redirection ;
// - un cas qui ne peut pas s'executer est compte comme IGNORE, jamais comme
//   reussi : une attestation qui afficherait 100 % en passant des cas sous
//   silence serait pire qu'inutile.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CASES_DIR = path.join(__dirname, 'cases');
const DEFAULT_REPORT_DIR = process.env.AIOS_EVAL_REPORT_DIR
  || 'Z:\\AIOS\\04_ANALYSES\\VALIDATION_INSTRUMENT';

// Le chemin par defaut est un chemin Windows, correct pour la machine qui fait
// tourner AIOS. Lance depuis un environnement non-Windows (verification a
// distance, conteneur), ce meme chemin serait pris pour un nom de fichier
// litteral -- « Z:\AIOS\... » est un nom de repertoire valide sous Linux -- et
// creerait un dossier parasite au lieu d'ecrire au bon endroit. On refuse
// d'ecrire plutot que de polluer l'arborescence.
const reportPathIsForeign = process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(DEFAULT_REPORT_DIR);
const write = !process.argv.includes('--no-write') && !reportPathIsForeign;

// --- bac a sable : fait AVANT tout import de module teste -----------------
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-evals-'));
process.env.AIOS_CLAIM_REGISTRY_FILE = path.join(tmpDir, 'claim-registry.json');
process.env.AIOS_EVIDENCE_WORKSHOP_FILE = path.join(tmpDir, 'evidence-workshop.json');
process.env.AIOS_RAG_INDEXES = path.join(tmpDir, 'provenance-index.jsonl');

function gitCommit() {
  try {
    const repoRoot = path.resolve(__dirname, '../../../..');
    const safeRoot = repoRoot.replace(/\\/g, '/');
    return execFileSync('git', ['-c', `safe.directory=${safeRoot}`, 'rev-parse', '--short', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

function pad(value, width) {
  const s = String(value);
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

async function main() {
  const files = fs.readdirSync(CASES_DIR).filter(name => name.endsWith('.evals.mjs')).sort();
  const suites = [];

  for (const file of files) {
    const mod = await import(pathToFileURL(path.join(CASES_DIR, file)).href);
    const suite = {
      file,
      module_under_test: mod.module_under_test || file,
      declared_properties: mod.declared_properties || [],
      guard: null,
      results: [],
    };

    // Verification de confinement propre a la suite, avant tout cas.
    if (typeof mod.guard === 'function') {
      try {
        suite.guard = { ok: true, detail: mod.guard({ tmpDir }) };
      } catch (error) {
        suite.guard = { ok: false, detail: error.message };
        suite.results = (mod.cases || []).map(c => ({
          id: c.id, property: c.property, statement: c.statement,
          outcome: 'ignoré', detail: 'confinement non vérifié : ' + error.message,
        }));
        suites.push(suite);
        continue;
      }
    }

    for (const testCase of mod.cases || []) {
      const started = Date.now();
      try {
        const detail = await testCase.run({ tmpDir });
        suite.results.push({
          id: testCase.id, property: testCase.property, statement: testCase.statement,
          outcome: 'vérifié', detail: typeof detail === 'string' ? detail : '', ms: Date.now() - started,
        });
      } catch (error) {
        suite.results.push({
          id: testCase.id, property: testCase.property, statement: testCase.statement,
          outcome: error?.skipped ? 'ignoré' : 'ÉCHEC', detail: error.message, ms: Date.now() - started,
        });
      }
    }
    suites.push(suite);
  }

  const all = suites.flatMap(s => s.results);
  const counts = {
    total: all.length,
    verified: all.filter(r => r.outcome === 'vérifié').length,
    failed: all.filter(r => r.outcome === 'ÉCHEC').length,
    skipped: all.filter(r => r.outcome === 'ignoré').length,
  };

  // --- sortie console ------------------------------------------------------
  for (const suite of suites) {
    console.log('\n' + suite.module_under_test);
    if (suite.guard) console.log('  confinement : ' + (suite.guard.ok ? suite.guard.detail : 'ÉCHEC — ' + suite.guard.detail));
    for (const r of suite.results) {
      const mark = r.outcome === 'vérifié' ? '  ok  ' : r.outcome === 'ignoré' ? ' skip ' : ' ÉCHEC';
      console.log(`${mark} ${pad(r.id, 7)} ${r.property}`);
      if (r.outcome !== 'vérifié') console.log(`         → ${r.detail}`);
    }
  }
  console.log(
    `\n${counts.verified}/${counts.total} propriétés vérifiées`
    + (counts.failed ? ` · ${counts.failed} ÉCHEC(S)` : '')
    + (counts.skipped ? ` · ${counts.skipped} ignorée(s)` : ''),
  );

  // --- attestation ---------------------------------------------------------
  const commit = gitCommit();
  const generatedAt = new Date().toISOString();
  const attestation = {
    instrument: 'AIOS — couche épistémique',
    generated_at: generatedAt,
    git_commit: commit,
    node_version: process.version,
    scope: "Vérification des propriétés épistémiques déclarées par les modules de la couche de preuve d'AIOS.",
    method: "Chaque propriété est éprouvée en conditions confinées : les modules sont chargés avec leurs chemins de travail redirigés vers un répertoire temporaire et leurs dépendances injectées sous forme de fixtures. Aucune donnée réelle n'est lue ni écrite. Un cas qui ne peut pas s'exécuter est compté comme ignoré, jamais comme vérifié.",
    counts,
    suites: suites.map(s => ({
      module: s.module_under_test,
      declared_properties: s.declared_properties,
      containment: s.guard,
      results: s.results,
    })),
    limits: [
      "La suite atteste que le code refuse ce qu'il déclare refuser ; elle n'atteste pas que les jugements portés par le chercheur dans le registre sont justes.",
      "Les modules dont le comportement dépend d'un service externe (moteur d'embedding) sont éprouvés sur leur chemin de repli lexical : les propriétés vérifiées sont structurelles et ne dépendent pas du moteur.",
      "Couverture limitée aux modules listés ci-dessus ; les autres modules d'AIOS ne sont pas couverts par cette attestation.",
    ],
  };

  if (write) {
    const stamp = generatedAt.replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
    fs.mkdirSync(DEFAULT_REPORT_DIR, { recursive: true });
    const jsonFile = path.join(DEFAULT_REPORT_DIR, `validation-${stamp}.json`);
    const mdFile = path.join(DEFAULT_REPORT_DIR, `validation-${stamp}.md`);
    fs.writeFileSync(jsonFile, JSON.stringify(attestation, null, 2), 'utf8');
    fs.writeFileSync(mdFile, markdown(attestation), 'utf8');
    fs.writeFileSync(path.join(DEFAULT_REPORT_DIR, 'derniere-validation.json'), JSON.stringify(attestation, null, 2), 'utf8');
    console.log(`\nAttestation écrite : ${mdFile}`);
  } else if (reportPathIsForeign) {
    console.log(
      `\nAttestation non écrite : « ${DEFAULT_REPORT_DIR} » est un chemin Windows et cet`
      + ` environnement est ${process.platform}.`
      + `\nRelancez avec AIOS_EVAL_REPORT_DIR=<chemin valide ici> pour produire l'attestation.`,
    );
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exitCode = counts.failed ? 1 : 0;
}

function markdown(a) {
  const lines = [
    '# Validation de l\'instrument AIOS — couche épistémique',
    '',
    `**Date** : ${new Date(a.generated_at).toLocaleString('fr-FR')}  `,
    `**Version du code** : ${a.git_commit || 'commit indéterminé'}  `,
    `**Résultat** : ${a.counts.verified}/${a.counts.total} propriétés vérifiées`
      + (a.counts.failed ? `, ${a.counts.failed} en échec` : '')
      + (a.counts.skipped ? `, ${a.counts.skipped} ignorée(s)` : ''),
    '',
    '## Méthode',
    '',
    a.method,
    '',
  ];
  for (const suite of a.suites) {
    lines.push(`## ${suite.module}`, '');
    if (suite.declared_properties.length) {
      lines.push(`Propriétés déclarées par le module : ${suite.declared_properties.join(' ; ')}.`, '');
    }
    if (suite.containment) {
      lines.push(`Confinement : ${suite.containment.ok ? suite.containment.detail : 'ÉCHEC — ' + suite.containment.detail}`, '');
    }
    lines.push('| Cas | Propriété | Résultat | Énoncé vérifié | Observation |', '| --- | --- | --- | --- | --- |');
    for (const r of suite.results) {
      const cell = v => String(v || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      lines.push(`| ${r.id} | ${cell(r.property)} | ${r.outcome} | ${cell(r.statement)} | ${cell(r.detail)} |`);
    }
    lines.push('');
  }
  lines.push('## Limites de cette attestation', '');
  for (const limit of a.limits) lines.push(`- ${limit}`);
  lines.push('');
  return lines.join('\n');
}

main().catch(error => {
  console.error('la suite de validation a échoué avant terme :', error);
  process.exitCode = 1;
});
