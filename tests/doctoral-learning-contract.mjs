import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-learning-test-'));
process.env.AIOS_LEARNING_ROOT=root;
try {
  const module=await import(`../src/doctoral-learning.mjs?test=${Date.now()}`);
  const item=module.upsertLearningConcept({name:'Genèse instrumentale',kind:'concept',personal_definition:'Une compréhension personnelle.',source_status:'UNVERIFIED'});
  assert.match(item.id,/^learn-/);const initialState=module.getLearningState();assert.equal(initialState.counts.total,1);assert.ok(initialState.daily_notion);assert.equal(initialState.daily_notion.mode,'consolidation');
  const review=module.recordLearningReview({id:item.id,result:'hard',self_rating:2});assert.equal(review.concept.review.interval_days,2);assert.equal(module.getLearningState().sessions.length,1);
  assert.throws(()=>module.upsertLearningConcept({name:'Fausse validation',kind:'concept',source_status:'VERIFIED'}),/source identifiable et un passage exact/);
  const page=fs.readFileSync(new URL('../voice-console/apprentissage.html',import.meta.url),'utf8');for(const marker of ['Apprentissage doctoral','/voice-api/learning','rappel actif','PC + Tailscale privé','id="notionDuJour"','Découvrir l’explication','href="/univers"'])assert.ok(page.includes(marker),marker);
  console.log('doctoral-learning-contract: OK');
} finally { fs.rmSync(root,{recursive:true,force:true}); }
