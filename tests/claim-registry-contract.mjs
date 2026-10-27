import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createClaimRegistry} from '../src/claim-registry.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-claims-')),file=path.join(root,'claims.json');
const evidence={items:[
  {id:'evidence:verified',decision:'accepted',validation_state:'validated',source:{passage_status:'VERIFIED',source_identifiable:true,library_id:'doc-a',passage_id:'p1',title:'Article A',page:12,quote:'Passage vérifié.'},citation_draft:'Article A, p. 12'},
  {id:'evidence:partial',decision:'corrected',validation_state:'validated',source:{passage_status:'PARTIAL',source_identifiable:true,library_id:'doc-b',passage_id:'p2',title:'Article B',page:null,quote:'Passage partiel.'},citation_draft:'Article B'},
  {id:'evidence:untraceable',decision:'accepted',validation_state:'validated',source:{passage_status:'VERIFIED',source_identifiable:false,title:'Référence incertaine',page:4,quote:'Passage sans provenance contrôlée.'},citation_draft:'Référence incertaine'},
  {id:'evidence:rejected',decision:'rejected',validation_state:'rejected',source:{passage_status:'VERIFIED'}}
]};
try{
  const registry=createClaimRegistry({file,evidenceProvider:()=>evidence});
  assert.throws(()=>registry.create({statement:'Une affirmation suffisamment longue pour être testée.'}),/confirmation humaine/);
  assert.throws(()=>registry.create({statement:'Cette affirmation se fonde sur un consensus de modèles.',status:'VERIFIED',human_confirmation:true}),/passage VERIFIED/);
  const claim=registry.create({statement:'Les usages de l IA peuvent reconfigurer certains schèmes professionnels enseignants.',kind:'argument',status:'VERIFIED',state:'review',hypotheses:['H1'],concepts:['schèmes professionnels'],chapters:['cadre-theorique'],evidence_ids:['evidence:verified'],human_confirmation:true});
  assert.equal(claim.status,'VERIFIED');assert.equal(claim.evidence.length,1);assert.equal(claim.assessment.recommended_status,'VERIFIED');
  assert.throws(()=>registry.create({statement:'Cette affirmation repose sur un passage exact mais une source non traçable.',status:'VERIFIED',evidence_ids:['evidence:untraceable'],human_confirmation:true}),/source traçable/);
  assert.throws(()=>registry.update({id:claim.id,status:'VERIFIED',evidence_ids:['evidence:partial'],human_confirmation:true}),/passage VERIFIED/);
  const contradicted=registry.update({id:claim.id,status:'CONTRADICTED',evidence_ids:['evidence:verified'],counter_evidence_ids:['evidence:partial'],human_confirmation:true});
  assert.equal(contradicted.assessment.counter_count,1);assert.equal(registry.list({hypothesis:'H1'}).claims.length,1);
  assert.throws(()=>registry.update({id:claim.id,evidence_ids:['evidence:rejected'],human_confirmation:true}),/preuve validée introuvable/);
  assert.throws(()=>registry.update({id:claim.id,researcher_note:'Consentement signé du participant',human_confirmation:true}),/refusés/);
  assert.equal(registry.detail(claim.id).audit.length,2);
  assert.equal(registry.archive({id:claim.id,human_confirmation:true}).recoverable,true);assert.equal(registry.list({includeArchive:true}).counts.archive,1);
  registry.restore({id:claim.id,human_confirmation:true});assert.equal(registry.list().counts.total,1);assert.equal(registry.detail(claim.id).audit.length,4);
  console.log('claim-registry-contract: OK');
}finally{fs.rmSync(root,{recursive:true,force:true})}
