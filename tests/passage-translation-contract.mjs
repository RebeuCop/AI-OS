import assert from 'node:assert/strict';
import { createPassageTranslator, looksFrench } from '../src/passage-translation.mjs';

const english = 'Teachers use generative artificial intelligence according to their professional contexts.';
const french = 'Les enseignants utilisent l’intelligence artificielle selon leurs contextes professionnels.';

assert.equal(looksFrench(french), true, 'le passage français doit être reconnu');
assert.equal(looksFrench(english), false, 'le passage anglais ne doit pas être classé français');

const translator = createPassageTranslator({endpoint: 'http://test.invalid/api/chat'});
const skipped = await translator.translate({text: french});
assert.equal(skipped.already_french, true);
assert.equal(skipped.citable, false);
assert.equal(translator.config().model, 'gemma3:12b-it-q8_0');

async function withModelContent(content, callback) {
  const previous = globalThis.fetch;
  let requestBody = null;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return {ok: true, json: async () => ({message: {content}})};
  };
  try {
    await callback(() => requestBody);
  } finally {
    globalThis.fetch = previous;
  }
}

await withModelContent(
  JSON.stringify({traduction: 'Les enseignants utilisent l’intelligence artificielle générative selon leurs contextes professionnels.', ambiguites: []}),
  async getBody => {
    const result = await translator.translate({text: english});
    assert.equal(result.already_french, false);
    assert.equal(result.citable, false);
    assert.equal(result.persisted, false);
    assert.equal(getBody().think, false, 'le mode réflexion doit être désactivé');
    assert.equal(getBody().model, 'gemma3:12b-it-q8_0');
  },
);

await withModelContent(
  'Traduction française : Les enseignants utilisent l’intelligence artificielle générative selon leurs contextes professionnels.',
  async () => {
    const result = await translator.translate({text: english});
    assert.match(result.translation, /enseignants utilisent/);
    assert.equal(result.ambiguities[0].term, 'format de sortie');
  },
);
await withModelContent(
  JSON.stringify({traduction: english, ambiguites: []}),
  async () => assert.rejects(
    translator.translate({text: english}),
    /sans le traduire/,
  ),
);

await withModelContent(
  JSON.stringify({traduction: 'Note', ambiguites: []}),
  async () => {
    const result=await translator.translate({text:'Note',force:true});
    assert.equal(result.translation,'Note','un libellé court identique dans les deux langues ne doit pas bloquer un document entier');
  },
);

await withModelContent(
  JSON.stringify({traduction: 'Les enseignants utilisent l’IA. https://example.invalid/invente', ambiguites: []}),
  async () => assert.rejects(
    translator.translate({text: english}),
    /URL ou DOI ajouté/,
  ),
);

console.log('passage-translation-contract: OK');
