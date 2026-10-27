import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const extractor = path.join(root, 'scripts', 'extract-document-text.py');
const reportWorker = path.join(root, 'scripts', 'document-report-worker.py');
const grobidExtractor = path.join(root, 'scripts', 'grobid-extract.py');
const grobidBackfill = path.join(root, 'scripts', 'backfill-grobid-reports.py');
const translation = path.join(root, 'src', 'document-translation.mjs');
const python = 'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';

const extractorSource = fs.readFileSync(extractor, 'utf8');
const reportSource = fs.readFileSync(reportWorker, 'utf8');
const grobidSource = fs.readFileSync(grobidExtractor, 'utf8');
const grobidBackfillSource = fs.readFileSync(grobidBackfill, 'utf8');
const translationSource = fs.readFileSync(translation, 'utf8');

for (const token of ['docling', 'pypdf_fallback', 'CUDA_VISIBLE_DEVICES', 'acquire_docling_lock', 'structure_stats', 'os._exit']) {
  assert.ok(extractorSource.includes(token), `protection extracteur absente: ${token}`);
}
for (const token of ['structured_extract', 'extraction_engine', 'extraction_coverage_percent', 'DOCLING_TIMEOUT', 'build_learning_pack', 'evidence_flashcards', 'INFERENCE_PEDAGOGIQUE', 'grobid_extract', 'merge_structured_references', 'bibliographic_extraction']) {
  assert.ok(reportSource.includes(token), `integration rapport absente: ${token}`);
}
for (const token of ['consolidateHeader', 'consolidateCitations', 'network_consolidation', 'parse_references', 'DETECTED_ROBOT']) {
  assert.ok(grobidSource.includes(token), `protection GROBID absente: ${token}`);
}
for (const token of ['merge_structured_references', 'network_consolidation', 'grobid_reference_count', 'report_processing']) assert.ok(grobidBackfillSource.includes(token), `rattrapage GROBID absent: ${token}`);
const grobidTest = spawnSync(python, [grobidExtractor, '--self-test'], {encoding:'utf8', timeout:30000, windowsHide:true});
assert.equal(grobidTest.status, 0, grobidTest.stderr || 'auto-test GROBID en échec');
const grobidValue = JSON.parse(grobidTest.stdout);
assert.equal(grobidValue.success, true);
assert.equal(grobidValue.references[0].doi, '10.9999/ref');
for (const token of ['extraction_engine', 'extraction_quality', 'AIOS_DOCLING_TIMEOUT_SECONDS']) {
  assert.ok(translationSource.includes(token), `integration traduction absente: ${token}`);
}

const sample = path.join(os.tmpdir(), `aios-document-factory-${process.pid}.txt`);
fs.writeFileSync(sample, 'Titre de test\n\nPassage sociologique avec une provenance locale.', 'utf8');
try {
  const result = spawnSync(python, [extractor, sample, '--engine', 'legacy'], {encoding: 'utf8', timeout: 30000, windowsHide: true});
  assert.equal(result.status, 0, result.stderr || 'extracteur legacy en echec');
  const value = JSON.parse(result.stdout);
  assert.equal(value.success, true);
  assert.equal(value.engine, 'legacy_fallback');
  assert.ok(Array.isArray(value.pages) && value.pages.length === 1);
  assert.ok(Array.isArray(value.blocks) && value.blocks.length === 1);
  assert.equal(value.structure_stats.coverage_percent, 100);
} finally {
  fs.rmSync(sample, {force: true});
}

console.log('document-factory-contract: ok');
