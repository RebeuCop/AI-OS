import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {__test} from '../src/zotero-sync.mjs';

const base=fs.mkdtempSync(path.join(os.tmpdir(),'aios-zotero-dedup-')),library=path.join(base,'VEILLE'),zotero=path.join(base,'ZOTERO');
fs.mkdirSync(library,{recursive:true});
const known=Buffer.from('%PDF-1.4 article deja dans la bibliotheque'),fresh=Buffer.from('%PDF-1.4 article nouveau');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
fs.writeFileSync(path.join(library,'article.pdf'),known);
fs.writeFileSync(path.join(library,'article.pdf.meta.json'),JSON.stringify({sha256:sha(known)}));
const response=body=>({ok:true,status:200,headers:{get:()=>null},json:async()=>body,text:async()=>JSON.stringify(body),buffer:async()=>body});
let downloads=0;
const fetcher=async url=>{
  if(url.includes('/items/P1/children'))return response([{data:{key:'A1',itemType:'attachment',contentType:'application/pdf',linkMode:'imported_file',filename:'article.pdf'}}]);
  if(url.includes('/items/P2/children'))return response([{data:{key:'A2',itemType:'attachment',contentType:'application/pdf',linkMode:'imported_file',filename:'nouveau.pdf'}}]);
  if(/\/items\/A[12]\/children/.test(url))return response([]);
  if(url.endsWith('/items/A1/file')){downloads++;return response(known)}
  if(url.endsWith('/items/A2/file')){downloads++;return response(fresh)}
  throw new Error('appel inattendu '+url);
};
const collection=[{data:{key:'P1',title:'Article connu',date:'2025'}},{data:{key:'P2',title:'Article nouveau',date:'2026'}}];
const first=await __test.syncAssets({fetcher,prefix:'http://local/api/users/1',collection,requestHeaders:{},root:zotero,dedupRoots:[base]});
assert.equal(first.deduplicated,1);
assert.equal(first.downloaded,1);
assert.equal(fs.existsSync(path.join(zotero,'article.pdf')),false,'le doublon ne doit pas être recopié dans ZOTERO');
assert.equal(fs.existsSync(path.join(zotero,'nouveau.pdf')),true);
assert.equal(first.documents.find(d=>d.attachment_key==='A1').path,path.join(library,'article.pdf'));
const second=await __test.syncAssets({fetcher,prefix:'http://local/api/users/1',collection,requestHeaders:{},root:zotero,dedupRoots:[base]});
assert.equal(downloads,2,'la pièce jointe déjà associée ne doit pas être retéléchargée');
assert.equal(second.reused,2);
fs.rmSync(base,{recursive:true,force:true});
console.log('zotero-dedup-contract: OK');
