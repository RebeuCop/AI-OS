import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-evidence-workshop-'));
process.env.AIOS_EVIDENCE_WORKSHOP_FILE=path.join(root,'evidence-workshop.json');
const module=await import('../src/evidence-workshop.mjs?test='+Date.now());
const report={
  source:{path:'X:\\Corpus\\article.pdf',name:'Article de test'},
  source_identity:{doi:'10.0000/test',url:'https://example.org/article',verified_metadata:{authors:['Autrice Test'],year:'2025'}},
  thesis_relevance:{usefulness_percent:82,concepts:['genèse instrumentale'],hypothesis_links:[{hypothesis:'H1',reason:'Lien proposé'}]},
  evidence_passages:[{id:'p1',page:12,quote:'Ce passage documente une pratique professionnelle.',passage_status:'VERIFIED',relevance_status:'INFERENCE',relevance:'Éclaire H1.'}]
};
const reportLoader=id=>{assert.equal(id,'report-test');return report};
const libraryIdResolver=value=>{assert.equal(value,report.source.path);return 'doc-test'};
assert.throws(()=>module.saveEvidenceDecision({report_id:'report-test',passage_id:'p1',decision:'accepted',buckets:['H1']},{reportLoader,libraryIdResolver}),/confirmation humaine/);
const accepted=module.saveEvidenceDecision({report_id:'report-test',passage_id:'p1',decision:'accepted',buckets:['H1','methodology'],researcher_note:'Pertinent pour distinguer l’usage de l’appropriation.',human_confirmation:true},{reportLoader,libraryIdResolver});
assert.equal(accepted.source.page,12);
assert.equal(accepted.source.passage_status,'VERIFIED');
assert.equal(accepted.relation_status,'INFERENCE');
assert.deepEqual(accepted.buckets,['H1','methodology']);
assert.match(accepted.citation_draft,/p\. 12/);
const prepared=module.prepareEvidenceForManuscript({evidence_id:accepted.id,chapter_id:'cadre-theorique',human_confirmation:true});
assert.equal(prepared.status,'PROPOSED');
assert.equal(prepared.inserted,false);
const candidates=module.listEvidenceCandidates({libraryProvider:()=>({files:[{report_id:'report-test',virtual_reference:false,modified_at:'2025-01-01'}]}),reportLoader,libraryIdResolver});
assert.equal(candidates.candidates.length,1);
assert.equal(candidates.candidates[0].decision,'accepted');
assert.throws(()=>module.saveEvidenceDecision({report_id:'report-test',passage_id:'p1',decision:'corrected',buckets:['H1'],human_confirmation:true},{reportLoader,libraryIdResolver}),/correction ou une justification/);
fs.rmSync(root,{recursive:true,force:true});
console.log('evidence-workshop-contract: ok');

