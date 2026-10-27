import assert from 'node:assert/strict';
import {assessWatchArticle,filterWatchIntake} from '../src/watch-scope.mjs';

const direct={title:'Generative AI practices among primary school teachers and families',authors:['A'],url:'https://example.org/a',priority:'high',thesis_interest:'Étudie les usages différenciés des enseignants et des familles de l’école primaire et éclaire directement H1 et H3.',public_summary:'Appropriation and non-use of generative AI in primary school.',linked_hypotheses:['H1','H3'],linked_concepts:['appropriation','inégalités scolaires']};
assert.equal(assessWatchArticle(direct).accepted,true);
assert.equal(assessWatchArticle({...direct,title:'ChatGPT adoption by university students',public_summary:'Higher education students use generative AI.',thesis_interest:'Étude universitaire sans terrain primaire, conservée seulement pour une comparaison très générale.'}).accepted,false);
assert.equal(assessWatchArticle({...direct,linked_hypotheses:[]}).accepted,false);
assert.equal(assessWatchArticle({...direct,priority:'low'}).accepted,false);
const foundational={title:'Configurations familiales et rapport à l’école',url:'https://example.org/b',priority:'medium',thesis_interest:'Cadre sociologique directement mobilisable pour H3 afin d’éviter une lecture mécanique des inégalités familiales.',public_summary:'Analyse sociologique des familles et du rapport à l’école.',linked_hypotheses:['H3'],linked_concepts:['configurations familiales','rapport à l’école']};
assert.equal(assessWatchArticle(foundational).accepted,true);
const batch=Array.from({length:12},(_,index)=>({...direct,title:direct.title+' '+index,url:'https://example.org/'+index}));batch.push({...batch[0]});
const filtered=filterWatchIntake(batch,{maxItems:8});
assert.equal(filtered.accepted.length,8);assert.equal(filtered.summary.overflow,4);assert.equal(filtered.summary.duplicates,1);
console.log('watch-scope-contract: OK');
