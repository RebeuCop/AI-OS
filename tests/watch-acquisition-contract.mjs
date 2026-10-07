import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'aios-watch-acquisition-'));
const intake=path.join(temp,'intake');
const registry=path.join(temp,'watch.json');
let fetchCount=0;
const fetchImpl=async()=>{fetchCount+=1;return new Response(Buffer.from('%PDF-1.7\nAIOS contract\n%%EOF'),{status:200,headers:{'content-type':'application/pdf'}})};
const resolveHost=async()=>[{address:'93.184.216.34',family:4}];

try {
  const {acquireWatchDocuments}=await import('../src/watch-acquisition.mjs?test='+Date.now());
  const items=[
    {
      title:'Article libre pertinent',authors:['A. Auteur'],year:2026,doi:'10.1234/open',
      url:'https://example.org/article',pdf_url:'https://example.org/article.pdf',
      access_status:'open_access',priority:'high',license:'CC BY 4.0',
      thesis_interest:'Éclaire H3.',linked_hypotheses:['H3'],linked_concepts:['différenciation sociale']
    },
    {
      title:'Article protégé',url:'https://example.org/protected',access_status:'university_required',priority:'medium'
    }
  ];
  const first=await acquireWatchDocuments(items,{intakeRoot:intake,registryFile:registry,fetchImpl,resolveHost});
  assert.equal(first.downloaded,1);
  assert.equal(first.university_required,1);
  assert.equal(fetchCount,1);
  const open=first.items.find(item=>item.downloaded);
  assert.ok(fs.existsSync(open.path));
  const metadata=JSON.parse(fs.readFileSync(open.path+'.meta.json','utf8'));
  assert.equal(metadata.report_processing,'QUEUED');
  assert.equal(metadata.legal_basis,'open_access_with_direct_pdf_url');
  assert.deepEqual(metadata.linked_hypotheses,['H3']);
  const second=await acquireWatchDocuments(items.slice(0,1),{intakeRoot:intake,registryFile:registry,fetchImpl,resolveHost});
  assert.equal(second.reused,1);
  assert.equal(fetchCount,1,'un PDF déjà acquis ne doit pas être téléchargé à nouveau');
  console.log('watch-acquisition-contract: ok');
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
