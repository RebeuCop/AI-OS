import crypto from 'node:crypto';
import {spawn} from 'node:child_process';

export const CONFIRMATION_TTL_MS=120000;
const COMMANDS={
  shutdown:['/s','/t','120','/d','p:0:0','/c','Arrêt distant confirmé dans IAElyesBot'],
  cancel:['/a']
};

function digest(code,salt,userId,expiresAt){
  return crypto.createHash('sha256').update(String(salt)).update(':').update(String(userId)).update(':').update(String(expiresAt)).update(':').update(String(code)).digest('hex');
}

export function parsePowerCommand(value){
  const text=String(value||'').trim();
  if(/^\/eteindre$/i.test(text))return {action:'request_shutdown'};
  const confirmation=text.match(/^\/confirmer_arret\s+(\d{6})$/i);
  if(confirmation)return {action:'confirm_shutdown',code:confirmation[1]};
  if(/^\/annuler_arret$/i.test(text))return {action:'cancel_shutdown'};
  return null;
}

export function createShutdownChallenge({userId,now=Date.now(),randomInt=crypto.randomInt,randomBytes=crypto.randomBytes}={}){
  const code=String(randomInt(0,1000000)).padStart(6,'0'),expiresAt=Number(now)+CONFIRMATION_TTL_MS,salt=randomBytes(16).toString('hex');
  return {code,record:{user_id:String(userId),code_hash:digest(code,salt,userId,expiresAt),salt,requested_at:new Date(now).toISOString(),expires_at:new Date(expiresAt).toISOString()}};
}

export function verifyShutdownChallenge(record,{userId,code,now=Date.now()}={}){
  if(!record||String(record.user_id)!==String(userId)||!/^\d{6}$/.test(String(code||'')))return {ok:false,reason:'INVALID'};
  const expiresAt=Date.parse(record.expires_at);
  if(!Number.isFinite(expiresAt)||Number(now)>expiresAt)return {ok:false,reason:'EXPIRED'};
  const actual=Buffer.from(digest(code,record.salt,userId,expiresAt)),expected=Buffer.from(String(record.code_hash||''));
  return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected)?{ok:true,reason:'CONFIRMED'}:{ok:false,reason:'INVALID'};
}

export function runPowerAction(action,{spawnImpl=spawn,platform=process.platform}={}){
  if(platform!=='win32')return Promise.reject(new Error('commande d alimentation réservée à Windows'));
  const args=COMMANDS[action];
  if(!args)return Promise.reject(new Error('action d alimentation refusée'));
  return new Promise((resolve,reject)=>{
    const child=spawnImpl('shutdown.exe',[...args],{windowsHide:true,stdio:'ignore'});
    child.once('error',reject);
    child.once('exit',code=>code===0?resolve({ok:true,action,args:[...args]}):reject(new Error('shutdown.exe code '+code)));
  });
}

export const __test={digest,COMMANDS};
