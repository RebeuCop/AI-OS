import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {retrievePassages} from '../src/provenance-rag.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-rag-dedup-'));
const first = path.join(directory, 'first.jsonl');
const second = path.join(directory, 'second.jsonl');
const duplicate = {
  chunk_id:'doc-1-c00001', document_id:'doc-1', source_path:'C:\\corpus\\source.pdf',
  document_sha256:'document-sha', passage_sha256:'passage-sha',
  passage:'professionnalité enseignante et intelligence artificielle', locator:{type:'page',page:3}, status:'UNVERIFIED'
};
fs.writeFileSync(first, `${JSON.stringify(duplicate)}\n`, 'utf8');
fs.writeFileSync(second, `${JSON.stringify(duplicate)}\n${JSON.stringify({...duplicate, chunk_id:'doc-old-c00001', document_id:'doc-old', document_sha256:'historical-document', passage_sha256:'historical-passage', passage:'ancien projet professionnalité enseignante', document_role:'historical'})}\n`, 'utf8');

try {
  const result = await retrievePassages('professionnalité enseignante', {indexPaths:[first,second], endpoint:'http://127.0.0.1:1', limit:5});
  assert.equal(result.method, 'lexical_fallback');
  assert.equal(result.results.length, 1, 'un même passage présent dans plusieurs index ne doit apparaître qu’une fois');
  assert.equal(result.results[0].passage_sha256, 'passage-sha');
  assert.equal(result.results.some(item => item.document_role === 'historical'), false, 'les documents historiques doivent être exclus de la récupération active');
  assert.equal(result.retrieval_is_evidence, false);
  console.log('Provenance RAG contract: OK (déduplication, exclusion historique et statut non probant).');
} finally {
  fs.rmSync(directory, {recursive:true,force:true});
}
