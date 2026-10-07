import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runCoherenceAudit,__test} from '../src/doctoral-manuscript-coherence.mjs';

assert.ok(__test.similarity('La professionnalité enseignante se transforme avec les instruments numériques.','La professionnalité enseignante se transforme avec les instruments numériques.')>.9);
const base=fs.mkdtempSync(path.join(os.tmpdir(),'aios-coh-')),longRoot=path.join(base,'long'),sandboxRoot=path.join(base,'runs'),root=path.join(base,'reports');fs.mkdirSync(longRoot,{recursive:true});fs.mkdirSync(sandboxRoot,{recursive:true});
const projectId='LONG-20261003000000-abcdef12',runIds=['LAB-20261003000001-abcdef12','LAB-20261003000002-abcdef12'];
fs.writeFileSync(path.join(longRoot,`${projectId}.json`),JSON.stringify({id:projectId,status:'COMPLETED',objective:'Étudier la transformation du travail enseignant',target_words:4000,completed_words:4200,plan:{title:'Projet test',central_question:'Comment le travail se transforme-t-il ?',progression:'Du contexte aux mécanismes.'},sections:runIds.map((id,i)=>({index:i+1,title:`Partie ${i+1}`,function:'Fonction',target_words:2000,actual_words:2100,status:'COMPLETED',child_run_id:id}))}));
for(let i=0;i<runIds.length;i++)fs.writeFileSync(path.join(sandboxRoot,`${runIds[i]}.json`),JSON.stringify({id:runIds[i],status:'COMPLETED',writing:{draft:`Argument distinct de la partie ${i+1}. `.repeat(200),word_count_actual:2100,evidence_markers:['RAG-1'],bibliography:['Auteur (2025). Titre.']},analysis:{summary:'Analyse'},outline:{title:`Partie ${i+1}`},quality_gate:{status:'READY_FOR_HUMAN_REVIEW',reasons:[]},audit:{source_count:1,decision:'READY_FOR_HUMAN_REVIEW'}}));
const report=await runCoherenceAudit({long_project_id:projectId},{root,longRoot,sandboxRoot,chat:async()=>JSON.stringify({executive_summary:'Cohérence à relire',problematic_alignment:[],hypothesis_coverage:[],concept_consistency:[],contradictions:[],repetitions:[],missing_transitions:[],source_gaps:[],bibliography_gaps:[],revision_priorities:[]})});
assert.equal(report.metrics.section_count,2);assert.equal(report.policy.canonical_thesis_write,false);assert.ok(fs.existsSync(path.join(root,`${report.id}.md`)));fs.rmSync(base,{recursive:true,force:true});console.log('doctoral-coherence-contract: OK');
