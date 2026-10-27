import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { createFullRestart } = await import('../src/full-restart.mjs?test=' + Date.now());

{
  const fr = createFullRestart({ platform: 'win32', script: '/tmp/fake.ps1' });
  assert.throws(() => fr.request({}), /confirmation explicite/);
}
{
  const fr = createFullRestart({ platform: 'linux', script: '/tmp/fake.ps1' });
  assert.throws(() => fr.request({ confirm: true }), /Windows/);
}
{
  const fr = createFullRestart({ platform: 'win32', script: path.join(os.tmpdir(), 'does-not-exist-full-restart.ps1') });
  assert.throws(() => fr.request({ confirm: true }), /introuvable/);
}
{
  const tmp = path.join(os.tmpdir(), 'fake-full-restart-' + process.pid + '.ps1');
  fs.writeFileSync(tmp, '# fake');
  let spawnedWith = null;
  const fakeSpawn = (cmd, args, opts) => { spawnedWith = { cmd, args, opts }; return { unref(){} }; };
  const fr = createFullRestart({ platform: 'win32', script: tmp, spawnImpl: fakeSpawn, delayMs: 10 });
  const result = fr.request({ confirm: true, source: 'test' });
  assert.equal(result.accepted, true);
  assert.ok(result.requested_at);
  await new Promise(r => setTimeout(r, 50));
  assert.ok(spawnedWith, 'spawn aurait du etre appele apres le delai');
  assert.equal(spawnedWith.cmd, 'powershell.exe');
  assert.ok(spawnedWith.args.includes(tmp));
  assert.equal(spawnedWith.opts.detached, true);
  assert.equal(spawnedWith.opts.stdio, 'ignore');
  fs.unlinkSync(tmp);
}

// Le gateway doit exposer les deux routes (ciblee et complete) et le bouton
// doit etre present dans la page, avec la confirmation en deux temps.
const projectRoot = process.cwd();
const server = fs.readFileSync(path.join(projectRoot, 'src', 'voice-console.mjs'), 'utf8');
const page = fs.readFileSync(path.join(projectRoot, 'voice-console', 'controle.html'), 'utf8');
assert.match(server, /control-center\/full-restart/);
assert.match(server, /createFullRestart/);
assert.match(page, /id="fullRestart"/);
assert.match(page, /control-center\/full-restart/);
assert.match(page, /lecture seule/i);

console.log('full-restart-contract: ok');
