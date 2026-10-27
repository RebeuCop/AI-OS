import fs from 'node:fs';

const DEFAULT_INDEXES = ['Z:\\AIOS\\07_MEMOIRE\\RAG\\pilot-provenance-index.jsonl', 'Z:\\AIOS\\07_MEMOIRE\\RAG\\verified-scientific-index.jsonl', 'Z:\\AIOS\\07_MEMOIRE\\RAG\\live-library-index.jsonl'];
let cache = {signature: '', records: []};

function loadIndexes(indexPaths) {
  const available = indexPaths.filter(indexPath => fs.existsSync(indexPath));
  const signature = available.map(indexPath => `${indexPath}:${fs.statSync(indexPath).mtimeMs}`).join('|');
  if (cache.signature === signature) return cache.records;
  const records = [];
  const seen = new Set();
  for (const indexPath of available) {
    for (const line of fs.readFileSync(indexPath, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const record = JSON.parse(line);
      if (record.document_role === 'historical') continue;
      const fallback = `${String(record.source_path || '').toLowerCase()}|${JSON.stringify(record.locator || {})}|${String(record.passage || '')}`;
      const key = record.document_sha256 && record.passage_sha256
        ? `${record.document_sha256}|${record.passage_sha256}`
        : (record.chunk_id || fallback);
      if (seen.has(key)) continue;
      seen.add(key);
      records.push(record);
    }
  }
  cache = {signature, records};
  return records;
}

function ollamaBase(endpoint) {
  return String(endpoint || 'http://127.0.0.1:11434').replace(/\/api\/(chat|generate|embed)\/?$/, '');
}

function cosine(left, right) {
  let numerator = 0; let leftNorm = 0; let rightNorm = 0;
  const length = Math.min(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    numerator += left[i] * right[i]; leftNorm += left[i] * left[i]; rightNorm += right[i] * right[i];
  }
  return leftNorm && rightNorm ? numerator / Math.sqrt(leftNorm * rightNorm) : 0;
}

function lexicalScore(query, passage) {
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const terms = [...new Set(normalize(query).split(/[^a-z0-9]+/).filter(term => term.length > 3))];
  if (!terms.length) return 0;
  const haystack = normalize(passage);
  return terms.filter(term => haystack.includes(term)).length / terms.length;
}

async function queryEmbedding(query, endpoint, model) {
  const response = await fetch(`${ollamaBase(endpoint)}/api/embed`, {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({model, input: [query], truncate: true})
  });
  if (!response.ok) throw new Error(`embedding HTTP ${response.status}`);
  const body = await response.json();
  if (!Array.isArray(body.embeddings?.[0])) throw new Error('embedding absent');
  return body.embeddings[0];
}

export async function retrievePassages(query, options = {}) {
  const configured = options.indexPaths || (options.indexPath ? [options.indexPath] : String(process.env.AIOS_RAG_INDEXES || process.env.AIOS_RAG_INDEX || '').split(';').filter(Boolean));
  const indexPaths = configured.length ? configured : DEFAULT_INDEXES;
  const limit = Math.max(1, Math.min(Number(options.limit || 5), 40));
  const model = options.model || 'nomic-embed-text:latest';
  const sourcePaths = new Set((Array.isArray(options.sourcePaths) ? options.sourcePaths : []).map(value => String(value).replace(/\\/g, '/').toLowerCase()));
  const documentIds = new Set((Array.isArray(options.documentIds) ? options.documentIds : []).map(value => String(value).toLowerCase()));
  const records = loadIndexes(indexPaths).filter(record => {
    if (!sourcePaths.size && !documentIds.size) return true;
    const source = String(record.source_path || '').replace(/\\/g, '/').toLowerCase();
    const documentId = String(record.document_id || '').toLowerCase();
    return sourcePaths.has(source) || documentIds.has(documentId);
  });
  let ranked;
  let method = 'semantic';
  try {
    const vector = await queryEmbedding(query, options.endpoint, model);
    ranked = records.filter(record => Array.isArray(record.embedding)).map(record => ({record, score: cosine(vector, record.embedding)}));
  } catch {
    method = 'lexical_fallback';
    ranked = records.map(record => ({record, score: lexicalScore(query, record.passage)}));
  }
  ranked.sort((left, right) => right.score - left.score);
  const results = ranked.slice(0, limit).map(({record, score}) => ({
    chunk_id: record.chunk_id,
    document_id: record.document_id,
    source_path: record.source_path,
    document_sha256: record.document_sha256,
    document_role: record.document_role || 'working_document',
    source_identity_status: record.source_identity_status || 'UNVERIFIED',
    bibliographic_metadata: record.bibliographic_metadata || {},
    locator: record.locator,
    passage: record.passage,
    passage_sha256: record.passage_sha256,
    score: Number(score.toFixed(6)),
    status: 'UNVERIFIED'
  }));
  return {operation: 'retrieve', method, status: 'UNVERIFIED', retrieval_is_evidence: false, results, warnings: ['Identité de source et soutien d’une affirmation sont deux contrôles distincts.', 'Pertinence seulement ; vérification documentaire obligatoire.']};
}

export function listPassagesForSource(sourcePath, options = {}) {
  const configured = options.indexPaths || (options.indexPath ? [options.indexPath] : String(process.env.AIOS_RAG_INDEXES || process.env.AIOS_RAG_INDEX || '').split(';').filter(Boolean));
  const indexPaths = configured.length ? configured : DEFAULT_INDEXES;
  const expected = String(sourcePath || '').replace(/\\/g, '/').toLowerCase();
  if (!expected) return [];
  return loadIndexes(indexPaths)
    .filter(record => String(record.source_path || '').replace(/\\/g, '/').toLowerCase() === expected)
    .map(record => ({
      chunk_id: record.chunk_id,
      document_id: record.document_id,
      source_path: record.source_path,
      document_sha256: record.document_sha256,
      document_role: record.document_role || 'source',
      source_identity_status: record.source_identity_status || 'UNVERIFIED',
      bibliographic_metadata: record.bibliographic_metadata || {},
      locator: record.locator || {},
      passage: String(record.passage || '').trim(),
      passage_sha256: record.passage_sha256
    }))
    .filter(record => record.passage)
    .sort((left, right) => Number(left.locator?.page || 0) - Number(right.locator?.page || 0) || String(left.chunk_id || '').localeCompare(String(right.chunk_id || '')));
}

export function ragContext(retrieval) {
  if (!retrieval?.results?.length) return '\nAucun passage local retrouvé.';
  const passages = retrieval.results.map((item, index) => {
    const metadata = item.bibliographic_metadata || {};
    const identity = item.source_identity_status || 'UNVERIFIED';
    return `\n[RAG-${index + 1}] ${item.chunk_id}\nDocument : ${item.source_path}\nRôle documentaire : ${item.document_role || 'working_document'}\nIdentité de la source : ${identity}\nTitre vérifié : ${metadata.title || 'non disponible'}\nAuteur(s) vérifié(s) : ${Array.isArray(metadata.authors) ? metadata.authors.join(', ') : 'non disponible'}\nDOI vérifié : ${metadata.doi || 'non disponible'}\nSHA-256 document : ${item.document_sha256}\nRepère : ${JSON.stringify(item.locator)}\nSHA-256 passage : ${item.passage_sha256}\nStatut du soutien de l’affirmation : UNVERIFIED\nPassage exact :\n${item.passage}`;
  }).join('\n');
  return `\n\nPASSAGES RAG LOCAUX. Une identité bibliographique VERIFIED ne valide pas automatiquement le soutien d’une affirmation. La similarité ne constitue pas une preuve.${passages}`;
}
