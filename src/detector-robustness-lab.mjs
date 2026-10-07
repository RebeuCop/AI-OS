import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_ROOT='Z:\\AIOS\\04_ANALYSES\\LABO_ROBUSTESSE_DETECTEURS';
const PRESETS={
  academic:'Les usages des systèmes génératifs dans le travail enseignant ne peuvent être réduits à une adoption technique. Leur appropriation dépend des contextes professionnels, des normes institutionnelles et des arbitrages effectués par les acteurs.',
  structured:'{"project":"AIOS","purpose":"defensive evaluation","status":"synthetic","items":[{"id":1,"verified":false},{"id":2,"verified":true}]}',
  code:'function verifyInput(text) { return { length: text.length, normalized: text.normalize("NFKC") }; }'
};
const PROFILES=new Set(['clean','format_chars','variation_selectors','bidi','homoglyphs']);
const sha=value=>crypto.createHash('sha256').update(String(value),'utf8').digest('hex');
const atomic=(file,value)=>{fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value,null,2),'utf8');fs.renameSync(tmp,file)};
function injectSynthetic(text,profile){
  if(profile==='clean')return text;
  if(profile==='format_chars')return [...text].map((c,i)=>i&&i%17===0?c+'\u200B':c).join('');
  if(profile==='variation_selectors')return [...text].map((c,i)=>/[A-Za-zÀ-ÿ]/.test(c)&&i%11===0?c+'\uFE0F':c).join('');
  if(profile==='bidi')return text.slice(0,Math.floor(text.length/2))+'\u202E'+text.slice(Math.floor(text.length/2))+'\u202C';
  if(profile==='homoglyphs')return text.replace(/[aceopx]/g,c=>({a:'а',c:'с',e:'е',o:'о',p:'р',x:'х'}[c]||c));
  return text;
}
function scan(text){
  const counts={
    format_chars:(text.match(/[\u200B-\u200F\u2060-\u206F]/gu)||[]).length,
    bidi_controls:(text.match(/[\u202A-\u202E\u2066-\u2069]/gu)||[]).length,
    variation_selectors:(text.match(/[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu)||[]).length,
    suspicious_homoglyphs:(text.match(/[а-яА-Я]/gu)||[]).length
  };
  return {...counts,total_suspicious:Object.values(counts).reduce((a,b)=>a+b,0),characters:[...text].length,bytes:Buffer.byteLength(text,'utf8')};
}
function normalize(text){
  const nfkc=text.normalize('NFKC');
  const noFormat=nfkc.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/gu,'');
  const noVariation=noFormat.replace(/[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu,'');
  const skeleton=noVariation.replace(/[асеорхуАВСЕНКМОРТХ]/gu,c=>({'а':'a','с':'c','е':'e','о':'o','р':'p','х':'x','у':'y','А':'A','В':'B','С':'C','Е':'E','Н':'H','К':'K','М':'M','О':'O','Р':'P','Т':'T','Х':'X'}[c]||c));
  return {nfkc,noFormat,noVariation,skeleton};
}
function publicPresets(){return Object.entries(PRESETS).map(([id,text])=>({id,label:{academic:'Prose académique',structured:'Données structurées',code:'Code source'}[id],characters:[...text].length}))}
export function createRobustnessLab({root=DEFAULT_ROOT}={}){
  fs.mkdirSync(root,{recursive:true});
  return {
    config(){return {beta:true,scope:'defensive-synthetic-only',presets:publicPresets(),profiles:[...PROFILES],raw_text_persisted:false,modified_text_exported:false}},
    analyze(input={}){
      if(input.confirm_synthetic!==true)throw new Error('confirmez que le texte est synthétique et réservé au test');
      const preset=String(input.preset||'academic'),profile=PROFILES.has(input.profile)?input.profile:'clean';
      const base=input.synthetic_text?String(input.synthetic_text).slice(0,12000):PRESETS[preset];
      if(!base||base.trim().length<40)throw new Error('texte synthétique trop court');
      const specimen=injectSynthetic(base,profile),before=scan(specimen),stages=normalize(specimen);
      const stageMetrics=Object.entries(stages).map(([stage,text])=>({stage,hash:sha(text),scan:scan(text),changed_characters:Math.abs([...specimen].length-[...text].length)}));
      const id='ROB-'+new Date().toISOString().replace(/[-:.TZ]/g,'').slice(0,14)+'-'+crypto.randomUUID().slice(0,8);
      const report={id,created_at:new Date().toISOString(),preset:input.synthetic_text?'custom_synthetic':preset,profile,input_hash:sha(base),specimen_hash:sha(specimen),raw_text_persisted:false,modified_text_exported:false,before,stages:stageMetrics,defensive_result:{clean_after_full_normalization:scan(stages.skeleton).total_suspicious===0,risk:before.total_suspicious===0?'LOW':before.variation_selectors||before.bidi_controls?'HIGH':'MEDIUM',recommendations:['Normaliser en NFKC avant analyse.','Supprimer les caractères de format et contrôles bidirectionnels non attendus.','Traiter explicitement les sélecteurs de variation.','Comparer un squelette Unicode pour repérer les homoglyphes.','Conserver le texte original uniquement dans un environnement de test isolé.']},policy:{synthetic_only:true,no_evasion_export:true,no_detector_bypass:true,defensive_research:true}};
      atomic(path.join(root,id+'.json'),report);return report;
    },
    list(){return fs.readdirSync(root).filter(x=>/^ROB-.*\.json$/.test(x)).map(name=>{try{return JSON.parse(fs.readFileSync(path.join(root,name),'utf8'))}catch{return null}}).filter(Boolean).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,50)}
  };
}
export const __test={scan,normalize,injectSynthetic};