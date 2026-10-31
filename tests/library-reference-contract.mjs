import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'aios-library-reference-'));
process.env.AIOS_LIBRARY_REFERENCE_REGISTRY=path.join(temp,'references.json');
try {
  const {listLibrary,upsertLibraryReferences}=await import('../src/portal-data.mjs?test='+Date.now());
  const result=upsertLibraryReferences([{
    title:'Article protégé de test',authors:['A. Auteur'],year:'2026',doi:'10.1234/example',
    url:'https://doi.org/10.1234/example',access_status:'university_required',evidence_status:'UNVERIFIED',
    thesis_interest:'Éclaire H2 sans valoir preuve.',linked_hypotheses:['H2'],linked_concepts:['travail enseignant']
  }],{origin:'contract_test'});
  assert.equal(result.added,1);
  const item=listLibrary({roots:{}}).files.find(file=>file.virtual_reference);
  assert.ok(item,'référence virtuelle absente');
  assert.equal(item.section,'university_access');
  assert.ok(item.collections.includes('reading'));
  assert.deepEqual(item.linked_hypotheses,['H2']);
  assert.equal(item.status,'UNVERIFIED');
  const duplicate=upsertLibraryReferences([{title:'Même DOI',doi:'10.1234/example',access_status:'university_required'}]);
  assert.equal(duplicate.updated,1);
  upsertLibraryReferences([{title:'Ouvrage du cadre théorique',authors:['B. Auteur'],year:'1995',library_section:'theory',access_status:'metadata_only'}]);
  const theory=listLibrary({roots:{}}).files.find(file=>file.virtual_reference&&file.name==='Ouvrage du cadre théorique');
  assert.equal(theory.section,'theory','une section explicite de référence ne doit pas être déplacée par le robot');
  console.log('library-reference-contract: ok');
} finally { fs.rmSync(temp,{recursive:true,force:true}); }
