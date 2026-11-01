import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-evidence-workshop-'));
process.env.AIOS_EVIDENCE_WORKSHOP_FILE=path.join(root,'evidence-workshop.json');
const module=await import('../src/evidence-workshop.mjs?test='+Date.now());
const toc='Recherches en éducation N° 55 | mars 2024  Dossier. Coordonné par A. Auteur – Édito – 2 – Les usages numériques – 8 – Les pratiques enseignantes – 19 – Discussion – 31.';
const references='Dupont, P. (2022). Un article. Revue, pp. 12-18. Martin, L. (2023). Un ouvrage. Presses universitaires.';
const questionnaire='Ce questionnaire comprend plusieurs séries de questions sur les pratiques professionnelles. Il permet de décrire les usages déclarés et les conditions de travail. Les réponses sont ensuite comparées selon le contexte institutionnel et l’ancienneté.';
assert.equal(module.passageQuality(toc).level,'sommaire');
assert.equal(module.passageQuality(references).level,'bibliographie');
assert.equal(module.passageQuality(questionnaire).level,'exploitable');
assert.equal(module.passageQuality('Fragment court.').level,'fragment');
assert.equal(module.__test.evidencePriority({quality:module.passageQuality(toc),source:{},usefulness_percent:99}).band,'excluded');
const report={
  source:{path:'X:\\Corpus\\article.pdf',name:'Article de test',sha256:'abc123',source_type:'article_scientifique',document_role:'source'},
  source_identity:{status:'VERIFIED',doi:'10.0000/test',url:'https://example.org/article',verified_metadata:{authors:['Autrice Test'],year:'2025'}},
  thesis_relevance:{usefulness_percent:82,concepts:['genèse instrumentale'],hypothesis_links:[{hypothesis:'H1',reason:'Lien proposé'}]},
  evidence_passages:[{id:'p1',page:12,paragraph:3,quote:'Ce passage documente une pratique professionnelle. Il montre comment les usages transforment concrètement une activité de travail enseignante dans un contexte institutionnel précisément décrit par les auteurs.',passage_status:'VERIFIED',verification_level:'VERIFIED_ROBOT',relevance_status:'INFERENCE',relevance:'Éclaire H1.'}]
};
const reportLoader=id=>{assert.equal(id,'report-test');return report};
const libraryIdResolver=value=>{assert.equal(value,report.source.path);return 'doc-test'};
assert.throws(()=>module.saveEvidenceDecision({report_id:'report-test',passage_id:'p1',decision:'accepted',buckets:['H1']},{reportLoader,libraryIdResolver}),/confirmation humaine/);
const accepted=module.saveEvidenceDecision({report_id:'report-test',passage_id:'p1',decision:'accepted',buckets:['H1','methodology'],researcher_note:'Pertinent pour distinguer l’usage de l’appropriation.',human_confirmation:true},{reportLoader,libraryIdResolver});
assert.equal(accepted.source.page,12);
assert.equal(accepted.source.passage_status,'VERIFIED');
assert.equal(accepted.source.source_identifiable,true);
assert.equal(accepted.source.identity_status,'VERIFIED');
assert.equal(accepted.relation_status,'INFERENCE');
assert.deepEqual(accepted.buckets,['H1','methodology']);
// Le passage n'a qu'une page de fichier (pas de printed_page) : la citation ne doit pas la présenter comme une page imprimée.
assert.equal(accepted.source.page_is_printed_number,false);
assert.match(accepted.citation_draft,/page 12 du fichier \(numerotation imprimee non detectee, a verifier\)/);
assert.doesNotMatch(accepted.citation_draft,/p\. 12/);
// À l'inverse, une page imprimée détectée est citée sous la forme usuelle « p. N », sans avertissement.
const printedDraft=module.__test.citationDraft({...accepted.source,page:14,page_is_printed_number:true});
assert.match(printedDraft,/, p\. 14/);
assert.doesNotMatch(printedDraft,/du fichier|a verifier/);
const prepared=module.prepareEvidenceForManuscript({evidence_id:accepted.id,chapter_id:'cadre-theorique',human_confirmation:true});
assert.equal(prepared.status,'PROPOSED');
assert.equal(prepared.inserted,false);
const candidates=module.listEvidenceCandidates({libraryProvider:()=>({files:[{report_id:'report-test',virtual_reference:false,modified_at:'2025-01-01'}]}),reportLoader,libraryIdResolver});
assert.equal(candidates.candidates.length,1);
assert.equal(candidates.candidates[0].decision,'accepted');
assert.equal(candidates.candidates[0].priority.band,'essential');
assert.equal(candidates.counts.documents_scanned,1);
assert.equal(candidates.counts.exploitable_candidates,1);
assert.equal(candidates.counts.excluded_quality,0);
assert.equal(candidates.policy.automatic_acceptance,false);
const imported=module.importCloudReadingCandidate({annotation_id:'annotation-11111111-1111-4111-8111-111111111111',document_id:'doc-cloud',title:'Article annoté hors PC',authors:['Autrice Cloud'],year:'2026',sha256:'a'.repeat(64),page:'18',paragraph:'Discussion',quote:'Ce passage sélectionné pendant la lecture distante présente une proposition complète, précisément localisée et suffisamment développée pour devenir un candidat scientifique à examiner dans l atelier local.',note:'À confronter à H2.',buckets:['H2','problematic'],usefulness_percent:78});
assert.equal(imported.source.passage_status,'UNVERIFIED');
const withImport=module.listEvidenceCandidates({libraryProvider:()=>({files:[]}),hypothesesProvider:()=>({hypotheses:[]})});
assert.equal(withImport.counts.cloud_reading_imports,1);
assert.equal(withImport.candidates[0].decision,'pending');
const acceptedImport=module.saveEvidenceDecision({report_id:imported.source.report_id,passage_id:imported.source.passage_id,decision:'accepted',buckets:['H2'],researcher_note:'Passage contrôlé dans le document original.',human_confirmation:true});
assert.equal(acceptedImport.source.library_id,'doc-cloud');
assert.equal(acceptedImport.validated_by,'Elyes');
assert.throws(()=>module.saveEvidenceDecision({report_id:'report-test',passage_id:'p1',decision:'corrected',buckets:['H1'],human_confirmation:true},{reportLoader,libraryIdResolver}),/correction ou une justification/);
fs.rmSync(root,{recursive:true,force:true});
console.log('evidence-workshop-contract: ok');
