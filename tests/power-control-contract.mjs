import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {CONFIRMATION_TTL_MS,createShutdownChallenge,parsePowerCommand,runPowerAction,verifyShutdownChallenge} from '../src/power-control.mjs';

assert.deepEqual(parsePowerCommand('/eteindre'),{action:'request_shutdown'});
assert.deepEqual(parsePowerCommand('/confirmer_arret 123456'),{action:'confirm_shutdown',code:'123456'});
assert.deepEqual(parsePowerCommand('/annuler_arret'),{action:'cancel_shutdown'});
assert.equal(parsePowerCommand('éteins le PC'),null);
assert.equal(parsePowerCommand('/confirmer_arret 12'),null);

const now=Date.parse('2026-08-30T18:00:00Z'),challenge=createShutdownChallenge({userId:'42',now,randomInt:()=>42,randomBytes:()=>Buffer.alloc(16,7)});
assert.equal(challenge.code,'000042');
assert.equal('code' in challenge.record,false);
assert.equal(challenge.record.code_hash.length,64);
assert.equal(Date.parse(challenge.record.expires_at)-now,CONFIRMATION_TTL_MS);
assert.deepEqual(verifyShutdownChallenge(challenge.record,{userId:'42',code:'000042',now:now+1000}),{ok:true,reason:'CONFIRMED'});
assert.deepEqual(verifyShutdownChallenge(challenge.record,{userId:'42',code:'000043',now:now+1000}),{ok:false,reason:'INVALID'});
assert.deepEqual(verifyShutdownChallenge(challenge.record,{userId:'42',code:'000042',now:now+CONFIRMATION_TTL_MS+1}),{ok:false,reason:'EXPIRED'});
assert.deepEqual(verifyShutdownChallenge(challenge.record,{userId:'99',code:'000042',now:now+1000}),{ok:false,reason:'INVALID'});

const calls=[];
function fakeSpawn(executable,args,options){calls.push({executable,args,options});const child=new EventEmitter();queueMicrotask(()=>child.emit('exit',0));return child}
await runPowerAction('shutdown',{spawnImpl:fakeSpawn,platform:'win32'});
await runPowerAction('cancel',{spawnImpl:fakeSpawn,platform:'win32'});
assert.equal(calls[0].executable,'shutdown.exe');
assert.deepEqual(calls[0].args.slice(0,3),['/s','/t','120']);
assert.ok(calls[0].args.includes('/d'));
assert.deepEqual(calls[1].args,['/a']);
assert.equal(calls.every(call=>call.options.windowsHide===true),true);
await assert.rejects(()=>runPowerAction('restart',{spawnImpl:fakeSpawn,platform:'win32'}),/refusée/);

const gateway=fs.readFileSync(path.join(process.cwd(),'src','gateway.mjs'),'utf8');
const prelogin=fs.readFileSync(path.join(process.cwd(),'scripts','start-aios-prelogin.ps1'),'utf8');
assert.match(gateway,/instanceName==='central'&&projectFor\(message\.from\.id\)==='personnel'/);
assert.match(gateway,/delete state\.power_actions\[key\];writeState\(state\)/);
assert.match(gateway,/parsePowerCommand\(message\.text\)/);
assert.doesNotMatch(gateway,/exec\([^)]*message\.text|spawn\([^)]*message\.text|Invoke-Expression/i);
assert.match(prelogin,/8787, 8791, 8792/);
console.log('power-control-contract: ok');
