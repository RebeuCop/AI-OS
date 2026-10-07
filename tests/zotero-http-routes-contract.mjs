import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createZoteroHttpHandler} from '../src/zotero-http-routes.mjs';

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-zotero-routes-'));
const statusPath = path.join(temporary, 'status.json');
const annotationsPath = path.join(temporary, 'annotations.json');
const syncRequestPath = path.join(temporary, 'sync-request.json');
fs.writeFileSync(statusPath, JSON.stringify({success:true, source:'test'}), 'utf8');
fs.writeFileSync(annotationsPath, JSON.stringify({
  generated_at:'2026-10-07T00:00:00.000Z',
  documents:[{title:'Document test', path:'Z:\\AIOS\\03_CORPUS\\document.pdf'}],
  annotations:[{text:'Passage vérifié', page:12}]
}), 'utf8');

const responses = [];
const handler = createZoteroHttpHandler({
  reply(_res, status, data) { responses.push({status, data}); },
  async readJson(req) { return req.body || {}; },
  statusPath,
  annotationsPath,
  syncRequestPath,
  libraryId() { return 'doc-test'; },
  createReadingNote(input) { return {success:true, note:input.note}; },
  listReadingNotes() { return {notes:[{id:'note-1'}]}; }
});

const call = (method, pathname, body) => handler({req:{method, body}, res:{}, url:new URL('http://localhost' + pathname)});
assert.equal(await call('GET', '/voice-api/zotero/status'), true);
assert.equal(responses.at(-1).status, 200);
assert.equal(responses.at(-1).data.annotation_count, 1);
assert.equal(await call('GET', '/api/zotero/annotations'), true);
assert.equal(responses.at(-1).data.documents[0].library_id, 'doc-test');
assert.equal('path' in responses.at(-1).data.documents[0], false);
assert.equal(await call('GET', '/voice-api/zotero/reading-notes'), true);
assert.equal(responses.at(-1).data.notes.length, 1);
assert.equal(await call('POST', '/voice-api/zotero/reading-note', {note:'À retenir'}), true);
assert.equal(responses.at(-1).status, 201);
assert.equal(await call('POST', '/voice-api/zotero/sync'), true);
assert.equal(responses.at(-1).status, 202);
assert.equal(fs.existsSync(syncRequestPath), true);
assert.equal(await call('GET', '/voice-api/library'), false);
fs.rmSync(temporary, {recursive:true, force:true});
console.log('zotero-http-routes-contract: OK');
