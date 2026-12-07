'use strict';
const { loadRecords, makeChunks, fingerprint } = require('./corpus');
const { createEmbedder } = require('./ollama');
const { INDEX_FILE, loadEmbeddingIndex } = require('./index-store');
const { eligible, bm25Search, denseSearch, reciprocalRankFusion, collapseSources } = require('./retrieval');

function createSearchService({ records = loadRecords(), embedder = createEmbedder(), indexFile = INDEX_FILE, corpus = 'synthetic-demo' } = {}) {
  const chunks = makeChunks(records);
  const sourceHash = fingerprint(chunks);
  function indexStatus() {
    try {
      const { index } = loadEmbeddingIndex(chunks, sourceHash, embedder, indexFile);
      return { ready: true, builtAt: index.builtAt, model: index.model };
    } catch (err) { return { ready: false, reason: err.message, model: embedder.model }; }
  }
  async function search({ query, mode = 'keyword', section = '', from = '', to = '', k = 5 }) {
    if (!['keyword', 'semantic', 'hybrid'].includes(mode)) throw Object.assign(new Error('mode must be keyword, semantic or hybrid'), { status: 400 });
    if (typeof query !== 'string' || !query.trim() || query.length > 300) throw Object.assign(new Error('Query must contain 1–300 characters'), { status: 400 });
    if (!Number.isInteger(k) || k < 1 || k > 20) throw Object.assign(new Error('k must be between 1 and 20'), { status: 400 });
    if (section && !new Set(records.map((r) => r.section)).has(section)) throw Object.assign(new Error('Unknown section'), { status: 400 });
    if ([from, to].some((d) => d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) || (from && to && from > to)) throw Object.assign(new Error('Invalid date range'), { status: 400 });
    const candidates = eligible(chunks, { section, from, to });
    const lexical = mode !== 'semantic' ? bm25Search(candidates, query, 75) : [];
    let hits = lexical;
    if (mode !== 'keyword' && candidates.length) {
      const { vectors } = loadEmbeddingIndex(chunks, sourceHash, embedder, indexFile);
      const [queryVector] = await embedder.embed([query]);
      const semantic = denseSearch(candidates, vectors, queryVector, 75);
      hits = mode === 'semantic' ? semantic : reciprocalRankFusion([lexical, semantic], 75);
    }
    return { query, mode, total_sources: new Set(candidates.map((c) => c.sourceRef)).size,
      results: collapseSources(hits, k),
      metadata: { corpus, model: mode === 'keyword' ? null : embedder.model, generated_answer: false } };
  }
  return { search, indexStatus, records, chunks, sourceHash, embedder, corpus, indexFile };
}
module.exports = { createSearchService };
