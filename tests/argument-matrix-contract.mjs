import assert from 'node:assert/strict';
import {createArgumentMatrix} from '../src/argument-matrix.mjs';

const hypotheses={source_file:'Projet_V4.md',chain_note:'H1 → H2 → H3 → H4',hypotheses:[1,2,3,4].map(n=>({id:`H${n}`,title:`Hypothèse ${n}`,statement:`Énoncé documenté de l’hypothèse ${n}.`,refutation:`Condition de réfutation ${n}.`,role:'teste'}))};
const baseSource={report_id:'report-1',passage_id:'passage-1',title:'Article scientifique',authors:['A. Auteur'],year:'2026',doi:'10.1/test',url:'https://doi.org/10.1/test',page:12,quote:'Un passage exact et localisé soutient ici le mécanisme étudié.',source_identifiable:true,passage_status:'VERIFIED',human_passage_confirmed:false};
const candidate=(relation,id='passage-1')=>({id:`evidence:${id}`,source:{...baseSource,passage_id:id},decision:'pending',priority:{score:80,label:'Prioritaire'},usefulness_percent:82,articulation:{links:[{hypothesis:'H1',relation_type:relation,score:35,confidence:'prudente',reason:'Deux indices précis convergent.',limit:'Le lien reste à valider.',counterpoint:'Chercher un cas négatif.',concepts:['appropriation'],matched_anchors:['appropriation']} ]}});
const matrix=createArgumentMatrix({
  hypothesisProvider:()=>hypotheses,
  candidateProvider:()=>({counts:{documents_scanned:1,total_candidates:3},candidates:[candidate('SUPPORTS'),candidate('CHALLENGES','passage-2'),{...candidate('SUPPORTS','sommaire'),quality:{level:'sommaire',reason:'sommaire'}}]}),
  evidenceProvider:()=>({items:[{id:'evidence:passage-1',decision:'accepted',validation_state:'validated',buckets:['H1']}]}),
  claimProvider:()=>({claims:[{id:'claim-1',statement:'Une affirmation contrôlée assez longue.',status:'PARTIAL',state:'accepted',hypotheses:['H1'],evidence_ids:['evidence:passage-1'],counter_evidence_ids:[],chapters:['discussion'],concepts:['appropriation']}]}),
  readingProvider:()=>({articles:[{title:'Article scientifique',doi:'10.1/test',reading_status:'lu'}]}),
  cacheTtlMs:0
}).build();

const h1=matrix.hypotheses[0];
assert.equal(h1.counts.supports,1);
assert.equal(h1.counts.challenges,1);
assert.equal(h1.supports.some(item=>item.evidence_id==='evidence:sommaire'),false);
assert.equal(h1.counts.human_validated_passages,1);
assert.equal(h1.claims[0].status,'PARTIAL');
assert.equal(h1.reading.read,1);
assert.equal(h1.documents[0].reading_status,'lu');
assert.equal(h1.supports[0].articulation_status,'INFERENCE');
assert.match(h1.supports[0].source.reader_url,/report=report-1/);
assert.equal(matrix.policy.automatic_scientific_validation,false);
assert.equal(matrix.policy.workflow_score_is_not_scientific_validity,true);
assert.ok(h1.workflow_score<100);
assert.ok(matrix.hypotheses[1].gaps.some(item=>item.code==='NO_SUPPORT'));
assert.ok(h1.field_questions.every(item=>item.status==='INFERENCE'));
assert.equal(JSON.stringify(matrix).includes('consentement'),false);
console.log('argument-matrix-contract: ok');
