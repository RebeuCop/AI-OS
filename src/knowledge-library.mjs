import fs from 'node:fs';
import path from 'node:path';

const INDEX_DEFINITIONS = [
  {
    category: 'article',
    manifest: 'Z:\\AIOS\\07_MEMOIRE\\RAG\\verified-scientific-index.manifest.json',
    index: 'Z:\\AIOS\\07_MEMOIRE\\RAG\\verified-scientific-index.jsonl'
  },
  {
    category: 'document',
    manifest: 'Z:\\AIOS\\07_MEMOIRE\\RAG\\pilot-provenance-index.manifest.json',
    index: 'Z:\\AIOS\\07_MEMOIRE\\RAG\\pilot-provenance-index.jsonl'
  }
];

const HYPOTHESES = {
  h1: {
    node: 'hypothesis:h1',
    label: 'H1 · Écart au script et détournements d’usage',
    terms: ['script', 'affordance', 'appropriation', 'usage', 'use ', 'misuse', 'domestication', 'non-use', 'refusal', 'assistant', 'substitute']
  },
  h2: {
    node: 'hypothesis:h2',
    label: 'H2 · Régulations privées et absence de norme partagée',
    terms: ['regulation', 'rule', 'norm', 'policy', 'guidance', 'institution', 'collective', 'team', 'coordination', 'school council']
  },
  h3: {
    node: 'hypothesis:h3',
    label: 'H3 · Différenciation sociale de l’appropriation',
    terms: ['inequal', 'socioeconomic', 'family', 'parent', 'cultural capital', 'homework', 'school support', 'parental mediation', 'digital divide', 'social class']
  },
  h4: {
    node: 'hypothesis:h4',
    label: 'H4 · Frontière école-famille et légitimité éducative',
    terms: ['school-family', 'school family', 'coeducation', 'educational legitimacy', 'boundary', 'educational role', 'parent-teacher', 'homework', 'family-school relationship']
  }
};

const CONCEPT_DICTIONARY = [
  {id:'concept:trust',label:'Confiance et calibration',terms:['trust','trustworthiness','confidence']},
  {id:'concept:truth',label:'Vérité et autorité épistémique',terms:['truth','veracity','epistemic','authority']},
  {id:'concept:hallucination',label:'Hallucinations et vérification',terms:['hallucination','misinformation','fact-check','factuality']},
  {id:'concept:ai-literacy',label:'Littératie IA',terms:['ai literacy','artificial intelligence literacy','digital competenc']},
  {id:'concept:dependency',label:'Dépendance à l’IA',terms:['dependency','dependence','deskilling']},
  {id:'concept:domestication',label:'Domestication et appropriation',terms:['domestication','appropriation','adoption']},
  {id:'concept:script',label:'Script technique et détournement',terms:['technical script','scripted use','script','misuse']},
  {id:'concept:affordance',label:'Affordance relationnelle',terms:['affordance','affordances']},
  {id:'concept:digital-socialization',label:'Socialisation numérique',terms:['digital socialization','digital socialisation','youth digital practice']},
  {id:'concept:parental-mediation',label:'Médiation parentale',terms:['parental mediation','family mediation','parental guidance']},
  {id:'concept:school-family',label:'Relations école-familles',terms:['school-family','family-school','parent-teacher','coeducation']},
  {id:'concept:educational-legitimacy',label:'Légitimité éducative',terms:['educational legitimacy','educational role','division of educational labor']},
  {id:'concept:feedback',label:'Feedback automatisé',terms:['automated feedback','digital feedback','feedback']},
  {id:'concept:digital-divide',label:'Fractures et inégalités numériques',terms:['digital divide','inequal','access gap']},
  {id:'concept:ethics-care',label:'Éthique, care et responsabilité',terms:['ethics of care','ethic','responsibility']},
  {id:'concept:data-diversity',label:'Diversité des données',terms:['data diversity','dataset diversity','indigenous knowledge']},
  {id:'concept:teacher-education',label:'Formation des enseignants',terms:['teacher education','pre-service teacher','teacher training']},
  {id:'concept:professionalism-library',label:'Professionnalité et division du travail',terms:['professionalism','professional competence','division of labor','professional identity']}
];

