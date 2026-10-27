import assert from 'node:assert/strict';
import {createPostValidationPipeline} from '../src/post-validation-pipeline.mjs';

const validated={id:'evidence:main',decision:'accepted',validation_state:'validated',buckets:['H2'],corrected_relevance:'Ce passage documente une régulation informelle.',researcher_note:'À discuter sans généraliser.',validated_at:'2026-10-09T10:00:00Z',source:{report_id:'r1',passage_id:'p1',title:'Article principal',authors:['A. Auteur'],page:12,quote:'Passage principal exact et localisé.'}};
const supporting={id:'evidence:main',suggested_concepts:['régulation'],relevance:'Pertinent pour H2.',source:{...validated.source,source_identifiable:true},articulation:{links:[{hypothesis:'H2',relation_type:'SUPPORTS',reason:'Le passage décrit une norme informelle.',concepts:['norme']}]}};
const counter={id:'evidence:counter',priority:{score:88},source:{report_id:'r2',passage_id:'p2',title:'Cas contraire',authors:['B. Auteur'],page:8,quote:'Ce cas montre au contraire une règle partagée.',source_identifiable:true},articulation:{links:[{hypothesis:'H2',relation_type:'CHALLENGES',reason:'Cas négatif.'}]}};
let candidateCalls=0;
const pipeline=createPostValidationPipeline({
  workshopProvider:()=>({items:[validated],manuscript_queue:[]}),
  candidateProvider:()=>{candidateCalls+=1;return {candidates:[supporting,counter]}},
  claimProvider:()=>({claims:[]}),cacheTtlMs:0
}).build();
assert.equal(candidateCalls,1);
assert.equal(pipeline.counts.total,1);
assert.equal(pipeline.counts.to_formulate,1);
assert.equal(pipeline.counts.with_counter_evidence,1);
assert.equal(pipeline.dossiers[0].placement.id,'discussion');
assert.equal(pipeline.dossiers[0].placement.status,'INFERENCE');
assert.equal(pipeline.dossiers[0].claim_proposal.requires_human_formulation,true);
assert.match(pipeline.dossiers[0].claim_proposal.url,/evidence%3Amain/);
assert.equal(pipeline.policy.automatic_claim_creation,false);
assert.equal(pipeline.policy.automatic_manuscript_insertion,false);

let emptyCandidateCalls=0;
const empty=createPostValidationPipeline({workshopProvider:()=>({items:[],manuscript_queue:[]}),candidateProvider:()=>{emptyCandidateCalls+=1;return {candidates:[]}},cacheTtlMs:0}).build();
assert.equal(emptyCandidateCalls,0);
assert.equal(empty.counts.total,0);
console.log('post-validation-pipeline-contract: ok');
