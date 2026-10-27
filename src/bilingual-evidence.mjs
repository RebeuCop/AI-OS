import crypto from 'node:crypto';
import {createPassageTranslator, looksFrench} from './passage-translation.mjs';

const cache=new Map();
const clean=(value,limit=6000)=>String(value??'').trim().slice(0,limit);
const keyFor=value=>crypto.createHash('sha256').update(String(value||''),'utf8').digest('hex');

/**
 * Enrichit uniquement l'affichage de preuves. Le passage original reste
 * immuable et demeure la seule version citable. La traduction française est
 * une aide de lecture non probatoire, générée à la demande.
 */
export async function enrichEvidencePassages(items=[], options={}) {
  const limit=Math.max(0,Math.min(Number(options.limit??24),60));
  const translator=options.translator||createPassageTranslator({
    endpoint:options.endpoint,
    model:options.model,
    timeoutMs:Number(options.timeoutMs||90000)
  });
  const output=[];
  let translated=0;
  for(const raw of Array.isArray(items)?items:[]) {
    const passage=clean(raw?.passage_original||raw?.passage,6000);
    const base={
      ...raw,
      passage,
      passage_original:passage,
      original_citable:true,
      translation_citable:false,
      translation_is_source:false,
      bilingual_note:'La citation originale est la seule version citable. La traduction française est une aide de lecture AIOS non citable.'
    };
    if(!passage) {
      output.push({...base,source_language:'unknown',passage_translation_fr:'',translation_status:'UNAVAILABLE'});
      continue;
    }
    if(looksFrench(passage)) {
      output.push({...base,source_language:'fr',passage_translation_fr:'',translation_status:'SOURCE_ALREADY_FRENCH'});
      continue;
    }
    if(translated>=limit) {
      output.push({...base,source_language:'non-fr',passage_translation_fr:'',translation_status:'NOT_REQUESTED'});
      continue;
    }
    const cacheKey=raw?.passage_sha256||keyFor(passage);
    try {
      let result=cache.get(cacheKey);
      if(!result) {
        result=await translator.translate({text:passage});
        cache.set(cacheKey,result);
      }
      translated+=1;
      output.push({
        ...base,
        source_language:result.already_french?'fr':'non-fr',
        passage_translation_fr:clean(result.translation,6000),
        translation_status:result.already_french?'SOURCE_ALREADY_FRENCH':'MACHINE_TRANSLATION',
        translation_model:clean(result.model,120),
        translation_ambiguities:Array.isArray(result.ambiguities)?result.ambiguities.slice(0,12):[]
      });
    } catch(error) {
      translated+=1;
      output.push({...base,source_language:'non-fr',passage_translation_fr:'',translation_status:'UNAVAILABLE',translation_error:clean(error?.message,400)});
    }
  }
  return output;
}

export const __test={keyFor};
