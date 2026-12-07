'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { INDEX_VERSION } = require('./corpus');
const CACHE_DIR = path.join(__dirname, '..', '.cache');
const INDEX_FILE = path.join(CACHE_DIR, 'index.json');

async function buildEmbeddingIndex(chunks, sourceHash, embedder, { batchSize = 12, outFile = INDEX_FILE } = {}) {
  const items = [];
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const vectors = await embedder.embed(batch.map((c) => c.text));
    if (vectors.length !== batch.length) throw new Error('Embedding batch did not return a vector for each chunk');
    batch.forEach((chunk, n) => items.push({ id: chunk.id, vector: vectors[n] }));
  }
  const index = { version: INDEX_VERSION, model: embedder.model, sourceHash, builtAt: new Date().toISOString(), items };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = `${outFile}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(index));
    fs.renameSync(tmp, outFile);
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore cleanup failure */ }
    throw error;
  }
  return index;
}
function loadEmbeddingIndex(chunks, sourceHash, embedder, indexFile = INDEX_FILE) {
  if (!fs.existsSync(indexFile)) throw Object.assign(new Error('Semantic index not found. Run npm run search:index first.'), { status: 503 });
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  if (index.version !== INDEX_VERSION || index.model !== embedder.model || index.sourceHash !== sourceHash) {
    throw Object.assign(new Error('Semantic index is stale or uses a different embedding model. Run npm run search:index.'), { status: 503 });
  }
  if (!Array.isArray(index.items) || index.items.length !== chunks.length) {
    throw Object.assign(new Error('Semantic index is incomplete. Rebuild it.'), { status: 503 });
  }
  const vectors = new Map(index.items.map((item) => [item.id, item.vector]));
  return { index, vectors };
}
module.exports = { INDEX_FILE, buildEmbeddingIndex, loadEmbeddingIndex };
