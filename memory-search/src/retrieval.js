'use strict';
// Dependency-free BM25 + cosine + reciprocal rank fusion.
const STOP = new Set('a an the and or but for from of to in on at it is was were be been am are with by about that this these those my me i we our how what when where did do does have has had can could would should into after before than then if as so very some through who which'.split(' '));
function tokenize(text) {
  return (String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((t) => !STOP.has(t));
}
function eligible(chunks, filter = {}) {
  return chunks.filter((d) => (!filter.section || d.section === filter.section)
    && (!filter.from || d.date >= filter.from) && (!filter.to || d.date <= filter.to));
}
function bm25Search(chunks, query, limit = 50) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length || !chunks.length) return [];
  const parsed = chunks.map((c) => {
    const words = tokenize(c.text);
    const tf = new Map();
    for (const word of words) tf.set(word, (tf.get(word) || 0) + 1);
    return { chunk: c, tf, length: words.length };
  });
  const avgdl = parsed.reduce((s, row) => s + row.length, 0) / parsed.length || 1;
  const df = new Map(terms.map((term) => [term, parsed.filter((row) => row.tf.has(term)).length]));
  const k1 = 1.5;
  const b = 0.75;
  return parsed.map((row) => {
    let score = 0;
    for (const term of terms) {
      const count = row.tf.get(term) || 0;
      if (!count) continue;
      const freq = df.get(term);
      const idf = Math.log(1 + (parsed.length - freq + 0.5) / (freq + 0.5));
      score += idf * (count * (k1 + 1)) / (count + k1 * (1 - b + b * row.length / avgdl));
    }
    return { chunk: row.chunk, score };
  }).filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) throw new Error('Embedding dimensions do not match');
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
function denseSearch(chunks, vectors, queryVector, limit = 50) {
  return chunks.map((chunk) => {
    const vector = vectors.get(chunk.id);
    if (!vector) throw new Error(`Missing vector for ${chunk.id}: rebuild the index`);
    return { chunk, score: cosine(vector, queryVector) };
  }).sort((a, b) => b.score - a.score).slice(0, limit);
}
function reciprocalRankFusion(rankedLists, limit = 50, rankConstant = 60) {
  const combined = new Map();
  for (const hits of rankedLists) {
    hits.forEach((hit, index) => {
      const old = combined.get(hit.chunk.id) || { chunk: hit.chunk, score: 0 };
      old.score += 1 / (rankConstant + index + 1);
      combined.set(hit.chunk.id, old);
    });
  }
  return [...combined.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
function collapseSources(hits, limit = 5) {
  const output = [];
  const seen = new Set();
  for (const hit of hits) {
    if (seen.has(hit.chunk.sourceRef)) continue;
    const d = hit.chunk;
    seen.add(d.sourceRef);
    output.push({
      source_ref: d.sourceRef, source_type: d.sourceType, source_id: d.sourceId,
      section: d.section, date: d.date, title: d.title,
      excerpt: d.text.length > 320 ? `${d.text.slice(0, 317)}...` : d.text,
      score: Number(hit.score.toFixed(6)),
    });
    if (output.length >= limit) break;
  }
  return output;
}
module.exports = { tokenize, eligible, bm25Search, cosine, denseSearch, reciprocalRankFusion, collapseSources };
