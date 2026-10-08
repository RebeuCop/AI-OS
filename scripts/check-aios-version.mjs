import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readSystemVersion} from '../src/system-version.mjs';

const gateway=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const aios=path.resolve(gateway,'..','..','..');
const system=readSystemVersion(path.join(aios,'VERSION.json'));
const pkg=JSON.parse(fs.readFileSync(path.join(gateway,'package.json'),'utf8'));
const core=fs.readFileSync(path.join(aios,'06_ASSISTANTS','00_CORE','AIOS_CONFIG.yaml'),'utf8');
const registry=fs.readFileSync(path.join(aios,'06_ASSISTANTS','00_CORE','AGENT_REGISTRY.yaml'),'utf8');
const errors=[];
if(pkg.version!==system.components.gateway)errors.push('package gateway différent de VERSION.json');
if(system.version!==system.components.gateway)errors.push('AIOS et gateway doivent rester synchronisés pour cette distribution');
if(!core.includes("version: '"+system.version+"'"))errors.push('AIOS_CONFIG.yaml non synchronisé');
if(!registry.includes('version: "'+system.version+'"'))errors.push('AGENT_REGISTRY.yaml non synchronisé');
if(errors.length){for(const error of errors)console.error('ERREUR: '+error);process.exit(1)}
console.log('AIOS '+system.version+' ('+system.channel+') — versions synchronisées.');
