import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {listLibrary, resolveLibraryFile, storeLibraryUpload} from '../src/portal-data.mjs';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-portal-'));
try {
  const roots = {intake: {label:'À classer',path:temp,status:'UNVERIFIED'}};
  const saved = storeLibraryUpload({bytes:Buffer.from('document test'),filename:'note.pdf',project:'these',confirmation:'public-or-nonsensitive',intakeRoot:temp});
  assert.equal(saved.status, 'UNVERIFIED');
  assert.equal(saved.project, 'these');
  assert.equal(saved.report_processing, 'QUEUED');
  assert.equal(saved.document_role, 'source');
  const listing = listLibrary({roots});
  const physicalFiles = listing.files.filter(item => !item.virtual_reference);
  assert.equal(physicalFiles.length, 1);
  assert.equal(resolveLibraryFile(physicalFiles[0].id, roots).name, 'note.pdf');
  const working = storeLibraryUpload({bytes:Buffer.from('fiche'),filename:'fiche-appropriation.pdf',project:'these',confirmation:'public-or-nonsensitive',intakeRoot:temp});
  assert.equal(working.document_role, 'working_document');
  assert.throws(() => storeLibraryUpload({bytes:Buffer.from('x'),filename:'consentement-participant.pdf',project:'these',confirmation:'public-or-nonsensitive',intakeRoot:temp}));
  assert.throws(() => storeLibraryUpload({bytes:Buffer.from('x'),filename:'programme.exe',project:'these',confirmation:'public-or-nonsensitive',intakeRoot:temp}));
  console.log('portal-data-contract: OK');
} finally { fs.rmSync(temp,{recursive:true,force:true}); }



