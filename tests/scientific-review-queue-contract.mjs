import assert from 'node:assert/strict';
import {buildScientificReviewQueue} from '../src/scientific-review-queue.mjs';

const queue=buildScientificReviewQueue({
  evidenceProvider:()=>({candidates:[{id:'e1',decision:'pending',source:{title:'Article A',report_id:'r1',passage_id:'p1',page:12,passage_status:'PARTIAL'}}]}),
  podcastProvider:()=>({episodes:[{id:'pod-1',title:'Projet de recherche',status:'review_blocked',audit_totals:{blocking:3},input:{duration_minutes:30,level:'doctoral'},updated_at:'2026-09-13T10:00:00Z'}]}),
  claimProvider:()=>({claims:[{id:'c1',statement:'Affirmation à contrôler',state:'review',status:'UNVERIFIED',assessment:{support_count:0,counter_count:0,recommended_status:'UNVERIFIED'},hypotheses:['H1']}]}),
  linkProvider:()=>({entities:[{id:'a',label:'Concept A'},{id:'b',label:'H1'}],relations:[{id:'l1',source_id:'a',target_id:'b',type:'relates_to',status:'INFERENCE',state:'proposed',reason:'Lien à contrôler.'}]})
});
assert.equal(queue.counts.total,4);assert.equal(queue.counts.urgent,1);assert.equal(queue.items[0].category,'podcast');assert.match(queue.items.find(item=>item.category==='passage').url,/atelier-preuves/);assert.equal(queue.policy.automatic_scientific_validation,false);assert.equal(queue.policy.authorization_is_not_validation,true);assert.equal(queue.policy.model_consensus_is_evidence,false);
const filtered=buildScientificReviewQueue({evidenceProvider:()=>({candidates:[{id:'x',decision:'pending',source:{title:'Consentements participants identifiés'}}]}),podcastProvider:()=>({episodes:[]}),claimProvider:()=>({claims:[]}),linkProvider:()=>({entities:[],relations:[]})});assert.equal(filtered.items.length,0,'les intitulés sensibles ne doivent pas entrer dans la file');
console.log('Scientific review queue contract: OK');
