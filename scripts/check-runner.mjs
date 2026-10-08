import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gatewayRoot = path.resolve(here, '..');
const aiosRoot = path.resolve(gatewayRoot, '..', '..', '..');
const reportsDir = path.join(aiosRoot, '09_LOGS', 'CHECKS');
const packageJson = JSON.parse(fs.readFileSync(path.join(gatewayRoot, 'package.json'), 'utf8'));
const preferredOrder = [
  'check',
  'check:podcast',
  'check:memory',
  'check:claims',
  'check:validation',
  'check:mobile-sync',
  'check:coherence',
  'check:models',
  'check:decisions',
  'check:doctoral-lab',
  'check:quality-center',
  'check:model-council',
  'check:zotero',
  'check:version'
];
const available = preferredOrder.filter((name) => packageJson.scripts?.[name]);
const args = process.argv.slice(2);

if (args.includes('--list')) {
  console.log('Groupes de verification disponibles :');
  for (const name of available) console.log(' - ' + name);
  process.exit(0);
}

const requested = args.filter((arg) => !arg.startsWith('--'));
const selected = requested.length ? requested : available;
const unknown = selected.filter((name) => !available.includes(name));
if (unknown.length) {
  console.error('Groupe(s) inconnu(s) : ' + unknown.join(', '));
  console.error('Utilisez --list pour afficher les groupes disponibles.');
  process.exit(2);
}

fs.mkdirSync(reportsDir, { recursive: true });
const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const results = [];
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

for (const name of selected) {
  const groupStarted = Date.now();
  console.log('\n=== ' + name + ' ===');
  const run = spawnSync(npmCommand, ['run', name], {
    cwd: gatewayRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    shell: process.platform === 'win32'
  });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  const status = Number.isInteger(run.status) ? run.status : 1;
  results.push({
    name,
    ok: status === 0,
    exit_code: status,
    duration_ms: Date.now() - groupStarted,
    error: run.error?.message || null
  });
}

const finishedAt = new Date();
const report = {
  schema_version: 1,
  started_at: startedAt.toISOString(),
  finished_at: finishedAt.toISOString(),
  duration_ms: finishedAt - startedAt,
  gateway: gatewayRoot,
  passed: results.filter((item) => item.ok).length,
  failed: results.filter((item) => !item.ok).length,
  results
};
const jsonPath = path.join(reportsDir, 'verification-' + stamp + '.json');
const mdPath = path.join(reportsDir, 'verification-' + stamp + '.md');
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
const rows = results.map((item) => '| ' + item.name + ' | ' + (item.ok ? 'OK' : 'ECHEC') + ' | ' + (item.duration_ms / 1000).toFixed(1) + ' s | ' + item.exit_code + ' |').join('\n');
fs.writeFileSync(mdPath, [
  '# Verification AIOS',
  '',
  '- Debut : ' + report.started_at,
  '- Fin : ' + report.finished_at,
  '- Groupes valides : ' + report.passed,
  '- Groupes en echec : ' + report.failed,
  '',
  '| Groupe | Resultat | Duree | Code |',
  '|---|---:|---:|---:|',
  rows,
  ''
].join('\n'), 'utf8');

console.log('\nRapport JSON : ' + jsonPath);
console.log('Rapport Markdown : ' + mdPath);
console.log('Bilan : ' + report.passed + ' OK, ' + report.failed + ' echec(s).');
process.exit(report.failed ? 1 : 0);
