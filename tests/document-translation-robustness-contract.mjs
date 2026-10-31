import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {prepareTranslationText,isDerivedDocument,assessTranslationReliability} from '../src/document-translation.mjs';

// Points de conduite des tables des matières : réduits avant envoi, sans toucher aux abréviations.
assert.equal(prepareTranslationText('Introduction .  .  .  .  .  .  167 by Ryan S. Baker'),'Introduction … 167 by Ryan S. Baker');
assert.equal(prepareTranslationText('Fig. 1. Results, p. 12.'),'Fig. 1. Results, p. 12.');
assert.equal(prepareTranslationText('Chapter 2..........45'),'Chapter 2 … 45');

// Dérivés produits par AIOS : jamais traduits.
assert.equal(isDerivedDocument({name:'article.passages-surlignes.pdf'}),true);
assert.equal(isDerivedDocument({name:'article__fr_aios.html'}),true);
assert.equal(isDerivedDocument({name:'a.pdf',fullPath:'Z:\\AIOS\\03_CORPUS\\03_RAPPORTS_DOCUMENTAIRES\\these\\2026\\a.pdf'}),true);
assert.equal(isDerivedDocument({name:'a.pdf',fullPath:'Z:/AIOS/03_CORPUS/04_TRADUCTIONS_AUTOMATIQUES/a.pdf'}),true);
assert.equal(isDerivedDocument({name:'a.pdf',fullPath:'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER\\VEILLE_AUTOMATIQUE\\2026\\a.pdf'}),false);

// Un segment non traduit compte comme vide dans la fiabilité : le score baisse, rien n'est masqué.
const base={page_count:2,pages_without_text:[],completed:2,chunks:[{text:'The teachers use generative AI in class.',translation:'Les enseignants utilisent l IA générative en classe.'},{text:'Contents . . . . 9',translation:'',untranslated:true}]};
const full={...base,chunks:[base.chunks[0],{...base.chunks[0]}]};
assert.ok(assessTranslationReliability(base).score<assessTranslationReliability(full).score);

// Le traitement d'un échec lié au contenu ne suspend plus tout le document.
const source=fs.readFileSync(path.join(import.meta.dirname,'..','src','document-translation.mjs'),'utf8');
assert.match(source,/CONTENT_FAILURE\.test/);
assert.match(source,/chunk\.untranslated = true/);
assert.match(source,/translate\(\{ text: prepareTranslationText\(chunk\.text\)/);
assert.match(source,/if \(isDerivedDocument\(source\)\) return \{queued:false, reason:'document_derive'\}/);
console.log('document-translation-robustness-contract: OK');
