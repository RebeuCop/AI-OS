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
const carPack=await resolvePodcastSources({format:'lecture_integrale',source_mode:'selected',selected_source_ids:['library-1'],topic:'Lecture intégrale'}, {
  libraryProvider:()=>({files:[item]}),fileResolver:()=>({fullPath:'C:\\safe\\Projet_recherche.pdf'}),
  extractor:async()=>({document_sha256:'document-hash',passages}),reportLoader:()=>({summary:{text:'Résumé de travail.'},thesis_relevance:{concepts:['professionnalité'],methodology:['entretiens'],hypothesis_links:[]}})
});
assert.equal(carPack.full_reading,true,'le Pack voiture doit signaler une extraction intégrale');
assert.equal(carPack.sources.length,passages.length,'aucun passage du document ne doit être écarté de la lecture intégrale');
assert.ok(carPack.sources.every(source=>source.source_id.startsWith('READ-')),'les passages lus doivent avoir des identifiants dédiés');
const englishItem={...item,id:'library-en',name:'English_article.pdf',language:'en',sha256:'english-hash',translation_library_id:'library-fr'};
const translatedItem={...item,id:'library-fr',name:'English_article — traduction française.md',language:'fr',translation_of_library_id:'library-en',translation_of_sha256:'english-hash'};
const englishPassages=Array.from({length:3},(_,index)=>({locator:{type:'page',page:index+1},passage:'The study is based on the practices of teachers and the ways in which they use generative artificial intelligence in their work.'}));
const frenchPassages=Array.from({length:3},(_,index)=>({locator:{type:'page',page:index+1},passage:'Cette étude porte sur les pratiques des enseignants et sur les manières dont ils utilisent l’intelligence artificielle générative dans leur travail.'}));
const translatedPack=await resolvePodcastSources({format:'lecture_integrale',source_mode:'selected',selected_source_ids:['library-en'],topic:'Lecture intégrale'}, {
  libraryProvider:()=>({files:[englishItem,translatedItem]}),
  fileResolver:id=>({fullPath:id==='library-fr'?'C:\\safe\\article-fr.md':'C:\\safe\\article-en.pdf'}),
  extractor:async file=>({document_sha256:file.endsWith('.md')?'french-hash':'english-hash',passages:file.endsWith('.md')?frenchPassages:englishPassages}),
  reportLoader:()=>({summary:{text:'Résumé.'},thesis_relevance:{}})
});
assert.equal(translatedPack.document.translation_used,true,'un document anglais doit utiliser sa traduction française associée');
assert.ok(translatedPack.sources.every(source=>source.passage.includes('Cette étude')),'le texte anglais ne doit pas être envoyé au TTS français');
assert.ok(translatedPack.sources.every(source=>source.library_id==='library-en'),'la preuve doit rester rattachée au document original');
assert.ok(translatedPack.sources.every(source=>source.original_document_url.includes('library-en')),'le lien de citation doit ouvrir l’original');
assert.ok(translatedPack.sources.every(source=>source.translation_document_url.includes('library-fr')),'la version française doit rester accessible séparément');
assert.ok(translatedPack.sources.every(source=>source.translation_status==='MACHINE_TRANSLATION'),'la traduction ne doit jamais être confondue avec une source originale');
await assert.rejects(()=>resolvePodcastSources({format:'lecture_integrale',source_mode:'selected',selected_source_ids:['library-en'],topic:'Lecture intégrale'}, {
  libraryProvider:()=>({files:[{...englishItem,translation_library_id:''}]}),fileResolver:()=>({fullPath:'C:\\safe\\article-en.pdf'}),extractor:async()=>({document_sha256:'english-hash',passages:englishPassages}),reportLoader:()=>null
}),/traduction française exploitable/);
await assert.rejects(()=>resolvePodcastSources({format:'lecture_integrale',source_mode:'library',selected_source_ids:[],topic:'Lecture'}, {libraryProvider:()=>({files:[item]})}),/exactement un document/);
console.log('Podcast sources contract: OK (extraction locale, couverture et statut du rapport).');
