import assert from 'node:assert/strict';
import {generateClaimCandidates} from '../src/claim-candidates.mjs';

const evidence={items:[
  {id:'evidence:a',decision:'accepted',validation_state:'validated',buckets:['H1'],suggested_hypotheses:['H1'],source:{title:'Article A',page:12,quote:'Les enseignants ajustent leurs schèmes dans l usage situé de l outil.',passage_status:'VERIFIED'},citation_draft:'Article A, p. 12'},
  {id:'evidence:b',decision:'corrected',validation_state:'validated',buckets:['methodology'],source:{title:'Article B',page:4,quote:'Les entretiens permettent de reconstruire les logiques d appropriation.',passage_status:'PARTIAL'},citation_draft:'Article B, p. 4'},
  {id:'evidence:rejected',decision:'rejected',validation_state:'rejected',source:{title:'Rejet',quote:'Ne doit pas servir.',passage_status:'VERIFIED'}}
]};
const claims={claims:[]};
const chat=async()=>JSON.stringify({candidates:[{statement:'Les usages situés de l IA peuvent participer à une reconfiguration des schèmes professionnels enseignants.',kind:'interpretation',evidence_ids:['evidence:a','evidence:invented'],hypotheses:['H1'],concepts:['schèmes professionnels'],chapters:['cadre-theorique'],rationale:'Le passage décrit explicitement un ajustement des schèmes ; la portée causale reste à discuter.'}]});

const result=await generateClaimCandidates({evidence_ids:['evidence:a'],max_candidates:3},{chat,evidenceProvider:()=>evidence,claimProvider:()=>claims});
assert.equal(result.candidates.length,1);
assert.equal(result.candidates[0].status,'INFERENCE');
assert.deepEqual(result.candidates[0].evidence_ids,['evidence:a']);
assert.equal(result.candidates[0].suggested_status_after_human_review,'VERIFIED');
assert.equal(result.policy.candidates_are_not_claims,true);
assert.equal(result.policy.source_documents_sent_to_model,false);
assert.ok(!JSON.stringify(result).includes('evidence:invented'));

const duplicate=await generateClaimCandidates({evidence_ids:['evidence:a']},{chat,evidenceProvider:()=>evidence,claimProvider:()=>({claims:[{statement:result.candidates[0].statement,evidence_ids:['evidence:a']} ]})});
assert.equal(duplicate.candidates.length,0);
const fallback=await generateClaimCandidates({evidence_ids:['evidence:b'],max_candidates:1},{chat:async()=>{throw new Error('hors ligne')},evidenceProvider:()=>evidence,claimProvider:()=>claims});
assert.equal(fallback.candidates.length,1);
assert.equal(fallback.candidates[0].status,'INFERENCE');
assert.equal(fallback.candidates[0].suggested_status_after_human_review,'PARTIAL');
assert.equal(fallback.diagnostics.fallback_used,true);
await assert.rejects(()=>generateClaimCandidates({},{chat,evidenceProvider:()=>({items:[{...evidence.items[0],researcher_note:'Consentement du participant identifié'}]}),claimProvider:()=>claims}),/contenu sensible/);
console.log('claim-candidates-contract: OK');
