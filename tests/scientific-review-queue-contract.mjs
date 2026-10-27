import assert from 'node:assert/strict';
import {buildScientificReviewQueue} from '../src/scientific-review-queue.mjs';

const emptyWorkshop=()=>({items:[],manuscript_queue:[]});
const queue=buildScientificReviewQueue({
  evidenceProvider:()=>({candidates:[{id:'e1',decision:'pending',source:{title:'Article A',report_id:'r1',passage_id:'p1',page:12,passage_status:'VERIFIED'}}]}),
  workshopProvider:emptyWorkshop,
  podcastProvider:()=>({episodes:[{id:'pod-1',title:'Projet de recherche',status:'review_blocked',audit_totals:{blocking:3},input:{duration_minutes:30,level:'doctoral'},updated_at:'2026-09-13T10:00:00Z'}]}),
  claimProvider:()=>({claims:[{id:'c1',statement:'Affirmation à contrôler',state:'review',status:'UNVERIFIED',assessment:{support_count:0,counter_count:0,recommended_status:'UNVERIFIED'},hypotheses:['H1']}]}),
  linkProvider:()=>({entities:[{id:'a',label:'Concept A'},{id:'b',label:'H1'}],relations:[{id:'l1',source_id:'a',target_id:'b',type:'relates_to',status:'INFERENCE',state:'proposed',reason:'Lien à contrôler.'}]})
});
const robot=queue.items.find(item=>item.category==='passage');
assert.equal(queue.counts.total,4);
assert.equal(queue.counts.urgent,1);
assert.equal(queue.counts.robot,1);
assert.equal(queue.counts.daily,4);
assert.equal(queue.daily_focus.length,4);
assert.equal(robot.stage,'robot');
assert.equal(robot.status,'VERIFIED_ROBOT');
assert.match(robot.url,/atelier-preuves/);
assert.equal(queue.policy.automatic_scientific_validation,false);
assert.equal(queue.policy.authorization_is_not_validation,true);
assert.equal(queue.policy.robot_verification_is_not_human_validation,true);
assert.equal(queue.policy.model_consensus_is_evidence,false);
assert.equal(queue.policy.daily_focus_limit,5);

const human=buildScientificReviewQueue({
  evidenceProvider:()=>({candidates:[]}),
  workshopProvider:()=>({items:[{id:'e2',decision:'accepted',source:{title:'Article B',report_id:'r2',passage_id:'p2',page:8}}],manuscript_queue:[]}),
  podcastProvider:()=>({episodes:[]}),claimProvider:()=>({claims:[]}),linkProvider:()=>({entities:[],relations:[]})
});
assert.equal(human.counts.human,1);
assert.equal(human.items[0].stage,'human');
assert.equal(human.items[0].status,'VERIFIED_HUMAN');

const ready=buildScientificReviewQueue({
  evidenceProvider:()=>({candidates:[]}),
  workshopProvider:()=>({items:[{id:'e2',decision:'accepted',source:{title:'Article B',report_id:'r2',passage_id:'p2',page:8}}],manuscript_queue:[{id:'m1',evidence_id:'e2',chapter_id:'chapitre-1',status:'PROPOSED'}]}),
  podcastProvider:()=>({episodes:[]}),claimProvider:()=>({claims:[]}),linkProvider:()=>({entities:[],relations:[]})
});
assert.equal(ready.counts.ready,1);
assert.equal(ready.items[0].stage,'ready');
assert.equal(ready.items[0].chapter_id,'chapitre-1');

const filtered=buildScientificReviewQueue({evidenceProvider:()=>({candidates:[{id:'x',decision:'pending',source:{title:'Consentements participants identifiés'}}]}),workshopProvider:emptyWorkshop,podcastProvider:()=>({episodes:[]}),claimProvider:()=>({claims:[]}),linkProvider:()=>({entities:[],relations:[]})});
assert.equal(filtered.items.length,0,'les intitulés sensibles ne doivent pas entrer dans la file');
console.log('Scientific review queue contract: OK');
