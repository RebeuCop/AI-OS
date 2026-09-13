import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createTtsRegistry} from '../src/tts-providers.mjs';
import {fetchElevenLabsVoices} from '../scripts/fetch-elevenlabs-voices.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const configure=fs.readFileSync(path.join(root,'scripts','configure-elevenlabs.ps1'),'utf8');
const starter=fs.readFileSync(path.join(root,'scripts','start-voice-console.ps1'),'utf8');
assert.match(configure,/LOCALAPPDATA.*AIOS\\podcast-tts/s,'le coffre doit rester hors de Z:');
assert.match(configure,/Export-Clixml/,'la clé doit être protégée par le chiffrement Windows');
assert.match(configure,/fetch-elevenlabs-voices\.mjs/,'la validation doit utiliser le même moteur Node que Podcast Lab');
assert.match(configure,/\.Trim\(\)/,'les espaces de collage de la clé doivent être retirés');
assert.match(configure,/WriteAllText\(\$configPath/,'la configuration non secrète doit être écrite sans BOM');
assert.match(starter,/Import-Clixml/,'le démarrage doit recharger le coffre chiffré');
assert.match(starter,/ZeroFreeBSTR/,'la copie en mémoire de la clé doit être effacée');
assert.match(starter,/Remove-Item Env:ELEVENLABS_API_KEY/,'la variable secrète doit être supprimée à l’arrêt');
assert.match(starter,/ElevenLabs désactivé : configuration locale illisible/,'une configuration endommagée doit laisser AIOS démarrer en mode local');

let captured;
const registry=createTtsRegistry({
  env:{
    ELEVENLABS_API_KEY:'secret-test-only',
    AIOS_ELEVENLABS_VOICES_JSON:JSON.stringify({'voice-fr-1':'Voix française 1'}),
    AIOS_ELEVENLABS_MODEL:'eleven_multilingual_v2'
  },
  fetchAudioImpl:async(url,options)=>{captured={url,options};return Buffer.from('ID3-test');}
});
const publicConfig=registry.publicConfig();
const eleven=publicConfig.find(item=>item.id==='elevenlabs');
assert.equal(eleven.configured,true,'ElevenLabs doit devenir sélectionnable avec clé et voix');
assert.equal(JSON.stringify(publicConfig).includes('secret-test-only'),false,'la clé ne doit jamais être exposée par la configuration publique');
const audio=await registry.synthesize({provider:'elevenlabs',voice:'voice-fr-1',text:'Bonjour, ceci est un essai.'});
assert.ok(audio.length>0);
assert.match(captured.url,/text-to-speech\/voice-fr-1$/);
assert.equal(captured.options.headers['xi-api-key'],'secret-test-only');
assert.equal(JSON.parse(captured.options.body).model_id,'eleven_multilingual_v2');

let voiceRequest;
const voiceResult=await fetchElevenLabsVoices({
  apiKey:'voice-key-test',
  fetchImpl:async(url,options)=>{
    voiceRequest={url,options};
    return new Response(JSON.stringify({voices:[{voice_id:'voice-1',name:'Claire'}]}),{status:200,headers:{'content-type':'application/json'}});
  }
});
assert.match(voiceRequest.url,/\/v2\/voices\?page_size=100$/);
assert.equal(voiceRequest.options.headers['xi-api-key'],'voice-key-test');
assert.equal(voiceResult.voices[0].voice_id,'voice-1');
assert.equal(JSON.stringify(voiceResult).includes('voice-key-test'),false);
console.log('ElevenLabs config contract: OK (DPAPI, validation Node, API, repli local et absence de fuite client).');
