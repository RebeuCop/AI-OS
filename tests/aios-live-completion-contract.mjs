import assert from 'node:assert/strict';
import {completeOllamaConversation, mergeContinuation, responseNeedsContinuation} from '../src/live-completion.mjs';
assert.equal(responseNeedsContinuation({done_reason:'length',eval_count:520},'Phrase interrompue',520),true);
assert.equal(responseNeedsContinuation({done_reason:'stop',eval_count:120},'Phrase terminée.',520),false);
assert.equal(responseNeedsContinuation({done_reason:'stop',eval_count:500},'Une réponse suffisamment longue qui se poursuit mais se termine malheureusement au milieu de son raisonnement et ne donne donc pas la conclusion attendue,',1200),true);
assert.equal(mergeContinuation('Une réponse avec une articulation sans','une articulation sans répétition.'),'Une réponse avec une articulation sans répétition.');
const replies=[{done_reason:'length',eval_count:520,message:{content:'Voici le début de la réponse qui est'}},{done_reason:'stop',eval_count:130,message:{content:'la réponse qui est maintenant terminée.'}}],payloads=[];
const result=await completeOllamaConversation({endpoint:'http://test/api/chat',payload:{model:'test',stream:false,options:{num_predict:520},messages:[{role:'user',content:'Question'}]},fetchImpl:async(_url,options)=>{payloads.push(JSON.parse(options.body));return{ok:true,status:200,json:async()=>replies.shift()}}});
assert.equal(result.answer,'Voici le début de la réponse qui est maintenant terminée.');
assert.equal(result.continuations,1);assert.equal(result.complete,true);assert.match(payloads[1].messages.at(-1).content,/Continue exactement/);
console.log('AIOS Live completion contract: OK');

