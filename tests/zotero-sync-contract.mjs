import assert from 'node:assert/strict';
import {__test,syncZotero} from '../src/zotero-sync.mjs';
assert.equal(__test.keyOf({doi:'https://doi.org/10.1/Test'}),'doi:10.1/test');
const made=__test.toZotero({title:'Article',authors:['A. Auteur'],doi:'10.1/test',priority:'high'},'COLL');assert.deepEqual(made.collections,['COLL']);
const response=(body,h={})=>({ok:true,status:200,headers:{get:n=>h[n.toLowerCase()]||null},json:async()=>body,text:async()=>JSON.stringify(body)});
const fetcher=async(url,o={})=>{if(url.endsWith('/api/'))return response({}, {'zotero-server-id':'server'});if(url.includes('/collections/COLL/items'))return response([]);if(url.includes('/items/top'))return response([]);if(o.method==='POST')return response({success:{0:'ITEM'}});throw new Error('appel inattendu '+url);};
const result=await syncZotero({fetcher,apiKey:'secret',baseUrl:'http://local/api',userId:'1',collectionKey:'COLL',skipAssets:true,references:[{title:'Article',authors:['A. Auteur'],doi:'10.1/test'}]});assert.equal(result.exported.created,1);assert.ok(!JSON.stringify(result).includes('secret'));
console.log('zotero sync contract: ok');
