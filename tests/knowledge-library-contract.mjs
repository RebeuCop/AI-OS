import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  describeKnowledgeLibraryItem,
  extendKnowledgeLibrary,
  getKnowledgeLibraryItem
} from '../src/knowledge-library.mjs';

// Ce contrat compte les articles du corpus réel (07_MEMOIRE/RAG), que src/knowledge-library.mjs lit sous Z:\AIOS
// par des chemins Windows en dur. Hors du poste, le test est sauté. Le critère est la présence de Z:\AIOS, pas du
// manifeste : sur le poste, un index manquant fait toujours échouer le test.
if (!fs.existsSync('Z:\\AIOS')) {
  console.log('knowledge library contract: sauté (dépôt complet Z:\\AIOS absent)');
  process.exit(0);
}

const nodes = ['h1', 'h2', 'h3', 'h4'].map(id => ({
  id: `hypothesis:${id}`,
  label: id.toUpperCase(),
  group: 'these',
  kind: 'hypothesis',
  hypothesis: id
}));
const edges = [];
const stats = extendKnowledgeLibrary(nodes, edges);

assert.equal(stats.articles, 28, 'le corpus scientifique vérifié doit compter 28 articles');
assert.equal(stats.documents, 12, 'le corpus de travail doit compter 12 documents');
assert.ok(stats.inferences > 0, 'aucune inférence explicite générée');
assert.ok(stats.concepts > 0, 'aucun concept documentaire généré');
assert.ok(stats.articleLinks > 0, 'aucun lien inféré entre articles');

const articles = nodes.filter(node => node.kind === 'article');
const documents = nodes.filter(node => node.kind === 'document');
const inferences = nodes.filter(node => node.kind === 'inference');
assert.equal(articles.length, stats.articles);
assert.equal(documents.length, stats.documents);
assert.equal(inferences.length, stats.inferences);

for (const edge of edges.filter(edge => ['article_similarity', 'inferred_from', 'maps_to_hypothesis', 'conceptual_link'].includes(edge.type))) {
  assert.equal(edge.status, 'INFERENCE', `${edge.type} doit rester une inférence`);
}

const publicGraph = JSON.stringify({nodes, edges});
assert.ok(!publicGraph.includes('sourcePath'), 'un chemin local ne doit pas être exposé dans le graphe');
assert.ok(!publicGraph.includes('passages'), 'les passages locaux ne doivent pas être exposés dans le graphe');

const article = articles.find(node => node.doi) || articles[0];
const detail = describeKnowledgeLibraryItem(getKnowledgeLibraryItem(article.id));
assert.equal(detail.synthesis.status, 'PARTIAL', 'une identité bibliographique ne valide pas le contenu');
assert.ok(detail.actions.conversation_url.startsWith('/brain/these?topic='), 'discussion contextualisée absente');
assert.ok(!Object.hasOwn(detail, 'passages'), 'les passages ne doivent pas sortir par la fiche distante');
if (detail.actions.external_url) assert.match(detail.actions.external_url, /^https?:\/\//, 'lien externe non sûr');

console.log('knowledge library contract: OK');
