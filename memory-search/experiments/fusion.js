'use strict';
// Experimental fusion strategies. These do NOT replace src/retrieval.js; the production
// hybrid mode still uses reciprocalRankFusion([lexical, semantic], 75) with k = 60.

// Weighted RRF: score(d) = sum_i w_i / (k + rank_i(d)). With weights [1, 1] and k = 60 this
// is identical to src/retrieval.js reciprocalRankFusion. `depths` optionally truncates each
// list before fusion (e.g. only trust the BM25 top 5).
function weightedRRF(rankedLists, { weights, k = 60, depths = [], limit = 75 } = {}) {
  const w = weights || rankedLists.map(() => 1);
  const combined = new Map();
  rankedLists.forEach((hits, li) => {
    const depth = depths[li] ?? hits.length;
    hits.slice(0, depth).forEach((hit, index) => {
      const old = combined.get(hit.chunk.id) || { chunk: hit.chunk, score: 0 };
      old.score += w[li] / (k + index + 1);
      combined.set(hit.chunk.id, old);
    });
  });
  return [...combined.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

// Convex combination of per-query min-max normalised raw scores. Chunks a list does not
// return (BM25 score 0) contribute 0 from that list.
function convexCombination(lexical, semantic, { alpha, limit = 75 }) {
  const norm = (hits) => {
    if (!hits.length) return new Map();
    const scores = hits.map((h) => h.score);
    const lo = Math.min(...scores), hi = Math.max(...scores);
    return new Map(hits.map((h) => [h.chunk.id, hi > lo ? (h.score - lo) / (hi - lo) : 1]));
  };
  const nl = norm(lexical), ns = norm(semantic);
  const chunks = new Map([...semantic, ...lexical].map((h) => [h.chunk.id, h.chunk]));
  return [...chunks.values()].map((chunk) => ({
    chunk, score: alpha * (nl.get(chunk.id) || 0) + (1 - alpha) * (ns.get(chunk.id) || 0),
  })).sort((a, b) => b.score - a.score).slice(0, limit);
}

module.exports = { weightedRRF, convexCombination };
