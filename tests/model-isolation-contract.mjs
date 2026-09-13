import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, 'config', `aios-gateway.${name}.json`), 'utf8'));

const central = read('central');
assert.equal(central.instance, 'central');
assert.equal(central.llm.allow_uncensored, true);
assert.equal(central.llm.uncensored_model, 'dolphin3:8b');

for (const name of ['these', 'enseignement', 'anglais']) {
  const config = read(name);
  assert.equal(config.llm.allow_uncensored, false, `${name} ne doit pas autoriser le mode non censure`);
  assert.equal(Object.hasOwn(config.llm, 'uncensored_model'), false, `${name} ne doit pas référencer Dolphin`);
}

console.log('model-isolation-contract: OK');
