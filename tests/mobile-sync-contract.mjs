import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createMobileSyncManager} from '../src/mobile-sync.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'aios-mobile-sync-'));
const libraryProvider=()=>({files:[
  {id:'doc-1',name:'Projet de recherche.pdf',size:2048,status:'PARTIAL',section:'theory',section_label:'Cadre théorique',modified_at:'2026-09-01T10:00:00Z'},
  {id:'ref-1',name:'Référence protégée',virtual_reference:true,size:0,status:'UNVERIFIED',modified_at:'2026-09-02T10:00:00Z'}
]});
const podcastProvider=()=>({episodes:[
  {id:'pod-1',title:'Comprendre mon projet',status:'completed',evidence_status:'PARTIAL',actual_duration_seconds:612,updated_at:'2026-09-03T10:00:00Z'},
  {id:'pod-2',title:'En cours',status:'audio',updated_at:'2026-09-04T10:00:00Z'}
]});
const manager=createMobileSyncManager({root,libraryProvider,podcastProvider});
const catalog=manager.catalog();
assert.equal(catalog.items.length,2);
assert.equal(catalog.items.some(item=>item.id==='ref-1'),false);
assert.equal(catalog.items.some(item=>item.id==='pod-2'),false);
assert.throws(()=>manager.update({action:'add',kind:'document',id:'doc-1'}),/confirmation humaine/);
let result=manager.update({action:'add',kind:'document',id:'doc-1',human_confirmation:true});
assert.equal(result.counts.documents,1);
result=manager.update({action:'add',kind:'podcast',id:'pod-1',human_confirmation:true});
assert.equal(result.counts.total,2);
assert.equal(result.items.find(item=>item.id==='pod-1').resources.length,2);
assert.equal(JSON.stringify(result).includes('Z:\\'),false);
result=manager.update({action:'remove',kind:'document',id:'doc-1',human_confirmation:true});
assert.equal(result.counts.documents,0);
fs.rmSync(root,{recursive:true,force:true});
console.log('mobile-sync-contract: OK');
