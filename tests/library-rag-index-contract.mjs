import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-live-rag-'));
try {
  const source=path.join(root,'document.txt'); const meta=source+'.meta.json'; const index=path.join(root,'live.jsonl');
  fs.writeFileSync(source,'La professionnalité enseignante évolue avec les usages situés de l’intelligence artificielle générative.','utf8');
  fs.writeFileSync(meta,JSON.stringify({source_path:source,sha256:'test',report_processing:'COMPLETE',document_role:'source'}),'utf8');
  const script=path.resolve(import.meta.dirname,'..','scripts','upsert-library-rag.py');
  const python=process.env.AIOS_PYTHON||'Z:\\AIOS\\04_ANALYSES\\.venv\\Scripts\\python.exe';
  const env={...process.env,AIOS_RAG_SAFE_ROOTS:root,AIOS_LIVE_RAG_INDEX:index,AIOS_RAG_NO_EMBED:'1'};
  const first=spawnSync(python,[script,meta],{encoding:'utf8',env});assert.equal(first.status,0,first.stderr);
  const records=fs.readFileSync(index,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));assert.equal(records.length,1);assert.match(records[0].passage,/professionnalité enseignante/);assert.equal(records[0].status,'UNVERIFIED');
  const second=spawnSync(python,[script,meta],{encoding:'utf8',env});assert.equal(second.status,0,second.stderr);assert.equal(fs.readFileSync(index,'utf8').trim().split(/\r?\n/).length,1,'la seconde indexation ne doit pas dupliquer les passages');
  const metadata=JSON.parse(fs.readFileSync(meta,'utf8'));assert.equal(metadata.rag_index_status,'COMPLETE');assert.equal(metadata.rag_chunk_count,1);
  assert.equal(metadata.rag_index_attempts,0);assert.equal(metadata.rag_next_retry_at,null);
  assert.equal(metadata.rag_index_version,2);assert.equal(records[0].passage.includes('\n'),false,'les passages destinés au RAG doivent être normalisés pour la lecture et l’audio');
  const unsupported=path.join(root,'annexe.bin');const unsupportedMeta=unsupported+'.meta.json';fs.writeFileSync(unsupported,'binaire','utf8');fs.writeFileSync(unsupportedMeta,JSON.stringify({source_path:unsupported,report_processing:'COMPLETE'}),'utf8');
  const skipped=spawnSync(python,[script,unsupportedMeta],{encoding:'utf8',env});assert.equal(skipped.status,0,skipped.stderr);const skippedMeta=JSON.parse(fs.readFileSync(unsupportedMeta,'utf8'));assert.equal(skippedMeta.rag_index_status,'SKIPPED');assert.equal(skippedMeta.rag_next_retry_at,null);
  console.log('Library live RAG contract: OK (upsert atomique, provenance, déduplication).');
} finally { fs.rmSync(root,{recursive:true,force:true}); }
