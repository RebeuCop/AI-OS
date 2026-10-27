import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createConversationDocumentFactory,__test} from '../src/conversation-documents.mjs';

const source={id:'book-1',name:'Usages et enjeux des technologies de communication Par Francis Jauréguiberry et Serge Proulx.pdf',document_role:'source',canonical_source:true,virtual_reference:false,rag_index_status:'COMPLETE',authors:['Francis Jauréguiberry','Serge Proulx'],year:'2011',report_id:'report-1',status:'PARTIAL'};
assert.equal(__test.extractRequestedTitle('Analyse « Usages et enjeux des technologies de communication » en PDF'),'Usages et enjeux des technologies de communication');
assert.equal(__test.findLibrarySource({files:[source]},'Analyse complète de « Usages et enjeux des technologies de communication »').id,'book-1');
const passages=[
  {chunk_id:'1',locator:{page:6},passage:'Introduction Francis Jauréguiberry, Serge Proulx Dans Usages et enjeux des technologies de communication 2011, pages 7 à 9'},
  {chunk_id:'2',locator:{page:7},passage:'Le chapitre introduit la transformation des technologies.'},
  {chunk_id:'3',locator:{page:10},passage:'Derrière les technologies, des visions du monde Dans Usages et enjeux des technologies de communication 2011, pages 10 à 31'},
  {chunk_id:'4',locator:{page:11},passage:'Deux déterminismes sont discutés.'}
];
assert.equal(__test.detectDocumentChapters(passages,source.name).length,2);

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-conversation-docs-'));
const output=path.join(root,'output');
const factory=createConversationDocumentFactory({
  libraryProvider:()=>({files:[source]}),
  resolveLibraryFile:()=>({fullPath:path.join(root,'book.pdf')}),
  reportProvider:()=>({summary:{text:'Résumé général.'},evidence_passages:[{page:7,quote:'Une citation exacte.',relevance:'Elle pose le cadre.'}],thesis_relevance:{concepts:['usage']},status:'PARTIAL'}),
  passagesProvider:()=>passages,
  thesisContextProvider:()=> 'H1 porte sur les écarts au script.',
  chat:async({user})=>user.includes('Contexte actif')?'Ce cadre aide à examiner H1 tout en conservant une réserve interprétative.':'Le chapitre développe son raisonnement dans un contexte social précis.',
  renderBundle:async()=>{fs.mkdirSync(output,{recursive:true});const docx=path.join(output,'analyse.docx'),pdf=path.join(output,'analyse.pdf');fs.writeFileSync(docx,'PK-test');fs.writeFileSync(pdf,'%PDF-test');return {word:{path:docx,sha256:'word'},pdf:{path:pdf,sha256:'pdf'}}},
  stateRoot:path.join(root,'state'),outputRoot:output,rendererPath:path.join(root,'renderer.py')
});
const created=factory.create({request:'Il me faut une analyse complète de « Usages et enjeux des technologies de communication » en PDF et Word'});
let completed=null;
for(let index=0;index<50;index+=1){await new Promise(resolve=>setTimeout(resolve,20));completed=factory.get(created.id);if(completed.status==='COMPLETE')break}
assert.equal(completed.status,'COMPLETE');
assert.ok(completed.files.word.includes('format=docx'));
assert.equal(factory.resolveFile(created.id,'pdf').format,'pdf');
fs.rmSync(root,{recursive:true,force:true});
console.log('conversation-documents-contract: OK');
