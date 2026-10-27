import assert from 'node:assert/strict';
import {articulateCandidate,articulateReport} from '../src/hypothesis-articulation.mjs';

const state={source_file:'Projet-de-recherche_V4.md',hypotheses:[
  {id:'H1',title:"Les usages s'écartent du script",role:'caractérise',statement:"Les usages effectifs s'écartent du scénario inscrit.",refutation:'H1 tombe si les usages sont conformes au script.'},
  {id:'H2',title:"L'absence de prescription produit des régulations privées",role:'explique',statement:'Chaque catégorie élabore ses règles sans coordination.',refutation:"H2 tombe si des règles communes et des discussions d'équipe existent."},
  {id:'H3',title:'La différenciation sociale ne suit pas l’équipement',role:'distribue',statement:"L'appropriation familiale varie avec le rapport à l'école.",refutation:"H3 tombe si l'équipement explique seul les écarts."},
  {id:'H4',title:"L'IA déplace la frontière école-famille",role:'conclut',statement:"L'IA rend discutables les attentes réciproques.",refutation:"H4 tombe si l'outil est neutre et sans tension."},
]};
const candidate=(quote,concepts=[])=>({source:{passage_id:'p1',page:7,quote},relevance:'Piste à discuter.',suggested_concepts:concepts});

const h2=articulateCandidate(candidate("En l'absence de prescription institutionnelle, les équipes élaborent des règles informelles sans coordination ni discussion collective.",['régulation privée']),state);
assert.deepEqual(h2.links.map(link=>link.hypothesis),['H2']);
assert.equal(h2.links[0].relation_type,'SUPPORTS');
assert.equal(h2.links[0].status,'INFERENCE');
assert.equal(h2.assessments.length,4);
assert.equal(h2.assessments.find(item=>item.hypothesis==='H2').recommended,true);

const generic=articulateCandidate(candidate("Les familles utilisent parfois des outils numériques à l'école.",['usage numérique']),state);
assert.equal(generic.links.length,0,'un mot générique ne doit plus relier automatiquement une hypothèse');
assert.equal(generic.assessments.length,4);
assert.ok(generic.assessments.every(item=>item.score<50));
assert.equal(generic.categories.length,2);
assert.ok(generic.categories.every(item=>item.status==='INFERENCE'));

const methodology=articulateCandidate(candidate("L'enquête repose sur des entretiens semi-directifs auprès d'un échantillon diversifié, puis sur un codage par analyse thématique.",['méthode']),state);
assert.equal(methodology.categories.find(item=>item.bucket==='methodology').recommended,true);
assert.ok(methodology.categories.find(item=>item.bucket==='methodology').score>=52);

const problematic=articulateCandidate(candidate("La question de recherche porte sur la tension entre les prescriptions institutionnelles et les usages, un angle mort qui interroge la professionnalité.",['problématique']),state);
assert.equal(problematic.categories.find(item=>item.bucket==='problematic').recommended,true);
assert.ok(problematic.categories.find(item=>item.bucket==='problematic').score>=52);

const counter=articulateCandidate(candidate("Les parents décrivent l'outil comme une calculatrice et aucune tension n'apparaît entre la famille et l'école.",['frontière école-famille']),state);
assert.equal(counter.links[0].hypothesis,'H4');
assert.equal(counter.links[0].relation_type,'CHALLENGES');

const report=articulateReport({thesis_relevance:{concepts:['usage','régulation']},evidence_passages:[
  {id:'p1',page:1,quote:"Le scénario d'usage est détourné et spécialisé selon la tâche.",relevance:''},
  {id:'p2',page:2,quote:"Sans prescription institutionnelle, chaque équipe adopte des règles informelles sans coordination.",relevance:''},
  {id:'p3',page:3,quote:"La différenciation sociale dépend du capital culturel familial et du rapport à l'école.",relevance:''},
]},state);
assert.ok(report.links.length<=2);
assert.equal(report.policy.automatic_proof,false);
console.log('hypothesis-articulation-contract: ok');
