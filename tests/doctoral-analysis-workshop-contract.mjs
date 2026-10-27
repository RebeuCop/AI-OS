import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateDoctoralWritingProposal,getDoctoralAnalysis,runDoctoralAnalysis,validateDoctoralAnalysisInput,__test} from '../src/doctoral-analysis-workshop.mjs';

assert.throws(()=>validateDoctoralAnalysisInput({}),/objectif obligatoire/);
assert.throws(()=>validateDoctoralAnalysisInput({question:'Comparer'}),/sélectionnez/);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-doctoral-analysis-'));
let calls=0;
const analysis=await runDoctoralAnalysis({question:'Comparer les concepts',document_ids:['doc-1'],mode:'comparaison'},{
  root,
  retrieve:async()=>({method:'mock',results:[{chunk_id:'chunk-1',document_id:'doc-1',source_path:'article.pdf',locator:{page:3},passage:'Passage exact.',document_sha256:'a',passage_sha256:'b',source_identity_status:'PARTIAL'}]}),
  chat:async({purpose})=>{calls+=1;if(purpose==='inventory')return JSON.stringify({summary:'Inventaire',concepts:[{claim:'Concept',evidence_markers:['RAG-1']}],documents:[]});if(purpose==='synthesis')return JSON.stringify({executive_summary:'Synthèse',articulations:[{claim:'Lien proposé',status:'INFERENCE',evidence_markers:['RAG-1']}],concepts:[],convergences:[],divergences:[],open_questions:[]});if(purpose==='critique')return JSON.stringify({weaknesses:[{claim:'Limite',evidence_markers:['RAG-1']}],jury_questions:[],next_actions:[]});return JSON.stringify({research_problem:{claim:'Problème',status:'INFERENCE',evidence_markers:['RAG-1']},argumentative_chain:[{claim:'Chaîne',function:'Relier',status:'INFERENCE',evidence_markers:['RAG-1']}],missing_evidence:[],downstream_briefs:{writing:'Écrire',mirror:'Explorer',podcast:'Expliquer'}});}
});
assert.equal(calls,4);
assert.equal(analysis.architecture.downstream_briefs.podcast,'Expliquer');
assert.equal(analysis.policy.canonical_thesis_write,false);
assert.equal(analysis.citations[0].marker,'RAG-1');
assert.equal(analysis.policy.consensus_is_not_evidence,true);
assert.equal(analysis.synthesis.articulations[0].status,'INFERENCE');
assert.equal(analysis.scientific_audit.claim_count,4);
assert.equal(analysis.scientific_audit.supported_claim_count,4);
assert.equal(analysis.scientific_audit.coverage_percent,100);
assert.equal(analysis.scientific_audit.source_count,1);
assert.match(analysis.scientific_audit.warnings[0],/seul document/);
const audit=__test.scientificAudit({concepts:[{claim:'Sans preuve',status:'PARTIAL',evidence_markers:[]}]},{},analysis.citations);
assert.equal(audit.decision,'REVIEW_REQUIRED');
assert.equal(audit.unsupported_claims.length,1);
const emptyAudit=__test.scientificAudit({}, {}, analysis.citations);
assert.equal(emptyAudit.decision,'REVIEW_REQUIRED');
assert.match(emptyAudit.warnings.join(' '),/Aucune affirmation structurée/);
assert.ok(fs.existsSync(path.join(root,`${analysis.id}.json`)));
const legacyId='ANALYSE-20261009202020-81c6b41c';
fs.writeFileSync(path.join(root,`${legacyId}.json`),JSON.stringify({id:legacyId}),'utf8');
assert.equal(getDoctoralAnalysis(legacyId,{root}).id,legacyId);
let retryCalls=0;
const retryRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aios-doctoral-analysis-retry-'));
const retried=await runDoctoralAnalysis({question:'Tester le contrat de sortie',document_ids:['doc-1']},{
  root:retryRoot,
  retrieve:async()=>({method:'mock',results:[{chunk_id:'chunk-1',document_id:'doc-1',source_path:'article.pdf',locator:{page:3},passage:'Passage exact.',document_sha256:'a',passage_sha256:'b',source_identity_status:'PARTIAL'}]}),
  chat:async({purpose})=>{retryCalls+=1;if(purpose==='inventory'&&retryCalls===1)return JSON.stringify({assertion:'Format trop pauvre',evidence:[]});if(purpose==='inventory')return JSON.stringify({summary:'Inventaire',documents:[],concepts:[],methods:[],hypotheses:[]});if(purpose==='synthesis')return JSON.stringify({executive_summary:'Synthèse',concepts:[],articulations:[]});if(purpose==='critique')return JSON.stringify({weaknesses:[],next_actions:[]});return JSON.stringify({research_problem:{claim:'Problème',status:'INFERENCE',evidence_markers:['RAG-1']},downstream_briefs:{writing:'Écrire',mirror:'Explorer',podcast:'Expliquer'}})}
});
assert.equal(retryCalls,5);
assert.equal(retried.inventory.summary,'Inventaire');
fs.rmSync(retryRoot,{recursive:true,force:true});
const writing=await generateDoctoralWritingProposal({draft:'Ce passage mérite une meilleure articulation conceptuelle.',mode:'approfondir',instruction:'Rester prudent.'},{analysis,chat:async()=>JSON.stringify({proposal:'Proposition soutenue [RAG-1].',editorial_notes:[{change:'Articulation',reason:'Clarté'}],unsupported_points:[],questions_for_author:['Préciser le terrain ?'],source_anchors:[{marker:'RAG-1',use:'Appui conceptuel'},{marker:'RAG-99',use:'Invalide'}]})});
assert.equal(writing.policy.proposal_not_evidence,true);
assert.equal(writing.policy.original_untouched,true);
assert.equal(writing.source_anchors.length,1);
assert.equal(writing.source_audit.invalid_source_markers.length,1);
assert.equal(writing.source_audit.review_required,true);
fs.rmSync(root,{recursive:true,force:true});
console.log('doctoral-analysis-workshop-contract: OK');
