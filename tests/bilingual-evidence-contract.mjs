import assert from 'node:assert/strict';
import test from 'node:test';
import {enrichEvidencePassages} from '../src/bilingual-evidence.mjs';

test('preserve the citable original and add a non-citable French translation',async()=>{
  const fake={translate:async()=>({already_french:false,translation:'Une traduction fidèle.',ambiguities:[],model:'fake'})};
  const [row]=await enrichEvidencePassages([{marker:'RAG-1',passage:'This is an English source passage.'}],{translator:fake});
  assert.equal(row.passage_original,'This is an English source passage.');
  assert.equal(row.passage_translation_fr,'Une traduction fidèle.');
  assert.equal(row.original_citable,true);
  assert.equal(row.translation_citable,false);
  assert.equal(row.translation_is_source,false);
});

test('does not translate an already French source',async()=>{
  let called=false;
  const fake={translate:async()=>{called=true;throw new Error('unexpected')}};
  const [row]=await enrichEvidencePassages([{passage:'Cette source est déjà rédigée en français et présente les résultats de la recherche.'}],{translator:fake});
  assert.equal(called,false);
  assert.equal(row.translation_status,'SOURCE_ALREADY_FRENCH');
  assert.equal(row.passage_translation_fr,'');
});

test('a translation failure never removes the original',async()=>{
  const fake={translate:async()=>{throw new Error('offline')}};
  const [row]=await enrichEvidencePassages([{passage:'The original evidence remains available.'}],{translator:fake});
  assert.equal(row.passage_original,'The original evidence remains available.');
  assert.equal(row.translation_status,'UNAVAILABLE');
});
