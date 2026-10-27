import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const version=String(process.argv[2]||'').trim();
const channel=String(process.argv[3]||'beta').trim();
if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))throw new Error('version sémantique requise, exemple 0.9.1');
if(!['beta','stable','maintenance'].includes(channel))throw new Error('canal admis: beta, stable ou maintenance');
const gateway=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const aios=path.resolve(gateway,'..','..','..');
const versionPath=path.join(aios,'VERSION.json');
const data=JSON.parse(fs.readFileSync(versionPath,'utf8'));
const now=new Date();
data.version=version;data.channel=channel;data.released_at=now.toISOString().slice(0,10);data.updated_at=now.toISOString();data.components.gateway=version;
const writes=[
  [versionPath,JSON.stringify(data,null,2)+'\n'],
  [path.join(gateway,'package.json'),(()=>{const p=JSON.parse(fs.readFileSync(path.join(gateway,'package.json'),'utf8'));p.version=version;return JSON.stringify(p,null,2)+'\n'})()],
  [path.join(aios,'06_ASSISTANTS','00_CORE','AIOS_CONFIG.yaml'),fs.readFileSync(path.join(aios,'06_ASSISTANTS','00_CORE','AIOS_CONFIG.yaml'),'utf8').replace(/(system:\s*\r?\n(?:.*\r?\n){0,5}?\s*version:\s*)['"][^'"]+['"]/,"$1'"+version+"'")],
  [path.join(aios,'06_ASSISTANTS','00_CORE','AGENT_REGISTRY.yaml'),fs.readFileSync(path.join(aios,'06_ASSISTANTS','00_CORE','AGENT_REGISTRY.yaml'),'utf8').replace(/(registry:\s*\r?\n(?:.*\r?\n){0,5}?\s*version:\s*)['"][^'"]+['"]/,"$1\""+version+"\"")]
];
for(const [file,content] of writes){const temporary=file+'.version.tmp';fs.writeFileSync(temporary,content,'utf8');fs.renameSync(temporary,file)}
console.log('AIOS préparé en version '+version+' ('+channel+'). Vérifiez le changelog et lancez les tests avant commit/tag.');
