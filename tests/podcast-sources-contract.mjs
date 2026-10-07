import assert from 'node:assert/strict';
import {resolvePodcastSources, __test} from '../src/podcast-sources.mjs';

const item={id:'library-1',name:'Projet_recherche.pdf',authors:[],year:'',doi:'',status:'UNVERIFIED',source_identity_status:'UNVERIFIED',report_id:'report-1',virtual_reference:false};
const passages=Array.from({length:12},(_,index)=>({locator:{type:'page',page:index+1,fragment:1},passage:`Page ${index+1}. Intelligence artificielle générative et métier enseignant.`,passage_sha256:`hash-${index+1}`}));
const result=await resolvePodcastSources({source_mode:'selected',selected_source_ids:['library-1'],topic:'Analyser le projet de recherche'}, {
  libraryProvider:()=>({files:[item]}), fileResolver:()=>({fullPath:'C:\\safe\\Projet_recherche.pdf'}),
  libraryIdResolver:()=>'', passageRetriever:async()=>({method:'local-test',results:[],warnings:[]}),
  extractor:async()=>({document_sha256:'document-hash',passages}),
  reportLoader:()=>({summary:{text:'Projet sur les transformations du métier enseignant par l’IA générative.'},thesis_relevance:{concepts:['professionnalité'],methodology:['entretiens'],hypothesis_links:[{hypothesis:'H1'}]}})
});
assert.ok(result.sources.length>=10,'les pages du document sélectionné doivent alimenter le podcast');
assert.ok(result.sources.every(source=>source.passage),'aucune fiche vide ne doit remplacer le texte');
assert.equal(result.selected_coverage[0].passage_count,result.sources.length);
assert.equal(result.report_contexts[0].status,'INFERENCE','le résumé du rapport ne doit pas être présenté comme une preuve');
assert.equal(__test.selectPassages(passages,'métier enseignant',5).length,5);
const capped=__test.capSelectedSources([{library_id:'a',passage:'a1'},{library_id:'a',passage:'a2'},{library_id:'b',passage:'b1'}],[{id:'a'},{id:'b'}],2);
assert.deepEqual(capped.map(source=>source.library_id),['a','b'],'chaque document sélectionné doit rester représenté après plafonnement');
const enriched=await resolvePodcastSources({source_mode:'selected',selected_source_ids:['library-1'],topic:'Analyser le projet de recherche'}, {
  libraryProvider:()=>({files:[item]}),fileResolver:()=>({fullPath:'C:\\safe\\Projet_recherche.pdf'}),
  libraryIdResolver:()=>item.id,
  passageRetriever:async()=>({method:'local-test',results:[{source_path:'C:\\safe\\Projet_recherche.pdf',chunk_id:'rag-1',document_id:'doc',locator:{type:'page',page:1,fragment:1},passage:'Passage RAG initial sur la problématique.',passage_sha256:'rag-hash',document_sha256:'document-hash',status:'PARTIAL'}],warnings:[]}),
  extractor:async()=>({document_sha256:'document-hash',passages}),
  reportLoader:()=>({summary:{text:'Résumé.'},thesis_relevance:{}})
});
assert.ok(enriched.sources.length>1,'un document déjà représenté par le RAG doit aussi recevoir une couverture locale complémentaire');
assert.ok(enriched.warnings.some(value=>value.includes('complémentaire')),'la couverture locale complémentaire doit être signalée');
console.log('Podcast sources contract: OK (extraction locale, couverture et statut du rapport).');
