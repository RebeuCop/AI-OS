import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const moduleText=fs.readFileSync(path.join(root,'src','document-translation.mjs'),'utf8');
const serverText=fs.readFileSync(path.join(root,'src','voice-console.mjs'),'utf8');
const libraryText=fs.readFileSync(path.join(root,'voice-console','bibliotheque.html'),'utf8');

assert.match(moduleText,/\.automatic-queue\.json/,'la file doit survivre aux redémarrages');
assert.match(moduleText,/LOCAL_SEQUENTIAL_HIGH_PRIORITY/,'la traduction automatique doit annoncer sa politique prioritaire');
assert.match(moduleText,/recoverAutomaticTranslationQueue/,'les traductions interrompues doivent être récupérables après redémarrage');
assert.match(moduleText,/item\.attempts >= 3/,'les échecs doivent être bornés');
assert.match(moduleText,/SKIPPED_FRENCH/,'les documents français ne doivent pas être traduits');
assert.match(moduleText,/Array\.isArray\(value\?\.files\)/,'la bibliothèque structurée doit être acceptée');
assert.match(serverText,/enqueueDocumentTranslation\(libraryIdForPath\(result\.source_path\)/,'chaque nouvel import doit rejoindre la détection de langue');
assert.match(serverText,/origin:'university_reference_upload'/,'les textes obtenus par accès universitaire doivent aussi rejoindre la file');
assert.match(serverText,/startAutomaticTranslationWatcher\(listLibrary/,'le traducteur doit reprendre au démarrage');
assert.match(serverText,/!rag\.scheduler\?\.heavy_job/,'la traduction doit céder la priorité aux analyses lourdes');
assert.match(serverText,/translation-auto\/run/,'une relance à la demande doit rester disponible');
assert.match(libraryText,/Traducteur automatique/,'la bibliothèque doit afficher la file automatique');
assert.match(moduleText,/human_review_required: true/,'la traduction automatique doit exiger un contrôle humain');
assert.match(moduleText,/citable: false/,'la traduction ne doit jamais devenir une source citable');
console.log('Document translation automation contract: OK (file persistante, priorité haute, reprise, traçabilité).');
