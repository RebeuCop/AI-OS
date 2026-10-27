import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
export const UNIVERSAL_READER_CACHE=process.env.AIOS_READER_CACHE||'Z:\\AIOS\\07_MEMOIRE\\LECTURE\\converted';
const SOFFICE_CANDIDATES=[process.env.AIOS_SOFFICE,'C:\\Users\\Elyes\\AppData\\Local\\Programs\\LibreOffice\\program\\soffice.exe','C:\\Program Files\\LibreOffice\\program\\soffice.exe'].filter(Boolean);
const PANDOC_CANDIDATES=[process.env.AIOS_PANDOC,'C:\\Users\\Elyes\\AppData\\Local\\Microsoft\\WinGet\\Packages\\JohnMacFarlane.Pandoc_Microsoft.Winget.Source_8wekyb3d8bbwe\\pandoc-3.9.0.2\\pandoc.exe'].filter(Boolean);
const DIRECT_OFFICE=new Set(['.doc','.docx','.odt','.rtf','.ppt','.pptx','.odp','.xls','.xlsx','.ods','.txt','.csv','.tsv','.html','.htm']);
const PANDOC_FIRST=new Set(['.md','.markdown','.epub']);
const IMAGE_TYPES=new Set(['.png','.jpg','.jpeg','.webp','.gif','.bmp','.tif','.tiff']);
const locks=new Map();

const executable=candidates=>candidates.find(candidate=>candidate&&fs.existsSync(candidate));
const fingerprint=document=>{const stat=fs.statSync(document.fullPath);return crypto.createHash('sha256').update(`${path.resolve(document.fullPath)}|${stat.size}|${stat.mtimeMs}`).digest('hex').slice(0,24)};
const publicShape=(result,id)=>({mode:result.mode,extension:result.extension,converted:Boolean(result.converted),cached:Boolean(result.cached),asset_url:result.mode==='pdf'?`/voice-api/reading-center/render?id=${encodeURIComponent(id)}`:`/voice-api/library/view?id=${encodeURIComponent(id)}`,message:result.message||null});

async function convertOffice(input,outputDir,key){
  const soffice=executable(SOFFICE_CANDIDATES);if(!soffice)throw new Error('LibreOffice est requis pour lire ce format');
  const profile=path.join(outputDir,`profile-${key}`);fs.mkdirSync(profile,{recursive:true});
  await run(soffice,[`-env:UserInstallation=${pathToFileURL(profile).href}`,'--headless','--convert-to','pdf:writer_pdf_Export','--outdir',outputDir,input],{windowsHide:true,timeout:180000,maxBuffer:8*1024*1024});
  const expected=path.join(outputDir,`${path.parse(input).name}.pdf`);if(fs.existsSync(expected))return expected;
  const candidates=fs.readdirSync(outputDir).filter(name=>name.toLowerCase().endsWith('.pdf')).map(name=>path.join(outputDir,name));if(!candidates.length)throw new Error('LibreOffice n’a produit aucun PDF lisible');return candidates[0];
}

export function createUniversalDocumentReader({resolveLibraryFile,cacheDir=UNIVERSAL_READER_CACHE}={}){
  if(typeof resolveLibraryFile!=='function')throw new Error('resolveLibraryFile requis');
  async function build(documentId){
    const document=resolveLibraryFile(documentId),extension=path.extname(document.name||document.fullPath).toLowerCase();
    if(extension==='.pdf')return {mode:'pdf',extension,converted:false,cached:true,fullPath:document.fullPath};
    if(!DIRECT_OFFICE.has(extension)&&!PANDOC_FIRST.has(extension)&&extension!=='.json'&&!IMAGE_TYPES.has(extension))return {mode:'source',extension,converted:false,cached:true,fullPath:document.fullPath,message:'Ce format reste téléchargeable, mais ne peut pas encore être normalisé par le lecteur.'};
    const key=fingerprint(document),targetDir=path.join(cacheDir,key),finalPath=path.join(targetDir,'lecture.pdf');fs.mkdirSync(targetDir,{recursive:true});
    if(fs.existsSync(finalPath)&&fs.statSync(finalPath).size>1024)return {mode:'pdf',extension,converted:true,cached:true,fullPath:finalPath};
    let input=document.fullPath;
    if(IMAGE_TYPES.has(extension)){
      input=path.join(targetDir,'lecture-source.html');const imageUrl=pathToFileURL(document.fullPath).href;fs.writeFileSync(input,`<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:18mm}body{display:flex;align-items:center;justify-content:center;min-height:90vh}img{max-width:100%;max-height:90vh;object-fit:contain}</style><img src="${imageUrl.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}">`,'utf8');
    }else if(PANDOC_FIRST.has(extension)){
      const pandoc=executable(PANDOC_CANDIDATES);if(!pandoc)throw new Error('Pandoc est requis pour lire ce format');
      input=path.join(targetDir,'lecture-source.docx');await run(pandoc,[document.fullPath,'--standalone','--output',input],{windowsHide:true,timeout:180000,maxBuffer:8*1024*1024});
    }else if(extension==='.json'){
      input=path.join(targetDir,'lecture-source.txt');const parsed=JSON.parse(fs.readFileSync(document.fullPath,'utf8').replace(/^\uFEFF/,''));fs.writeFileSync(input,JSON.stringify(parsed,null,2),'utf8');
    }
    const generated=await convertOffice(input,targetDir,key);if(path.resolve(generated)!==path.resolve(finalPath))fs.copyFileSync(generated,finalPath);
    return {mode:'pdf',extension,converted:true,cached:false,fullPath:finalPath};
  }
  async function prepare(documentId){
    const id=String(documentId||'').trim();if(!id)throw new Error('document absent');
    if(!locks.has(id))locks.set(id,build(id).finally(()=>locks.delete(id)));
    return locks.get(id);
  }
  async function describe(documentId){return publicShape(await prepare(documentId),documentId)}
  return {prepare,describe,supported_extensions:['.pdf',...DIRECT_OFFICE,...PANDOC_FIRST,'.json',...IMAGE_TYPES]};
}

export const __test={fingerprint,publicShape,DIRECT_OFFICE,PANDOC_FIRST,IMAGE_TYPES};
