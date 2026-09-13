import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-weekly-plan-')),pilotage=path.join(root,'pilotage');
fs.mkdirSync(pilotage,{recursive:true});
const tasks=[
{id:'task-high',title:'Priorité haute',description:'Travail important',phase:'redaction',status:'a_faire',priority:'haute',due_at:'2026-09-02',created_at:'2026-08-01',updated_at:'2026-08-01',calendar:{state:'draft_local',event_id:null,human_confirmation_required:true}},
{id:'task-current',title:'Travail en cours',description:'Continuer',phase:'lecture',status:'en_cours',priority:'normale',due_at:'2026-09-10',created_at:'2026-08-01',updated_at:'2026-08-01',calendar:{state:'draft_local',event_id:null,human_confirmation_required:true}},
{id:'task-later',title:'Travail ultérieur',description:'Plus tard',phase:'terrain',status:'a_faire',priority:'normale',due_at:'2027-01-10',created_at:'2026-08-01',updated_at:'2026-08-01',calendar:{state:'draft_local',event_id:null,human_confirmation_required:true}},
{id:'task-done',title:'Déjà terminé',phase:'autre',status:'termine',priority:'haute',due_at:'2026-08-01',created_at:'2026-08-01',updated_at:'2026-08-01',calendar:{state:'not_requested',event_id:null,human_confirmation_required:true}}
];
fs.writeFileSync(path.join(pilotage,'tasks.json'),JSON.stringify(tasks),'utf8');fs.writeFileSync(path.join(pilotage,'articles.json'),'[]','utf8');
process.env.AIOS_PILOTAGE_ROOT=pilotage;process.env.AIOS_WEEKLY_PLAN_FILE=path.join(root,'weekly-plan.json');
const weekly=await import('../src/doctoral-weekly-plan.mjs?test='+Date.now());
assert.equal(weekly.__test.mondayOf('2026-09-03'),'2026-08-31');assert.equal(weekly.__test.addMinutes('06:30',45),'07:15');
assert.throws(()=>weekly.generateWeeklyPlan({week_start:'2026-08-31'}),/confirmation humaine/);
const plan=weekly.generateWeeklyPlan({week_start:'2026-09-02',days:['monday','wednesday','friday'],start_time:'06:30',duration_minutes:45,max_sessions:3,human_confirmation:true});
assert.equal(plan.week_start,'2026-08-31');assert.equal(plan.sessions.length,3);assert.equal(plan.sessions[0].task_id,'task-high');assert.deepEqual(plan.sessions.map(item=>item.date),['2026-08-31','2026-09-02','2026-09-04']);assert.equal(plan.state,'DRAFT');
assert.throws(()=>weekly.approveWeeklyPlan({plan_id:plan.id}),/confirmation humaine/);
const approved=weekly.approveWeeklyPlan({plan_id:plan.id,calendar_request:true,human_confirmation:true});assert.equal(approved.plan.state,'CALENDAR_PROPOSED');assert.equal(approved.plan.calendar_event_drafts.length,3);assert.equal(approved.plan.calendar_event_drafts[0].calendar_state,'PROPOSED');assert.match(approved.note,/aucune écriture Google/);
assert.throws(()=>weekly.approveWeeklyPlan({plan_id:plan.id,human_confirmation:true}),/déjà été validé/);
const completed=weekly.completeWeeklySession({plan_id:plan.id,session_id:plan.sessions[0].id,complete_task:true,human_confirmation:true});assert.equal(completed.task_completed,true);
const updatedTasks=JSON.parse(fs.readFileSync(path.join(pilotage,'tasks.json'),'utf8'));assert.equal(updatedTasks.find(item=>item.id==='task-high').status,'termine');
assert.throws(()=>weekly.generateWeeklyPlan({week_start:'2026-08-31',days:['monday'],max_sessions:1,custom_sessions:[{title:'Dossier A',day_key:'monday',start_time:'08:00'},{title:'Dossier B',day_key:'tuesday',start_time:'08:00'}],human_confirmation:true}),/dépasse le total souhaité/);
assert.throws(()=>weekly.generateWeeklyPlan({week_start:'2026-08-31',days:['monday'],max_sessions:2,custom_sessions:[{title:'Dossier A',day_key:'monday',start_time:'08:00'},{title:'Dossier B',day_key:'monday',start_time:'10:00'}],human_confirmation:true}),/un seul créneau doctoral/);
const customPlan=weekly.generateWeeklyPlan({week_start:'2026-08-31',days:['monday','wednesday','friday'],start_time:'06:30',duration_minutes:45,max_sessions:3,custom_sessions:[{title:'Finaliser mon dossier',day_key:'saturday',start_time:'09:00',duration_minutes:90,phase:'administratif'}],human_confirmation:true});
assert.equal(customPlan.sessions.length,3);assert.equal(customPlan.summary.custom_sessions,1);assert.equal(customPlan.summary.total_minutes,180);const custom=customPlan.sessions.find(item=>item.custom);assert.ok(custom);assert.equal(custom.task_id,null);assert.equal(custom.date,'2026-09-05');assert.equal(custom.end_time,'10:30');assert.match(weekly.__test.eventDraft(custom).description,/Créneau personnel/);
const customCompleted=weekly.completeWeeklySession({plan_id:customPlan.id,session_id:custom.id,complete_task:true,human_confirmation:true});assert.equal(customCompleted.task_completed,false);
const interfaceHtml=fs.readFileSync(path.join(process.cwd(),'voice-console','planning-hebdomadaire.html'),'utf8');assert.match(interfaceHtml,/Réserver un temps qui n’est pas dans les tâches proposées/);assert.match(interfaceHtml,/Nombre total de créneaux/);assert.match(interfaceHtml,/custom_sessions:customSessions/);
fs.rmSync(root,{recursive:true,force:true});console.log('doctoral-weekly-plan-contract: ok');
