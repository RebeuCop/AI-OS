import assert from 'node:assert/strict';
import {__test} from '../src/live-action-agent-v4.mjs';

assert.equal(__test.videoIntent('Que penses-tu des vidéos ?'),null);
assert.equal(__test.videoIntent('Crée une vidéo verticale de 15 minutes sur Bourdieu').orientation,'vertical');
assert.equal(__test.videoIntent('Crée une vidéo verticale de 15 minutes sur Bourdieu').duration,'15');
assert.ok(__test.slideIntent('Prépare un diaporama sur mes hypothèses'));
assert.equal(__test.writingIntent('Parlons de mon chapitre'),null);
assert.equal(__test.writingIntent('Rédige une section de 2500 mots sur la professionnalité').target_words,2500);
assert.ok(__test.documentIntent('Il me faut une analyse complète de l’ouvrage « Usages et enjeux des technologies de communication » dans un document PDF ou Word'));
assert.equal(__test.documentIntent('Explique-moi simplement cet ouvrage'),null);
console.log('live-action-agent-v4-contract: OK');
