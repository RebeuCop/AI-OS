import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-supervisor-')),now=Date.now(),iso=value=>new Date(value).toISOString();
fs.writeFileSync(path.join(root,'state.json'),JSON.stringify({version:1,status:'ACTIVE',overall:'OPERATIONAL',started_at:iso(now-3600000),last_check_at:iso(now-15000),interval_seconds:45,services:[{id:'portal',label:'Portail AIOS',status:'ONLINE',required:true,expected:true,auto_repair:true,consecutive_failures:0,repair_attempts_30m:1,checked_at:iso(now-15000)}],policy:{failure_threshold:2,cooldown_seconds:180,max_attempts:3,whitelisted_actions_only:true,remote_actions:'WHITELISTED_RECOVERY_ONLY',research_data_access:false}}),'utf8');
fs.writeFileSync(path.join(root,'history.json'),JSON.stringify([{id:'a'.repeat(32),at:iso(now-300000),event:'INCIDENT_DETECTED',service_id:'portal',service_label:'Portail AIOS',message:'Premier contrôle en échec.',attempt:0},{id:'b'.repeat(32),at:iso(now-250000),event:'REPAIR_ATTEMPT',service_id:'portal',service_label:'Portail AIOS',message:'Relance locale ciblée demandée.',attempt:1},{id:'c'.repeat(32),at:iso(now-200000),event:'RECOVERED',service_id:'portal',service_label:'Portail AIOS',message:'Le service répond à nouveau.',attempt:0}]),'utf8');
fs.writeFileSync(path.join(root,'alerts.json'),JSON.stringify([{id:'d'.repeat(32),service_id:'tailscale',event:'MANUAL_ATTENTION_REQUIRED',status:'PENDING',created_at:iso(now-100000)}]),'utf8');

const {__test}=await import('../src/system-control-center.mjs?supervisor-test='+Date.now()),state=__test.supervisorState(root,now);
assert.equal(state.available,true);assert.equal(state.status,'ACTIVE');assert.equal(state.summary.incidents_24h,1);assert.equal(state.summary.repairs_24h,1);assert.equal(state.summary.recoveries_24h,1);assert.equal(state.summary.pending_alerts,1);assert.equal(state.policy.failure_threshold,2);assert.equal(state.policy.cooldown_seconds,180);assert.equal(state.policy.max_attempts,3);assert.equal(state.policy.whitelisted_actions_only,true);assert.equal(state.policy.remote_actions,'WHITELISTED_RECOVERY_ONLY');assert.equal(state.policy.research_data_access,false);assert.equal(state.services[0].auto_repair,true);
const stale=__test.supervisorState(root,now+600000);assert.equal(stale.status,'STALE');

const projectRoot=process.cwd(),watcher=fs.readFileSync(path.join(projectRoot,'scripts','watch-aios.ps1'),'utf8'),gateway=fs.readFileSync(path.join(projectRoot,'src','gateway.mjs'),'utf8'),page=fs.readFileSync(path.join(projectRoot,'voice-console','controle.html'),'utf8'),pkg=fs.readFileSync(path.join(projectRoot,'package.json'),'utf8');
assert.match(watcher,/failureThreshold = 2/);assert.match(watcher,/maxAttempts = 3/);assert.match(watcher,/cooldownSeconds = 180/);assert.match(watcher,/Global\\AIOS-Supervisor/);assert.match(watcher,/switch \(\$ServiceId\)/);assert.match(watcher,/whitelisted_actions_only=\$true/);assert.match(watcher,/remote_actions='WHITELISTED_RECOVERY_ONLY'/);assert.match(watcher,/research_data_access=\$false/);assert.match(watcher,/Invoke-WhitelistedRecoveryRequest/);assert.doesNotMatch(watcher,/Invoke-Expression|\biex\b|DownloadString/i);
assert.match(gateway,/\/supervisor-alert/);assert.match(gateway,/payload\.source !== 'aios-supervisor'/);assert.match(gateway,/REPAIR_EXHAUSTED/);assert.match(gateway,/server\.listen\(port, '127\.0\.0\.1'/);
assert.match(page,/Superviseur et historique/);assert.match(page,/function renderSupervisor/);assert.match(page,/Trois actions encadrées/);assert.match(page,/redémarrage du gateway/);assert.match(page,/redémarrage complet/);assert.match(page,/Mode Jeu/);assert.match(page,/gateway n’écoute que sur 127\.0\.0\.1/);assert.match(pkg,/system-supervisor-contract\.mjs/);
assert.doesNotMatch(JSON.stringify(state),/"(?:token|password|secret)"\s*:/i);
fs.rmSync(root,{recursive:true,force:true});
console.log('system-supervisor-contract: ok');
