import assert from 'node:assert/strict';
import {buildDocumentPrompt, cleanDocumentContent, containsSensitiveDocumentData, parseDocumentRequest} from '../src/telegram-documents.mjs';

assert.deepEqual(parseDocumentRequest('/document Prépare une fiche sur les fractions'), {requested: true, explicit: true, request: 'Prépare une fiche sur les fractions'});
assert.equal(parseDocumentRequest('/document').requested, true);
assert.equal(parseDocumentRequest('Prépare-moi une fiche de séance sur les fractions').requested, true);
assert.equal(parseDocumentRequest('Explique-moi les fractions').requested, false);
assert.equal(parseDocumentRequest('Que sais-tu de mes documents ?').requested, false);

assert.equal(containsSensitiveDocumentData("Voici le nom de l'élève"), true);
assert.equal(containsSensitiveDocumentData('Prépare une fiche CM1 anonyme'), false);

const schoolPrompt = buildDocumentPrompt('fiche de préparation fractions', 'enseignement');
assert.match(schoolPrompt, /version enseignant/i);
assert.match(schoolPrompt, /EBEP/);
assert.match(schoolPrompt, /évite une succession de tirets/i);
assert.equal(cleanDocumentContent('# Titre\n\nTexte.\n\n— AIOS · test'), '# Titre\n\nTexte.');

console.log('telegram-documents-contract: OK');
