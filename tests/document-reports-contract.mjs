import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {getDocumentReport, reportIdForJson, resolveAnnotatedReportPdf} from '../src/document-reports.mjs';

const root=path.resolve(import.meta.dirname,'..');
const watcherSource=fs.readFileSync(path.join(root,'src','document-reports.mjs'),'utf8');
const workerPath=fs.existsSync(path.join(root,'scripts','document-report-worker.py'))?path.join(root,'scripts','document-report-worker.py'):path.join(root,'document-report-worker.py');
const workerSource=fs.readFileSync(workerPath,'utf8');
const reportPage=fs.readFileSync(new URL('../voice-console/rapport.html',import.meta.url),'utf8');
const readerPage=fs.readFileSync(new URL('../voice-console/lecteur-document.html',import.meta.url),'utf8');
assert.match(watcherSource,/report_schema_version !== '4\.0'/);
assert.match(workerSource,/infer_thesis_links/);
assert.match(workerSource,/VERIFIED_ROBOT/);
assert.match(watcherSource,/STABILITY_FIRST/);
assert.match(reportPage,/VERIFIED_HUMAN/);
assert.match(workerSource,/"hypothesis_links": hypothesis_links/);
assert.match(reportPage,/lecteur-document\?report=/);
assert.match(readerPage,/PDF surligné imprimable/);
assert.match(reportPage,/traduction intégrale de lecture/);
assert.match(watcherSource,/queuePendingReportEnhancements/);
assert.match(workerSource,/create_highlighted_pdf/);

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'aios-report-'));
try {
  const file=path.join(temp,'sample.json');
  fs.writeFileSync(file,JSON.stringify({report_id:'sample',status:'PARTIAL'}),'utf8');
  const id=reportIdForJson(file,temp);
  assert.equal(getDocumentReport(id,temp).status,'PARTIAL');
  assert.throws(() => getDocumentReport(Buffer.from('..\\escape.json').toString('base64url'),temp));
  assert.throws(() => resolveAnnotatedReportPdf(id,temp),/absente/);
  console.log('document-reports-contract: OK');
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
