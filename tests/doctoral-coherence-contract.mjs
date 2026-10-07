import assert from 'node:assert/strict';
import {buildDoctoralCoherence,__test} from '../src/doctoral-coherence.mjs';

assert.equal(__test.hypothesisKey({id:'hypothesis:h2'}),'H2');
assert.equal(__test.readiness(80),'étayée');
const evidence={id:'ev-1',decision:'accepted',validation_state:'validated',buckets:['H1'],source:{title:'Article',passage_status:'VERIFIED'}};
const result=buildDoctoralCoherence({
  linkProvider:()=>({entities:[
    {id:'hypothesis:h1',kind:'hypothesis',label:'H1 · Activité',status:'INFERENCE'},
    {id:'concept:instrument',kind:'concept',label:'Genèse instrumentale',status:'PARTIAL'}
  ],relations:[{source_id:'hypothesis:h1',target_id:'concept:instrument',state:'validated',status:'INFERENCE'}]}),
  claimProvider:()=>({claims:[{id:'claim-1',statement:'Une affirmation suffisamment longue pour le test',status:'VERIFIED',state:'accepted',hypotheses:['H1'],chapters:['cadre-theorique'],concepts:['Instrument'],evidence_ids:['ev-1'],counter_evidence_ids:[],evidence:[evidence],counter_evidence:[]}]}),
  evidenceProvider:()=>({items:[evidence]}),
  coverageProvider:()=>({hypotheses:{H1:['cadre-theorique']},chapters:[{id:'cadre-theorique',title:'Cadre',score:50,status:'en_construction',gaps:['Développer la rédaction']}]})
});
assert.equal(result.hypotheses.length,4);
assert.equal(result.hypotheses[0].counts.verified_evidence,1);
assert.equal(result.hypotheses[0].counts.claims,1);
assert.ok(result.hypotheses[0].workflow_score>=75);
assert.equal(result.hypotheses[1].next_action.kind,'claim');
assert.equal(result.policy.score_is_not_truth,true);
assert.equal(result.unused_evidence_count,0);
console.log('doctoral-coherence-contract: OK');
