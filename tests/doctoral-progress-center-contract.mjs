import assert from 'node:assert/strict';
import {createDoctoralProgressCenter} from '../src/doctoral-progress-center.mjs';

const source=(id,hypothesis)=>({id:`evidence:${id}`,decision:'pending',source:{report_id:'r',passage_id:id,title:`Source ${id}`,authors:['A. Auteur'],year:'2026',page:2,quote:`Passage exact ${id} suffisamment long et traçable.`,source_identifiable:true,passage_status:'VERIFIED'},priority:{score:90,label:'Essentiel'},articulation:{links:[{hypothesis,relation_type:'SUPPORTS',reason:'Indices précis.'}]},suggested_concepts:['appropriation']});
const excluded={...source('toc','H3'),quality:{level:'sommaire',reason:'sommaire'},priority:{score:0,label:'Écarté automatiquement'}};
const duplicate={...source('duplicate','H4'),source:{...source('p1','H1').source,passage_id:'duplicate'},id:'evidence:duplicate'};
const candidates={candidates:[excluded,source('p1','H1'),source('p2','H2'),source('p3','H3'),duplicate,source('p4','H4')],counts:{total_candidates:6}};
const matrix={hypotheses:['H1','H2','H3','H4'].map(id=>({id,title:id,workflow_score:25,readiness:{code:'FRAGILE'},counts:{challenges:0},gaps:[{code:'NO_CHALLENGE',label:'Contre-preuve absente'}]}))};
const center=createDoctoralProgressCenter({
  libraryProvider:()=>({files:[{virtual_reference:false,document_role:'source',report_processing:'COMPLETE'},{virtual_reference:false,document_role:'source',report_processing:'QUEUED'}]}),
  ragProvider:()=>({complete:1,pending:1,errors:0}), candidateProvider:()=>candidates,
  workshopProvider:()=>({items:[],counts:{rejected:0}}), claimProvider:()=>({claims:[],counts:{total:0,states:{accepted:0},with_counter_evidence:0}}),
  manuscriptProvider:()=>({totals:{words:120},evidence:{status:'UNVERIFIED'},chapters:[{id:'introduction',words:120,citations:[]},{id:'discussion',words:20,citations:[]}]}),
  pilotageProvider:()=>({counts:{a_lire:2,lus:1}}), matrixBuilder:()=>matrix,
  reviewBuilder:()=>({counts:{total:4,urgent:0,robot:4,human:0,ready:0}}), cacheTtlMs:0
}).build();
assert.equal(center.stages.length,5);
assert.equal(center.stages[0].percent,50);
assert.equal(center.stages[1].percent,50);
assert.equal(center.daily_batch.length,4);
assert.deepEqual(center.daily_batch.map(item=>item.hypotheses[0]),['H1','H2','H3','H4']);
assert.equal(center.daily_batch.some(item=>item.id===excluded.id),false);
assert.equal(center.daily_batch.some(item=>item.id===duplicate.id),false);
assert.equal(center.counts.precise_passages,4);
assert.equal(center.policy.automatic_scientific_validation,false);
assert.equal(center.policy.workflow_percent_is_not_thesis_completion,true);
assert.ok(center.operational_progress>=0&&center.operational_progress<=100);
assert.match(center.daily_batch[0].decision_url,/atelier-preuves/);
assert.equal(JSON.stringify(center).includes('consentements'),false);
console.log('doctoral-progress-center-contract: ok');
