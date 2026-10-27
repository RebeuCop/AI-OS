import {listLibrary} from '../src/portal-data.mjs';
import {seedAutomaticTranslationQueue} from '../src/document-translation.mjs';

const result=seedAutomaticTranslationQueue(listLibrary,{origin:'initial_inventory'});
process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
