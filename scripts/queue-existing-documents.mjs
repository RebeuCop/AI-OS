import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const QUEUE = 'Z:\\AIOS\\03_CORPUS\\02_FILE_ANALYSE';
const ROOTS = [
  {id:'intake', path:'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER', status:'UNVERIFIED'},
  {id:'verified', path:'Z:\\AIOS\\03_CORPUS\\01_SOURCES_VERIFIEES', status:'VERIFIED'},
  {id:'theory', path:'Z:\\AIOS\\01_RECHERCHE\\THESE\\01_CADRE_THEORIQUE', status:'PARTIAL'},
  {id:'methods', path:'Z:\\AIOS\\01_RECHERCHE\\THESE\\02_METHODOLOGIE', status:'PARTIAL'},
  {id:'thesis_corpus', path:'Z:\\AIOS\\01_RECHERCHE\\THESE\\04_CORPUS', status:'PARTIAL'},
];
const EXTENSIONS = new Set(['.pdf','.docx','.txt','.md','.csv','.xlsx','.epub','.html','.htm']);
const SENSITIVE = new Set(['donnees_brutes','donnees_anonymisees','consentements']);
const WORK = /(?:^|[\\/_ .-])(fiches?|appropriation|traductions?|résumés?|resumes?|synthèses?|syntheses?|concepts?|protocole|questionnaire|suivi[_ -]?th[eè]se|projet[_ -]?(?:de[_ -]?)?th[eè]se)(?=$|[\\/_ .-])/i;

function walk(root, output=[]) {
  if (!fs.existsSync(root)) return output;
  for (const entry of fs.readdirSync(root,{withFileTypes:true})) {
    const full=path.join(root,entry.name);
    if (entry.isDirectory()) {
      if (!SENSITIVE.has(entry.name.toLowerCase())) walk(full,output);
    } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name).toLowerCase()) && !entry.name.endsWith('.meta.json')) {
      output.push(full);
    }
  }
  return output;
}

function keyFor(source) {
  return crypto.createHash('sha256').update(path.resolve(source).toLowerCase()).digest('hex').slice(0,24);
}

fs.mkdirSync(QUEUE,{recursive:true});
let created=0, preserved=0, skippedAdjacent=0;
const formats=new Map();
for (const root of ROOTS) {
  for (const source of walk(root.path)) {
    if (fs.existsSync(source+'.meta.json')) { skippedAdjacent += 1; continue; }
    const target=path.join(QUEUE,`existing-${keyFor(source)}.meta.json`);
    if (fs.existsSync(target)) { preserved += 1; continue; }
    const relative=path.relative(root.path,source);
    const working=WORK.test(relative);
    const metadata={
      schema_version:'1.0',
      received_at:new Date().toISOString(),
      source_path:path.resolve(source),
      original_name:path.basename(source),
      source_type:'existing_library',
      storage_section:root.id,
      project:'these',
      confirmation:'public-or-nonsensitive',
      document_role:working?'working_document':'source',
      status:working?'UNVERIFIED':root.status,
      source_identity_status:'',
      report_status:'UNVERIFIED',
      report_processing:'QUEUED',
      usefulness_percent:null,
    };
    fs.writeFileSync(target,JSON.stringify(metadata,null,2),'utf8');
    created += 1;
    const ext=path.extname(source).toLowerCase();
    formats.set(ext,(formats.get(ext)||0)+1);
  }
}
console.log(JSON.stringify({queue:QUEUE,created,preserved,skippedAdjacent,formats:Object.fromEntries(formats)},null,2));