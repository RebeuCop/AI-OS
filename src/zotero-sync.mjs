import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
const DEFAULTS={baseUrl:'http://127.0.0.1:23119/api',userId:'20637238',collectionKey:'UEYWS73Y',registryPath:'Z:\\AIOS\\03_CORPUS\\05_REFERENCES_A_ACQUERIR.json'};
const OUTBOUND_SOURCE_TYPES=new Set(['article_scientifique','article','book','ouvrage','report','rapport_institutionnel','chapter','chapitre','thesis','these','official_text','texte_officiel']);
const PRIVATE_PATH_PATTERN=/(?:^|[\\/])(02_TERRAIN|DONNEES?_BRUTES?|CONSENTEMENTS?|ENTRETIENS?|QUESTIONNAIRES?)(?:[\\/]|$)/i;
const THEME_COLLECTIONS={theory:'01 · Cadre théorique et concepts',methods:'02 · Méthodologie',history_ai:'03 · Histoire critique de l’IA',history_teaching:'04 · Histoire et transformations du métier enseignant',thesis_corpus:'05 · Corpus doctoral',reading:'06 · À lire',university_access:'07 · Accès universitaire requis'};
const clean=(v,n=1800)=>String(v??'').trim().slice(0,n);
const doi=v=>clean(v,400).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^doi:\s*/i,'').toLowerCase();
const title=v=>clean(v,800).toLocaleLowerCase('fr').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const keyOf=v=>{const identifier=doi(v.DOI||v.doi);if(identifier)return `doi:${identifier}`;const rawDate=clean(v.date||v.year,40),year=(rawDate.match(/(?:19|20)\d{2}/)||[''])[0];return `title:${title(v.title)}|${year}`;};
export const zoteroIdentity=keyOf;
const headers=(key,id,extra={})=>({'Zotero-API-Version':'3','User-Agent':'AIOS-Zotero-Sync/1.0 (private doctoral library connector)',...(key?{'Zotero-API-Key':key}:{}),...(id?{'Zotero-Server-ID':id}:{}),...extra});
async function json(fetcher,url,options={}){const r=await fetcher(url,options);if(!r.ok){const target=new URL(url);throw new Error(`Zotero ${options.method||'GET'} ${target.pathname} HTTP ${r.status}: ${await r.text()}`);}return r.status===204?null:r.json();}
async function listAll(fetcher,url,requestHeaders){const output=[];for(let start=0;start<10000;start+=100){const separator=url.includes('?')?'&':'?';const page=await json(fetcher,`${url}${separator}limit=100&start=${start}`,{headers:requestHeaders});output.push(...page);if(page.length<100)break;}return output;}
function nativeRequest(url,options={},redirects=0){return new Promise((resolve,reject)=>{const target=new URL(url),transport=target.protocol==='https:'?https:http;const request=transport.request(target,{method:options.method||'GET',headers:options.headers||{}},response=>{if(response.statusCode>=300&&response.statusCode<400&&response.headers.location&&redirects<5){response.resume();const next=new URL(response.headers.location,target);const nextHeaders={...(options.headers||{})};if(next.host!==target.host){delete nextHeaders['Zotero-API-Key'];delete nextHeaders['Zotero-API-Version'];}return resolve(nativeRequest(next.toString(),{...options,headers:nextHeaders},redirects+1));}const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{const bytes=Buffer.concat(chunks),body=bytes.toString('utf8');resolve({ok:response.statusCode>=200&&response.statusCode<300,status:response.statusCode,headers:{get:name=>response.headers[String(name).toLowerCase()]||null},text:async()=>body,json:async()=>body?JSON.parse(body):null,buffer:async()=>bytes});});});request.on('error',reject);if(options.body)request.write(options.body);request.end();});}
const safeFilename=value=>clean(value,180).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').trim()||'document.pdf';
const fileDigest=file=>crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
const tagValue=(kind,value)=>`AIOS-ID:${kind}:${crypto.createHash('sha256').update(String(value)).digest('hex').slice(0,20)}`;
const tagSet=item=>new Set(((item.data||item).tags||[]).map(value=>value.tag));
const hasTag=(items,tag)=>items.some(item=>tagSet(item).has(tag));
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
function eligibleSource(reference,file){
 if(!reference||!file||!fs.existsSync(file)||!fs.statSync(file).isFile())return false;
 if(PRIVATE_PATH_PATTERN.test(path.resolve(file)))return false;
 const sourceType=clean(reference.source_type,80).toLowerCase();
 return OUTBOUND_SOURCE_TYPES.has(sourceType)||/\.(pdf|docx?|odt|epub)$/i.test(file);
}
async function createChildItem({fetcher,prefix,requestHeaders,parentKey,data}){
 const payload={...data,parentItem:parentKey,collections:[],relations:data.relations||{}};
 const result=await json(fetcher,`${prefix}/items`,{method:'POST',headers:{...requestHeaders,'content-type':'application/json','Zotero-Write-Token':crypto.randomBytes(16).toString('hex')},body:JSON.stringify([payload])});
 const created=result?.success?.['0']||Object.values(result?.success||{})[0];
 const key=typeof created==='string'?created:(created?.key||created?.data?.key);
 if(!key)throw new Error('Zotero n’a pas renvoyé la clé de l’élément créé.');
 return key;
}
async function uploadStoredFile({fetcher,prefix,requestHeaders,parentKey,file,title:attachmentTitle,tag,attachmentKey:existingAttachmentKey='',attachmentVersion=null,remoteMd5=''}){
 const filename=safeFilename(path.basename(file)),bytes=fs.readFileSync(file),md5=fileDigest(file),mtime=Math.floor(fs.statSync(file).mtimeMs),contentType=/\.pdf$/i.test(file)?'application/pdf':/\.docx?$/i.test(file)?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'application/octet-stream';
 if(remoteMd5&&String(remoteMd5).toLowerCase()===md5)return {attachmentKey:existingAttachmentKey,bytes:0,reused:true};
 const attachmentKey=existingAttachmentKey||await createChildItem({fetcher,prefix,requestHeaders,parentKey,data:{itemType:'attachment',linkMode:'imported_file',title:attachmentTitle,accessDate:'',note:'',tags:[{tag:'AIOS'},{tag}],contentType,charset:'',filename}});
 const concurrency=existingAttachmentKey&&remoteMd5&&attachmentVersion!==null?{'If-Match':String(attachmentVersion)}:{'If-None-Match':'*'};
 const authorization=await json(fetcher,`${prefix}/items/${attachmentKey}/file`,{method:'POST',headers:{...requestHeaders,'content-type':'application/x-www-form-urlencoded',...concurrency},body:new URLSearchParams({md5,filename,filesize:String(bytes.length),mtime:String(mtime)}).toString()});
 if(!authorization?.exists){
   const uploadUrl=new URL(authorization.url,prefix).toString(),uploadHeaders={...(authorization.headers||{})};
   const upload=await fetcher(uploadUrl,{method:'POST',headers:uploadHeaders,body:Buffer.concat([Buffer.from(authorization.prefix||''),bytes,Buffer.from(authorization.suffix||'')])});
   if(!upload.ok)throw new Error(`Téléversement Zotero refusé (${upload.status}).`);
   await json(fetcher,`${prefix}/items/${attachmentKey}/file`,{method:'POST',headers:{...requestHeaders,'content-type':'application/x-www-form-urlencoded',...concurrency},body:new URLSearchParams({upload:authorization.upload}).toString()});
 }
 await markAttachmentSynced({fetcher,prefix,requestHeaders,attachmentKey,md5});
 return {attachmentKey,bytes:authorization?.exists?0:bytes.length,reused:Boolean(authorization?.exists)};
}
async function createAiosNote({fetcher,prefix,requestHeaders,parentKey,title:noteTitle,text:noteText,tag}){
 const note=`<h1>${escapeHtml(noteTitle)}</h1><pre>${escapeHtml(noteText)}</pre><p><em>Document de travail AIOS — vérifier les passages et références dans la source avant usage académique.</em></p>`;
 return createChildItem({fetcher,prefix,requestHeaders,parentKey,data:{itemType:'note',note,tags:[{tag:'AIOS'},{tag},{tag:'AIOS-UNVERIFIED'}]}});
}
async function markAttachmentSynced({fetcher,prefix,requestHeaders,attachmentKey,md5}){
 const response=await json(fetcher,`${prefix}/items/${attachmentKey}`,{headers:requestHeaders}),item=response.data||response,syncTag=tagValue('md5',md5),tags=[...(item.tags||[])];
 if(!tags.some(value=>value.tag===syncTag))tags.push({tag:syncTag});
 await json(fetcher,`${prefix}/items/${attachmentKey}`,{method:'PUT',headers:{...requestHeaders,'content-type':'application/json'},body:JSON.stringify({...item,tags})});
 return syncTag;
}
async function syncThemeCollections({fetcher,prefix,requestHeaders,parentCollection,collection,derivativeCatalog=[]}){
 let all=await listAll(fetcher,`${prefix}/collections`,requestHeaders),children=all.map(item=>item.data||item).filter(item=>item.parentCollection===parentCollection),created=0,updated=0;
 const byName=new Map(children.map(item=>[item.name,item]));const missing=Object.values(THEME_COLLECTIONS).filter(name=>!byName.has(name));
 if(missing.length){const result=await json(fetcher,`${prefix}/collections`,{method:'POST',headers:{...requestHeaders,'content-type':'application/json','Zotero-Write-Token':crypto.randomBytes(16).toString('hex')},body:JSON.stringify(missing.map(name=>({name,parentCollection,relations:{}})))});created=Object.keys(result?.success||{}).length;all=await listAll(fetcher,`${prefix}/collections`,requestHeaders);children=all.map(item=>item.data||item).filter(item=>item.parentCollection===parentCollection);}
 const themeByName=new Map(children.map(item=>[item.name,item])),themeKeys=new Set(children.filter(item=>Object.values(THEME_COLLECTIONS).includes(item.name)).map(item=>item.key)),parentByIdentity=new Map(collection.map(item=>[keyOf(item.data||item),item.data||item]));
 for(const asset of derivativeCatalog){const themeName=THEME_COLLECTIONS[asset.section],theme=themeByName.get(themeName),known=parentByIdentity.get(asset.identity);if(!theme||!known)continue;const latestResponse=await json(fetcher,`${prefix}/items/${known.key}`,{headers:requestHeaders}),item=latestResponse.data||latestResponse;const nextCollections=[...new Set([...(item.collections||[]).filter(key=>!themeKeys.has(key)),parentCollection,theme.key])];if(nextCollections.length===(item.collections||[]).length&&nextCollections.every(key=>(item.collections||[]).includes(key)))continue;await json(fetcher,`${prefix}/items/${item.key}`,{method:'PUT',headers:{...requestHeaders,'content-type':'application/json'},body:JSON.stringify({...item,collections:nextCollections})});updated++;}
 return {created,updated,collections:Object.entries(THEME_COLLECTIONS).map(([id,name])=>({id,name,key:themeByName.get(name)?.key||null}))};
}
// Un PDF déjà présent ailleurs dans la bibliothèque (téléchargé par la veille,
// déposé à la main) n'est pas recopié dans ZOTERO : AIOS exporte ses références
// vers Zotero, puis la synchronisation en rapatriait les pièces jointes, ce qui
// créait des doublons exacts analysés et indexés deux fois. On reconnaît le
// fichier par son empreinte SHA-256 (champ sha256 des métadonnées adjacentes) et
// on mémorise l'association pour ne plus retélécharger la pièce jointe.
const DEDUP_ROOTS=['Z:\\AIOS\\03_CORPUS\\00_A_CLASSER','Z:\\AIOS\\03_CORPUS\\01_SOURCES_VERIFIEES','Z:\\AIOS\\01_RECHERCHE\\THESE\\04_CORPUS'];
function librarySha256Index(roots,exclude){
 const index=new Map(),walk=dir=>{let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true})}catch{return}for(const entry of entries){const full=path.join(dir,entry.name);if(entry.isDirectory()){if(path.resolve(full)!==path.resolve(exclude))walk(full);continue}if(!entry.name.endsWith('.meta.json'))continue;try{const meta=JSON.parse(fs.readFileSync(full,'utf8').replace(/^\uFEFF/,'')),file=full.slice(0,-'.meta.json'.length);if(meta.sha256&&fs.existsSync(file)&&!index.has(meta.sha256))index.set(meta.sha256,file)}catch{}}};
 for(const root of roots)walk(root);return index;
}
function readDedupMap(file){try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return {}}}
async function syncAssets({fetcher,prefix,collection,requestHeaders,root='Z:\\AIOS\\03_CORPUS\\00_A_CLASSER\\ZOTERO',dedupRoots=DEDUP_ROOTS}){
 fs.mkdirSync(root,{recursive:true});const annotations=[],documents=[];let attachments=0,downloaded=0,reused=0,deduplicated=0,shaIndex=null;const dedupFile=path.join(root,'zotero-dedup.json'),dedupMap=readDedupMap(dedupFile);
 for(const parent of collection){const p=parent.data||parent,children=await listAll(fetcher,`${prefix}/items/${p.key}/children`,requestHeaders);for(const child of children){const d=child.data||child;
   if(d.itemType==='note')annotations.push({kind:'note',parent_key:p.key,parent_title:p.title,item_key:d.key,note:d.note||'',created_at:d.dateAdded,modified_at:d.dateModified});
   if(d.itemType!=='attachment')continue;attachments++;const attachmentChildren=await listAll(fetcher,`${prefix}/items/${d.key}/children`,requestHeaders);for(const annotation of attachmentChildren){const a=annotation.data||annotation;if(a.itemType==='annotation')annotations.push({kind:'annotation',parent_key:p.key,parent_title:p.title,attachment_key:d.key,item_key:a.key,type:a.annotationType,page:a.annotationPageLabel||'',text:a.annotationText||'',comment:a.annotationComment||'',color:a.annotationColor||'',position:a.annotationPosition||'',created_at:a.dateAdded,modified_at:a.dateModified});}
   if(d.contentType!=='application/pdf'||!['imported_file','imported_url'].includes(d.linkMode))continue;const filename=safeFilename(d.filename||`${p.title}.pdf`),target=path.join(root,filename);if(fs.existsSync(target)&&fs.statSync(target).size>0){reused++;documents.push({title:p.title,doi:p.DOI||'',year:(clean(p.date,40).match(/(?:19|20)\d{2}/)||[''])[0],path:target,zotero_item_key:p.key,attachment_key:d.key});continue;}const mapped=dedupMap[d.key];if(mapped?.path&&fs.existsSync(mapped.path)){reused++;documents.push({title:p.title,doi:p.DOI||'',year:(clean(p.date,40).match(/(?:19|20)\d{2}/)||[''])[0],path:mapped.path,zotero_item_key:p.key,attachment_key:d.key,duplicate_of_library_file:true});continue;}const response=await fetcher(`${prefix}/items/${d.key}/file`,{headers:requestHeaders});if(!response.ok)continue;const bytes=await response.buffer();if(!bytes.length)continue;const sha256=crypto.createHash('sha256').update(bytes).digest('hex');shaIndex||=librarySha256Index(dedupRoots,root);const existing=shaIndex.get(sha256);if(existing){dedupMap[d.key]={path:existing,sha256,filename,recorded_at:new Date().toISOString()};deduplicated++;documents.push({title:p.title,doi:p.DOI||'',year:(clean(p.date,40).match(/(?:19|20)\d{2}/)||[''])[0],path:existing,zotero_item_key:p.key,attachment_key:d.key,duplicate_of_library_file:true});continue;}fs.writeFileSync(target,bytes);downloaded++;documents.push({title:p.title,doi:p.DOI||'',year:(clean(p.date,40).match(/(?:19|20)\d{2}/)||[''])[0],path:target,zotero_item_key:p.key,attachment_key:d.key});
 }}
 if(deduplicated)fs.writeFileSync(dedupFile,`${JSON.stringify(dedupMap,null,2)}\n`,'utf8');const manifest={version:1,collection:'Doctorat Fr / AI OS',generated_at:new Date().toISOString(),documents,annotations};fs.writeFileSync(path.join(root,'zotero-annotations.json'),`${JSON.stringify(manifest,null,2)}\n`,'utf8');return {attachments,downloaded,reused,deduplicated,annotations:annotations.length,documents,manifest:path.join(root,'zotero-annotations.json')};
}
async function syncAiosOutbound({fetcher,prefix,requestHeaders,collection,references,derivativeCatalog=[],readingNotes=[],limits={}}){
 const maxFiles=Number(limits.files??process.env.AIOS_ZOTERO_MAX_FILES??2),maxBytes=Number(limits.bytes??process.env.AIOS_ZOTERO_MAX_BYTES??26214400),maxNotes=Number(limits.notes??process.env.AIOS_ZOTERO_MAX_NOTES??8);
 const parentByIdentity=new Map(collection.map(item=>[keyOf(item.data||item),item.data||item]));
 let fileAttempts=0,filesUploaded=0,filesReused=0,bytesUploaded=0,notesCreated=0,skippedPrivate=0,skippedLimit=0;const errors=[];
 for(const asset of derivativeCatalog){
   const parent=parentByIdentity.get(asset.identity);if(!parent)continue;
   const children=await listAll(fetcher,`${prefix}/items/${parent.key}/children`,requestHeaders);
   const candidates=[{kind:'source',file:asset.source_path,title:'AIOS · Source originale'},...(asset.translation_paths||[]).map(file=>({kind:'translation',file,title:'AIOS · Traduction française (à vérifier)'}))];
   for(const candidate of candidates){
     if(!candidate.file)continue;
     if(PRIVATE_PATH_PATTERN.test(path.resolve(candidate.file))){skippedPrivate++;continue;}
     if(!eligibleSource(asset.reference,candidate.file))continue;
     const tag=tagValue(candidate.kind,path.resolve(candidate.file)),existing=children.find(child=>tagSet(child).has(tag)),existingData=existing?.data||existing||{},localMd5=fileDigest(candidate.file),syncTag=tagValue('md5',localMd5);
     if(tagSet(existingData).has(syncTag)||(existingData.md5&&String(existingData.md5).toLowerCase()===localMd5)){filesReused++;continue;}
     const size=fs.statSync(candidate.file).size;if(fileAttempts>=maxFiles||bytesUploaded+size>maxBytes){skippedLimit++;continue;}fileAttempts++;
     try{const uploaded=await uploadStoredFile({fetcher,prefix,requestHeaders,parentKey:parent.key,file:candidate.file,title:candidate.title,tag,attachmentKey:existingData.key||'',attachmentVersion:existingData.version??null,remoteMd5:existingData.md5||''});filesUploaded++;bytesUploaded+=uploaded.bytes;if(uploaded.reused)filesReused++;}
     catch(error){errors.push({kind:candidate.kind,file:path.basename(candidate.file),error:clean(error.message,500)});}
   }
   for(const report of asset.report_paths||[]){
     if(notesCreated>=maxNotes)break;if(!report||PRIVATE_PATH_PATTERN.test(path.resolve(report))||!fs.existsSync(report))continue;
     const tag=tagValue('report',path.resolve(report));if(hasTag(children,tag))continue;
     try{await createAiosNote({fetcher,prefix,requestHeaders,parentKey:parent.key,title:`Rapport AIOS · ${path.basename(report)}`,text:fs.readFileSync(report,'utf8').slice(0,120000),tag});notesCreated++;}catch(error){errors.push({kind:'report',file:path.basename(report),error:clean(error.message,500)});}
   }
 }
 for(const reading of readingNotes){
   if(notesCreated>=maxNotes)break;const parent=parentByIdentity.get(reading.identity||'')||[...parentByIdentity.values()].find(item=>item.key===reading.source?.parent_key);if(!parent)continue;
   const children=await listAll(fetcher,`${prefix}/items/${parent.key}/children`,requestHeaders),tag=tagValue('reading-note',reading.id||JSON.stringify(reading));if(hasTag(children,tag))continue;
   const body=[reading.source?.quote&&`Passage (${reading.source.page||'page non indiquée'}) :\n${reading.source.quote}`,reading.researcher_note&&`Commentaire du chercheur :\n${reading.researcher_note}`,reading.thesis_interest&&`Intérêt pour la thèse :\n${reading.thesis_interest}`].filter(Boolean).join('\n\n');
   try{await createAiosNote({fetcher,prefix,requestHeaders,parentKey:parent.key,title:'Note de lecture AIOS',text:body,tag});notesCreated++;}catch(error){errors.push({kind:'reading_note',id:reading.id,error:clean(error.message,500)});}
 }
 return {file_attempts:fileAttempts,files_uploaded:filesUploaded,files_reused:filesReused,bytes_uploaded:bytesUploaded,notes_created:notesCreated,skipped_private:skippedPrivate,skipped_limit:skippedLimit,limits:{files:maxFiles,bytes:maxBytes,notes:maxNotes},errors};
}
function readReferences(file){const v=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));return Array.isArray(v.references)?v.references:[];}
function toZotero(r,c){return {itemType:r.source_type==='book'?'book':'journalArticle',title:clean(r.title,800),creators:(r.authors||[]).map(name=>({creatorType:'author',name:clean(name,240)})),abstractNote:clean(r.public_summary,5000),publicationTitle:clean(r.container_title,500),date:clean(r.published_at||r.year,40),DOI:clean(r.doi,400),url:clean(r.url,1800),language:'',rights:clean(r.license,200),extra:[r.evidence_status&&`AIOS evidence: ${r.evidence_status}`,r.access_status&&`AIOS access: ${r.access_status}`].filter(Boolean).join('\n'),tags:[{tag:'AIOS'},{tag:`AIOS-priorite-${r.priority||'medium'}`}],collections:[c],relations:{}};}
function fromZotero(item){const d=item.data||item;return {title:d.title,authors:(d.creators||[]).filter(x=>x.creatorType==='author').map(x=>x.name||[x.firstName,x.lastName].filter(Boolean).join(' ')),year:clean(d.date,4),published_at:d.date,container_title:d.publicationTitle||d.bookTitle||d.websiteTitle,doi:d.DOI,url:d.url,source_type:d.itemType==='book'?'book':'article_scientifique',access_status:'metadata_only',evidence_status:'UNVERIFIED',public_summary:d.abstractNote,linked_concepts:(d.tags||[]).map(x=>x.tag).filter(x=>x&&!/^AIOS/i.test(x)),priority:'medium',zotero_item_key:d.key||item.key};}
export async function syncZotero(options={}){
 const c={...DEFAULTS,...options,baseUrl:options.baseUrl||process.env.AIOS_ZOTERO_BASE_URL||DEFAULTS.baseUrl},apiKey=options.apiKey||process.env.AIOS_ZOTERO_API_KEY||process.env.AIOS_ZOTERO_LOCAL_KEY||'';
 const local=/127\.0\.0\.1|localhost/i.test(c.baseUrl);let serverId=options.serverId||'';
 const fetcher=options.fetcher||(local?fetch:nativeRequest);
 if(local){const root=await fetcher(`${c.baseUrl}/`,{headers:headers()});if(!root.ok)throw new Error('API locale Zotero indisponible');serverId=root.headers.get('zotero-server-id')||serverId;}
 const prefix=`${c.baseUrl}/users/${c.userId}`;
 const readHeaders=headers(apiKey,serverId),all=await listAll(fetcher,`${prefix}/items/top`,readHeaders),collection=await listAll(fetcher,`${prefix}/collections/${c.collectionKey}/items/top`,readHeaders);
 const byKey=new Map(all.map(x=>[keyOf(x.data||x),x])),inCollection=new Set(collection.map(x=>(x.data||x).key)),references=options.references||readReferences(c.registryPath),create=[],attach=[];let unchanged=0;
 for(const r of references){const match=byKey.get(keyOf(r));if(!match){create.push(toZotero(r,c.collectionKey));continue;}const d=match.data||match;if(inCollection.has(d.key)||(d.collections||[]).includes(c.collectionKey)){unchanged++;continue;}attach.push({...d,collections:[...new Set([...(d.collections||[]),c.collectionKey])]});}
 if((create.length||attach.length)&&!apiKey)throw new Error('Autorisation Zotero manquante. Lancez configure-zotero.ps1.');
 let created=0;for(let i=0;i<create.length;i+=50){const result=await json(fetcher,`${prefix}/items`,{method:'POST',headers:headers(apiKey,serverId,{'content-type':'application/json','Zotero-Write-Token':crypto.randomBytes(16).toString('hex')}),body:JSON.stringify(create.slice(i,i+50))});created+=Object.keys(result?.success||{}).length;}
 let attached=0;for(const item of attach){await json(fetcher,`${prefix}/items/${item.key}`,{method:'PUT',headers:headers(apiKey,serverId,{'content-type':'application/json'}),body:JSON.stringify(item)});attached++;}
 const refreshedCollection=(create.length||attach.length)?await listAll(fetcher,`${prefix}/collections/${c.collectionKey}/items/top`,readHeaders):collection;
 const imported=refreshedCollection.filter(item=>!references.some(r=>keyOf(r)===keyOf(item.data||item))).map(fromZotero);
 const assets=options.skipAssets?null:await syncAssets({fetcher,prefix,collection:refreshedCollection,requestHeaders:readHeaders});
 const themes=options.skipOutbound||!(options.derivativeCatalog||[]).length?null:await syncThemeCollections({fetcher,prefix,requestHeaders:readHeaders,parentCollection:c.collectionKey,collection:refreshedCollection,derivativeCatalog:options.derivativeCatalog});
 const outbound=options.skipOutbound||!(options.derivativeCatalog||[]).length?null:await syncAiosOutbound({fetcher,prefix,requestHeaders:readHeaders,collection:refreshedCollection,references,derivativeCatalog:options.derivativeCatalog,readingNotes:options.readingNotes||[],limits:options.outboundLimits});
 return {success:true,collection:{key:c.collectionKey,name:'Doctorat Fr / AI OS'},exported:{created,attached,unchanged},imported,assets,themes,outbound,observed:{zotero_items:all.length,collection_items:refreshedCollection.length,aios_references:references.length}};
}
export const __test={keyOf,toZotero,fromZotero,eligibleSource,syncAssets,librarySha256Index};