let cache = null;

function normalize(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function cleanFileTitle(sourcePath) {
  const extension = path.extname(sourcePath);
  return path.basename(sourcePath, extension).replaceAll('__', ': ').replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
}

function short(value, length = 74) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function citationFor(item) {
  const metadata = item.metadata || {};
  const authors = Array.isArray(metadata.authors) && metadata.authors.length ? metadata.authors.join(', ') : '';
  return [authors, metadata.year ? `(${metadata.year})` : '', item.title, metadata.container_title].filter(Boolean).join(' · ');
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0; let aa = 0; let bb = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index]; aa += a[index] * a[index]; bb += b[index] * b[index];
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

function matchTerms(text, terms) {
  const normalized = normalize(text);
  return terms.filter(term => normalized.includes(normalize(term)));
}

function inferHypotheses(item) {
  const structural = /projet these|protocole enquete/i.test(normalize(item.title));
  if (structural) {
    return Object.entries(HYPOTHESES).map(([id, hypothesis]) => ({
      id,
      node: hypothesis.node,
      score: 1,
      reason: 'Document structurant du projet ou du protocole : classement transversal à contrôler manuellement.'
    }));
  }
  const ranked = Object.entries(HYPOTHESES)
    .map(([id, hypothesis]) => {
      const matches = matchTerms(`${item.title}\n${item.scanText}`, hypothesis.terms);
      return {id,node:hypothesis.node,score:matches.length,reason:matches.length ? `Indices textuels repérés : ${matches.slice(0, 5).join(', ')}.` : ''};
    })
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return ranked.slice(0, Math.min(2, ranked.length));
}

function loadIndex(definition) {
  const manifest = JSON.parse(fs.readFileSync(definition.manifest, 'utf8'));
  const byDocument = new Map(manifest.documents.map(document => [document.document_id, {
    documentId: document.document_id,
    nodeId: `${definition.category}:${document.document_id}`,
    category: definition.category,
    sourcePath: document.source_path,
    authorizedRoot: manifest.authorized_corpus,
    sha256: document.sha256,
    title: cleanFileTitle(document.source_path),
    metadata: {},
    passages: [],
    scanText: '',
    embedding: null,
    sourceIdentityStatus: definition.category === 'article' ? 'VERIFIED' : 'UNVERIFIED',
    contentStatus: manifest.default_status || 'UNVERIFIED',
    documentRole: manifest.document_role
  }]));
  const lines = fs.readFileSync(definition.index, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const item = byDocument.get(row.document_id);
    if (!item) continue;
    if (row.bibliographic_metadata && !Object.keys(item.metadata).length) {
      item.metadata = row.bibliographic_metadata;
      item.title = row.bibliographic_metadata.title || item.title;
    }
    if (!item.embedding && Array.isArray(row.embedding)) item.embedding = row.embedding;
    const passage = String(row.passage || '').replace(/\s+/g, ' ').trim();
    if (definition.category === 'article' && passage && item.passages.length < 8) {
      item.passages.push({
        page: row.locator?.page || null,
        fragment: row.locator?.fragment || null,
        passage: passage.slice(0, 1800),
        passageSha256: row.passage_sha256 || '',
        status: row.status || 'UNVERIFIED'
      });
    }
    if (passage && item.scanText.length < 180000) item.scanText += `\n${passage.slice(0, 2200)}`;
  }
  return [...byDocument.values()];
}

function buildLibrary() {
  if (cache) return cache;
  const items = INDEX_DEFINITIONS.flatMap(loadIndex);
  const articles = items.filter(item => item.category === 'article');
  const documents = items.filter(item => item.category === 'document');
  const nodes = [];
  const edges = [];
  const itemByNode = new Map();
  const conceptIds = new Set();
  const inferenceItems = [];

  for (const item of items) {
    item.hypotheses = inferHypotheses(item);
    item.concepts = CONCEPT_DICTIONARY
      .map(concept => ({...concept,matches:matchTerms(`${item.title}\n${item.scanText}`, concept.terms)}))
      .filter(concept => concept.matches.length);
    const primaryHypothesis = item.hypotheses[0]?.id || '';
    const metadata = item.metadata || {};
    const description = item.category === 'article'
      ? `${citationFor(item)}. Identité de source ${item.sourceIdentityStatus}; soutien des affirmations non arbitré.`
      : `Document de travail local indexé avec provenance. Statut ${item.contentStatus}; ne pas traiter comme publication scientifique.`;
    nodes.push({
      id:item.nodeId,
      label:short(item.title),
      full_label:item.title,
      group:'these',
      kind:item.category,
      active:true,
      hypothesis:primaryHypothesis,
      hypotheses:item.hypotheses.map(hypothesis => hypothesis.id),
      year:metadata.year || null,
      authors:metadata.authors || [],
      doi:metadata.doi || '',
      source_identity_status:item.sourceIdentityStatus,
      content_status:item.contentStatus,
      description
    });
    itemByNode.set(item.nodeId, item);

    for (const hypothesis of item.hypotheses) {
      const inferenceId = `inference:${item.documentId}:${hypothesis.id}`;
      const inference = {
        nodeId: inferenceId,
        category: 'inference',
        title: `${hypothesis.id.toUpperCase()} · ${short(item.title, 52)}`,
        sourceNodeId: item.nodeId,
        hypothesis: hypothesis.id,
        hypothesisNodeId: hypothesis.node,
        reason: hypothesis.reason,
        status: 'INFERENCE'
      };
      inferenceItems.push(inference);
      itemByNode.set(inferenceId, inference);
      nodes.push({id:inferenceId,label:inference.title,full_label:inference.title,group:'these',kind:'inference',active:true,hypothesis:hypothesis.id,status:'INFERENCE',description:`Rapprochement automatique vers ${HYPOTHESES[hypothesis.id].label}. ${hypothesis.reason}`});
      edges.push({source:item.nodeId,target:inferenceId,type:'inferred_from',status:'INFERENCE',reason:hypothesis.reason});
      edges.push({source:inferenceId,target:hypothesis.node,type:'maps_to_hypothesis',status:'INFERENCE',reason:`Classement proposé dans ${HYPOTHESES[hypothesis.id].label}.`});
    }

    for (const concept of item.concepts) {
      if (!conceptIds.has(concept.id)) {
        conceptIds.add(concept.id);
        nodes.push({id:concept.id,label:concept.label,group:'these',kind:'concept',active:true,description:`Concept de classement documentaire fondé sur des indices textuels transparents.`});
      }
      edges.push({source:item.nodeId,target:concept.id,type:'conceptual_link',status:'INFERENCE',reason:`Indices textuels : ${concept.matches.slice(0, 5).join(', ')}.`});
    }
  }

  const similarityPairs = new Set();
  for (const article of articles) {
    const nearest = articles
      .filter(candidate => candidate !== article)
      .map(candidate => ({candidate,score:cosine(article.embedding,candidate.embedding)}))
      .filter(result => Number.isFinite(result.score) && result.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    for (const result of nearest) {
      const ids = [article.nodeId, result.candidate.nodeId].sort();
      const key = ids.join('|');
      if (similarityPairs.has(key)) continue;
      similarityPairs.add(key);
      edges.push({
        source:ids[0],
        target:ids[1],
        type:'article_similarity',
        status:'INFERENCE',
        score:Number(result.score.toFixed(3)),
        reason:`Proximité sémantique de l’index local : ${result.score.toFixed(3)}. Un score de similarité n’est jamais une preuve.`
      });
    }
  }

  const doiArticles = articles.filter(article => article.metadata?.doi);
  for (const document of documents) {
    const normalizedText = normalize(document.scanText);
    for (const article of doiArticles) {
      if (!normalizedText.includes(normalize(article.metadata.doi))) continue;
      edges.push({source:document.nodeId,target:article.nodeId,type:'cites_document',status:'PARTIAL',reason:`Le DOI ${article.metadata.doi} est repéré dans le document de travail; le contexte de citation reste à contrôler.`});
    }
  }

  cache = {
    nodes,
    edges,
    items,
    itemByNode,
    stats: {
      articles: articles.length,
      documents: documents.length,
      inferences: inferenceItems.length,
      concepts: conceptIds.size,
      articleLinks: [...similarityPairs].length,
      passages: items.reduce((sum, item) => sum + item.passages.length, 0)
    }
  };
  return cache;
}

export function extendKnowledgeLibrary(nodes, edges) {
  const library = buildLibrary();
  const existingNodes = new Set(nodes.map(node => node.id));
  for (const node of library.nodes) if (!existingNodes.has(node.id)) nodes.push(node);
  const existingEdges = new Set(edges.map(edge => `${edge.source}|${edge.target}|${edge.type}`));
  for (const edge of library.edges) {
    const key = `${edge.source}|${edge.target}|${edge.type}`;
    if (!existingEdges.has(key)) edges.push(edge);
  }
  return library.stats;
}

export function getKnowledgeLibraryItem(nodeId) {
  return buildLibrary().itemByNode.get(nodeId) || null;
}

export function getKnowledgeLibraryStats() {
  return buildLibrary().stats;
}

export function describeKnowledgeLibraryItem(item) {
  if (!item) return null;
  if (item.category === 'inference') {
    return {
      synthesis: {
        status: 'INFERENCE',
        summary: item.reason,
        thesis_link: `Cette sphère rend visible un classement proposé vers ${HYPOTHESES[item.hypothesis].label}. Elle peut être acceptée, corrigée ou supprimée après lecture des passages.`,
        caution: 'Inférence de classement automatique : elle ne démontre aucun lien théorique ni empirique.'
      },
      sources: [],
      passages: [],
      actions: {conversation_url:`/brain/these?topic=${encodeURIComponent(item.title)}&source=${encodeURIComponent(item.sourceNodeId)}`}
    };
  }
  const metadata = item.metadata || {};
  const sourceType = item.category === 'article' ? 'Article scientifique indexé' : 'Document de travail local';
  const summary = item.category === 'article'
    ? `${citationFor(item) || item.title}. Cette entrée relie l’identité bibliographique vérifiée de l’article aux concepts et hypothèses proposés par AIOS.`
    : `${item.title}. Ce document de travail est classé localement, mais son contenu n’est pas exposé dans l’interface distante.`;
  const hypothesisText = item.hypotheses.length
    ? item.hypotheses.map(hypothesis => `${hypothesis.id.toUpperCase()} (${hypothesis.reason})`).join(' ')
    : 'Aucune hypothèse n’est attribuée automatiquement à ce document.';
  return {
    synthesis: {
      status: item.category === 'article' ? 'PARTIAL' : 'UNVERIFIED',
      summary,
      thesis_link: hypothesisText,
      caution: item.category === 'article'
        ? 'L’identité bibliographique est vérifiée dans l’index. Les passages et leurs liens avec les hypothèses restent à arbitrer avant toute affirmation VERIFIED.'
        : 'Document de travail : il peut guider la réflexion, mais ne constitue pas une source scientifique.'
    },
    sources: [{
      type: sourceType,
      citation: citationFor(item) || item.title,
      locator: item.category === 'article' ? `Corpus scientifique vérifié · ${path.basename(item.sourcePath)}` : `Document de travail local · ${path.basename(item.sourcePath)}`,
      passage: metadata.doi ? `DOI : ${metadata.doi} · identité de source ${item.sourceIdentityStatus}` : `SHA-256 : ${item.sha256}`,
      status: item.category === 'article' ? 'PARTIAL' : 'UNVERIFIED'
    }],
    actions: {
      external_url: metadata.url || (metadata.doi ? `https://doi.org/${metadata.doi}` : ''),
      conversation_url: `/brain/these?topic=${encodeURIComponent(item.title)}&source=${encodeURIComponent(item.nodeId)}`
    }
  };
}
