import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const DEFAULT_INTAKE_ROOT = process.env.AIOS_WATCH_INTAKE_ROOT || 'Z:\\AIOS\\03_CORPUS\\00_A_CLASSER\\VEILLE_AUTOMATIQUE';
const DEFAULT_REGISTRY = process.env.AIOS_WATCH_ACQUISITION_REGISTRY || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\watch-acquisitions.json';
const MAX_PDF_BYTES = 50 * 1024 * 1024;
const ACCESS_STATUSES = new Set(['open_access','metadata_only','university_required']);

function cleanText(value, limit=3000) { return String(value ?? '').trim().slice(0, limit); }
function cleanList(value, limit=20) {
  return [...new Set((Array.isArray(value) ? value : []).map(item => cleanText(item, 240)).filter(Boolean))].slice(0, limit);
}
function normalizeDoi(value) {
  return cleanText(value, 400).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').toLowerCase();
}
function safeUrl(value) {
  try {
    const parsed = new URL(cleanText(value, 1800));
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch { return ''; }
}
function referenceKey(input) {
  const doi = normalizeDoi(input.doi);
  if (doi) return `doi:${doi}`;
  const url = safeUrl(input.url);
  if (url) return `url:${url.toLowerCase()}`;
  return `title:${cleanText(input.title, 800).toLowerCase().replace(/\s+/g,' ')}|${cleanText(input.year,8)}`;
}
function priority(value) { return ['high','medium','low'].includes(value) ? value : 'medium'; }
function candidatePdfUrl(input) {
  for (const value of [input.pdf_url,input.full_text_url,input.open_access_url]) {
    const url = safeUrl(value); if (url) return url;
  }
  const source = safeUrl(input.url);
  if (source && /\.pdf(?:$|[?#])/i.test(source)) return source;
  return '';
}
function safeStem(value) {
  const normalized = cleanText(value, 120).normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase();
  return normalized || 'article';
}
function isPrivateIp(address) {
  if (net.isIP(address) === 4) {
    const parts = address.split('.').map(Number);
    return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168);
  }
  if (net.isIP(address) === 6) {
    const value = address.toLowerCase();
    return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb');
  }
  return true;
}
async function validateRemoteUrl(value, resolveHost) {
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('seuls les PDF HTTPS sont autorisés');
  if (['localhost','localhost.localdomain'].includes(url.hostname.toLowerCase())) throw new Error('hôte local interdit');
  const records = await resolveHost(url.hostname, {all:true, verbatim:true});
  if (!records.length || records.some(record => isPrivateIp(record.address))) throw new Error('adresse privée ou non résolue interdite');
  return url;
}
async function fetchPdf(urlValue, {fetchImpl,resolveHost,timeoutMs,maxBytes}) {
  let current = urlValue;
  for (let redirect=0; redirect<5; redirect += 1) {
    const checked = await validateRemoteUrl(current, resolveHost);
    const response = await fetchImpl(checked, {redirect:'manual', signal:AbortSignal.timeout(timeoutMs), headers:{'user-agent':'AIOS-Thesis-Watch/1.0'}});
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('redirection sans destination');
      current = new URL(location, checked).toString();
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const announced = Number(response.headers.get('content-length') || 0);
    if (announced > maxBytes) throw new Error('PDF supérieur à 50 Mo');
    const chunks=[]; let total=0;
    if (response.body?.getReader) {
      const reader=response.body.getReader();
      while (true) {
        const {done,value}=await reader.read(); if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw new Error('PDF supérieur à 50 Mo'); }
        chunks.push(Buffer.from(value));
      }
    } else {
      const value=Buffer.from(await response.arrayBuffer()); total=value.length; chunks.push(value);
    }
    const bytes=Buffer.concat(chunks,total);
    if (bytes.length < 5 || bytes.subarray(0,5).toString('ascii') !== '%PDF-') throw new Error('la ressource reçue n’est pas un PDF');
    return {bytes,final_url:checked.toString(),content_type:response.headers.get('content-type') || 'application/pdf'};
  }
  throw new Error('trop de redirections');
}
function readRegistry(file) {
  try {
    const value=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    return {version:1,records:value.records && typeof value.records === 'object' ? value.records : {}};
  } catch { return {version:1,records:{}}; }
}
function writeJsonAtomic(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temporary=`${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');
  fs.renameSync(temporary,file);
}

export function normalizeWatchArticle(raw) {
  const access_status=ACCESS_STATUSES.has(raw?.access_status) ? raw.access_status : (raw?.paywalled || raw?.access_required ? 'university_required' : 'metadata_only');
  return {
    title:cleanText(raw?.title,800), authors:cleanList(raw?.authors,30), year:cleanText(raw?.year,8),
    published_at:cleanText(raw?.published_at,40), container_title:cleanText(raw?.container_title || raw?.journal || raw?.publisher,500),
    doi:normalizeDoi(raw?.doi), url:safeUrl(raw?.url), pdf_url:candidatePdfUrl(raw || {}),
    license:cleanText(raw?.license,200), source_type:cleanText(raw?.source_type,120) || 'academic_reference',
    evidence_status:['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED'].includes(raw?.evidence_status) ? raw.evidence_status : 'UNVERIFIED',
    access_status, priority:priority(raw?.priority), public_summary:cleanText(raw?.public_summary || raw?.summary,5000),
    thesis_interest:cleanText(raw?.thesis_interest,4000), linked_hypotheses:cleanList(raw?.linked_hypotheses,4).filter(value=>/^H[1-4]$/i.test(value)).map(value=>value.toUpperCase()),
    linked_concepts:cleanList(raw?.linked_concepts || raw?.tags,20), tags:cleanList(raw?.tags,20)
  };
}

export async function acquireWatchDocuments(items, options={}) {
  const intakeRoot=options.intakeRoot || DEFAULT_INTAKE_ROOT;
  const registryFile=options.registryFile || DEFAULT_REGISTRY;
  const fetchImpl=options.fetchImpl || globalThis.fetch;
  const resolveHost=options.resolveHost || dns.lookup;
  const timeoutMs=Number(options.timeoutMs || 30000);
  const maxBytes=Number(options.maxBytes || MAX_PDF_BYTES);
  const maxDownloads=Math.min(Math.max(Number(options.maxDownloads || 12),1),25);
  const normalized=(Array.isArray(items) ? items : []).map(normalizeWatchArticle).filter(item=>item.title);
  const rank={high:0,medium:1,low:2};
  normalized.sort((a,b)=>rank[a.priority]-rank[b.priority]);
  const registry=readRegistry(registryFile); const results=[]; let attempted=0;
  for (const article of normalized) {
    const key=referenceKey(article); const previous=registry.records[key];
    if (previous?.downloaded && previous.path && fs.existsSync(previous.path)) {
      results.push({...article,key,downloaded:true,reused:true,path:previous.path,sha256:previous.sha256,download_status:'available',download_note:'PDF déjà présent dans la bibliothèque.'});
      continue;
    }
    if (article.access_status !== 'open_access') {
      const note=article.access_status === 'university_required' ? 'Texte protégé : métadonnées conservées, accès universitaire requis.' : 'Métadonnées conservées ; accès libre au PDF non établi.';
      results.push({...article,key,downloaded:false,reused:false,path:null,download_status:article.access_status,download_note:note});
      continue;
    }
    if (!article.pdf_url) {
      results.push({...article,key,downloaded:false,reused:false,path:null,download_status:'pdf_url_missing',download_note:'Accès ouvert signalé, mais aucun lien PDF direct vérifiable n’a été fourni.'});
      continue;
    }
    if (attempted >= maxDownloads) {
      results.push({...article,key,downloaded:false,reused:false,path:null,download_status:'deferred',download_note:'Téléchargement différé à la prochaine exécution de la veille.'});
      continue;
    }
    attempted += 1;
    try {
      const downloaded=await fetchPdf(article.pdf_url,{fetchImpl,resolveHost,timeoutMs,maxBytes});
      const sha256=crypto.createHash('sha256').update(downloaded.bytes).digest('hex');
      const year=article.year || new Date().getUTCFullYear().toString();
      const directory=path.join(intakeRoot,year);
      fs.mkdirSync(directory,{recursive:true});
      const target=path.join(directory,`${safeStem(article.title)}-${crypto.createHash('sha256').update(key).digest('hex').slice(0,10)}.pdf`);
      if (!fs.existsSync(target)) fs.writeFileSync(target,downloaded.bytes,{flag:'wx'});
      const metadata={
        received_at:new Date().toISOString(), project:'these', status:'PARTIAL', qualification:'A_CLASSER',
        source_type:article.source_type, source_origin:'weekly_watch', document_role:'source', access_status:'open_access',
        original_url:article.url, pdf_url:downloaded.final_url, doi:article.doi, title:article.title, authors:article.authors,
        year:article.year, license:article.license, priority:article.priority, public_summary:article.public_summary,
        thesis_interest:article.thesis_interest, linked_hypotheses:article.linked_hypotheses, linked_concepts:article.linked_concepts,
        collections:['reading','fulltext'], sha256, size:downloaded.bytes.length, automatic_acquisition:true,
        legal_basis:'open_access_with_direct_pdf_url', report_processing:'QUEUED', report_status:'UNVERIFIED',
        source_identity_status:article.doi ? 'PARTIAL' : 'UNVERIFIED'
      };
      writeJsonAtomic(`${target}.meta.json`,metadata);
      registry.records[key]={downloaded:true,path:target,sha256,pdf_url:downloaded.final_url,updated_at:new Date().toISOString()};
      results.push({...article,key,downloaded:true,reused:false,path:target,sha256,download_status:'available',download_note:'PDF libre téléchargé et placé en file d’analyse.'});
    } catch (error) {
      registry.records[key]={downloaded:false,path:null,error:cleanText(error.message,800),updated_at:new Date().toISOString()};
      results.push({...article,key,downloaded:false,reused:false,path:null,download_status:'error',download_note:`Téléchargement non effectué : ${cleanText(error.message,600)}`});
    }
  }
  registry.updated_at=new Date().toISOString(); writeJsonAtomic(registryFile,registry);
  return {
    success:true,items:results,total:results.length,
    downloaded:results.filter(item=>item.downloaded && !item.reused).length,
    reused:results.filter(item=>item.reused).length,
    university_required:results.filter(item=>item.download_status==='university_required').length,
    metadata_only:results.filter(item=>['metadata_only','pdf_url_missing'].includes(item.download_status)).length,
    failed:results.filter(item=>item.download_status==='error').length,
    deferred:results.filter(item=>item.download_status==='deferred').length
  };
}

export const WATCH_ACQUISITION_PATHS={intakeRoot:DEFAULT_INTAKE_ROOT,registryFile:DEFAULT_REGISTRY};
