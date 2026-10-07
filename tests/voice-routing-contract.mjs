import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const server = read('src/voice-console.mjs');
const consolePage = read('voice-console/index.html');
const livePage = read('voice-console/live.html');
const universe = read('voice-console/univers.html');
const graph = read('design/claude-proposals/propositions-accueil/reseau-3d-webgl-v2-avec-repli.html');

for (const project of ['these', 'enseignement', 'personnel', 'anglais']) {
  assert.match(server, new RegExp(`url:'/brain/${project}'`), `nœud ${project} sans route dédiée`);
  assert.match(universe, new RegExp(`href="/aios-live\\?project=${project}"`), `carte ${project} sans route AIOS Live dédiée`);
}

assert.match(universe, /href="\/bibliotheque"/, 'bibliothèque absente de l’univers');
assert.match(universe, /href="\/archives"/, 'archives absentes de l’univers');

assert.match(server, /\/voice-api\/universe-graph/, 'API du graphe sans espace Tailscale isolé');
assert.match(server, /\/voice-api\/node-detail/, 'API des fiches de nœud absente');
assert.match(server, /'author:akrich'/, 'auteur Akrich absent du réseau V4');
assert.match(server, /'actor:parents'/, 'public parents absent du réseau V4');
assert.match(server, /'actor:pupils'/, 'public élèves absent du réseau V4');
assert.doesNotMatch(server, /'author:rabardel'/, 'Rabardel ne doit plus être un nœud central statique de la V4');
assert.match(server, /\/voice-api\/transcribe/, 'API vocale sans route de transcription isolée');
assert.match(server, /replace\(\/\^\\\/voice-api/, 'alias voice-api vers les routes locales absent');
assert.match(consolePage, /routeProject=location\.pathname\.match/, 'sélection du cerveau par route absente');
assert.match(consolePage, /endpoint='\/voice-api\/chat'/, 'conversation encore branchée sur la racine');
assert.match(consolePage, /fetch\('\/voice-api\/transcribe'/, 'transcription encore branchée sur la racine');
assert.match(livePage, /id="audioInput"/, 'sélecteur de microphone absent d AIOS Live');
assert.match(livePage, /navigator\.mediaDevices\.enumerateDevices/, 'inventaire des microphones absent');
assert.match(livePage, /audioConstraints\.deviceId=\{exact:selectedAudioInput\}/, 'microphone choisi non transmis à getUserMedia');
assert.match(livePage, /aiosLiveAudioInput/, 'choix du microphone non mémorisé');
assert.match(livePage, /setSinkId/, 'sélection de sortie audio compatible absente');
assert.match(graph, /fetch\('\/voice-api\/universe-graph'/, 'graphe encore branché sur la racine');
assert.match(graph, /fetch\(`\/voice-api\/node-detail\?id=/, 'fiches détaillées non reliées au graphe');
assert.match(graph, /Isoler ce voisinage/, 'exploration du voisinage absente');
assert.match(server, /COGNITIVE_GRAPH_PAGE/, 'page 3D de production non déclarée');
assert.match(server, /createReadStream\(COGNITIVE_GRAPH_PAGE\)/, 'route 3D non reliée au design validé');

console.log('Voice routing contract: OK');
