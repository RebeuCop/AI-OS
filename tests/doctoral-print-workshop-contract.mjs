import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createDoctoralPrintWorkshop} from '../src/doctoral-print-workshop.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-print-workshop-'));
const workshop=createDoctoralPrintWorkshop({
  root,
  learningProvider:()=>({daily_notion:{id:'appropriation',kind:'concept',name:'Appropriation',aios_explanation:'Processus par lequel un acteur transforme un dispositif dans son activité.',question:'Comment définir l’appropriation ?',source:{title:'Fiche de travail',status:'UNVERIFIED'}},concepts:[]}),
  hypothesesProvider:()=>({hypotheses:[{id:'H1',title:'Usages différenciés',statement:'Les usages se distribuent selon les situations professionnelles.',role:'caractérise',relation:'les usages',refutation:'Une homogénéité durable fragiliserait cette hypothèse.'}]}),
  libraryProvider:()=>({files:[{id:'doc-1',name:'Rapport institutionnel',public_summary:'Un rapport public sur les usages enseignants.',thesis_interest:'Situer les pratiques.',status:'PARTIAL',usefulness_percent:88}]})
});
const state=workshop.state();
assert.equal(state.templates.length,5);
assert.ok(state.sources.some(item=>item.kind==='concept'));
assert.ok(state.sources.some(item=>item.kind==='hypothesis'));
assert.ok(state.sources.some(item=>item.kind==='document'));
assert.equal(state.policy.participant_data_excluded,true);
const item=workshop.create({source_id:state.sources.find(source=>source.kind==='hypothesis').id,pack_type:'mastery'});
assert.equal(item.pages_count,4);
const html=fs.readFileSync(workshop.resolvePrint(item.id),'utf8');
for(const expected of ['Imprimer / enregistrer en PDF','Relier à ma thèse','Mémoriser et vérifier','Trace d\'apprentissage, pas preuve scientifique'])assert.ok(html.includes(expected),expected);
assert.ok(!html.includes('RAG-'));
const lesson=workshop.create({source_id:state.sources.find(source=>source.kind==='hypothesis').id,pack_type:'lesson'});
assert.equal(lesson.pages_count,4);
const lessonHtml=fs.readFileSync(workshop.resolvePrint(lesson.id),'utf8');
for(const expected of ['Fiche-leçon','Ce qu\'il faut retenir','Le cours détaillé','Articulation avec la thèse','Questions de contrôle'])assert.ok(lessonHtml.includes(expected),expected);
console.log('doctoral print workshop contract: ok');
