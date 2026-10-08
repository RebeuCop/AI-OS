import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const DEFAULT_VERSION_PATH=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..','..','..','VERSION.json');

export function readSystemVersion(versionPath=DEFAULT_VERSION_PATH){
  const value=JSON.parse(fs.readFileSync(versionPath,'utf8').replace(/^\uFEFF/,''));
  if(value.product!=='AIOS'||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(value.version||'')))throw new Error('VERSION.json AIOS invalide');
  return value;
}
