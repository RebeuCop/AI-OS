import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const page = fs.readFileSync(new URL('../voice-console/bibliotheque.html', import.meta.url), 'utf8');
for (const marker of [
  'Bibliothèque scientifique',
  'data-filter="priority"',
  'data-filter="to_validate"',
  'data-filter="reports"',
  'data-filter="university"',
  'data-filter="working"',
  'id="metricHuman"',
  'id="loadMore"',
  'id="metadataRobotStatus"',
  '/voice-api/library/metadata-robot',
  '/voice-api/library/metadata-robot/run',
  'visibleLimit=30',
  'Valider les passages',
  'Consulter le rapport',
  'Modifier le classement proposé par le robot',
  '/aios-design-system.css',
  '/aios-shell.js'
]) assert.ok(page.includes(marker), 'marqueur salle de lecture manquant : ' + marker);

assert.ok(page.includes('function isHuman(file)'), 'séparation de la validation humaine absente');
assert.ok(page.includes("file.verification_level==='VERIFIED_ROBOT'"), 'validation robot non distinguée');
assert.ok(page.includes('textContent=file.name'), 'les titres documentaires doivent être injectés en texte sûr');
assert.ok(page.includes('x-confidentiality-confirmation'), 'confirmation de confidentialité absente');
assert.doesNotMatch(page, /sk_[A-Za-z0-9_-]{20,}/, 'secret potentiel exposé côté client');

let cursor = 0;
let scripts = 0;
while (true) {
  const start = page.indexOf('<script', cursor);
  if (start < 0) break;
  const tagEnd = page.indexOf('>', start);
  const close = page.indexOf('</script>', tagEnd);
  assert.ok(tagEnd > start && close > tagEnd, 'balise script incomplète');
  const tag = page.slice(start, tagEnd + 1);
  if (!/\bsrc\s*=/.test(tag)) {
    new vm.Script(page.slice(tagEnd + 1, close), { filename: 'bibliotheque-inline.js' });
    scripts += 1;
  }
  cursor = close + 9;
}
assert.ok(scripts > 0, 'script d’interface absent');
console.log('library reading-room ui contract: ok');
