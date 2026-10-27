import assert from 'node:assert/strict';
import {createLiveActionAgent,podcastActionIntent,requestedMinutes,selectForDuration} from '../src/live-action-agent.mjs';

assert.equal(requestedMinutes('demain, 4h de route'),240);
assert.equal(requestedMinutes('trajet de 2 h 30 min'),150);
assert.deepEqual(podcastActionIntent('Fais-moi la liste des podcasts à écouter pour 4 heures de route'),{type:'podcast_trip_plan',duration_minutes:240});
assert.equal(podcastActionIntent('Explique-moi cet article'),null);
const sample=[{id:'a',title:'Article A',duration_minutes:60,relevance_score:120},{id:'b',title:'Article B',duration_minutes:90,relevance_score:118},{id:'c',title:'Article C',duration_minutes:75,relevance_score:116}];
const plan=selectForDuration(sample,210);
assert.equal(plan.selected.length,3);
assert.equal(plan.total_minutes,225);
const manager={list:()=>({episodes:[{id:'a',title:'Professionnalité enseignante',status:'completed',actual_duration_seconds:3600,audio_bytes:1000,evidence_status:'PARTIAL',input:{level:'doctoral'}},{id:'b',title:'Épisode incomplet',status:'paused',actual_duration_seconds:0,audio_bytes:0}]})};
const agent=createLiveActionAgent({podcastManager:manager});
const result=agent.execute({project:'these',text:'Quels podcasts puis-je écouter ?'});
assert.equal(result.handled,true);
assert.equal(result.actions[0].kind,'audio');
assert.match(result.answer,/Professionnalité enseignante/);
assert.equal(agent.execute({project:'personnel',text:'Quels podcasts écouter ?'}),null);
console.log('AIOS Live action agent contract: OK');
