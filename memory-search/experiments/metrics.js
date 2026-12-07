'use strict';
// Rank metrics over a list of returned source IDs (already deduplicated by source).
// Binary relevance. All metrics are undefined for queries with no relevant documents;
// callers must handle those (no-answer) queries separately.

function recallAt(returned, relevant, k) {
  const rel = new Set(relevant);
  if (!rel.size) return null;
  return returned.slice(0, k).filter((id) => rel.has(id)).length / rel.size;
}

function reciprocalRankAt(returned, relevant, k) {
  const rel = new Set(relevant);
  if (!rel.size) return null;
  const i = returned.slice(0, k).findIndex((id) => rel.has(id));
  return i < 0 ? 0 : 1 / (i + 1);
}

function ndcgAt(returned, relevant, k) {
  const rel = new Set(relevant);
  if (!rel.size) return null;
  let dcg = 0;
  returned.slice(0, k).forEach((id, i) => { if (rel.has(id)) dcg += 1 / Math.log2(i + 2); });
  let idcg = 0;
  for (let i = 0; i < Math.min(rel.size, k); i++) idcg += 1 / Math.log2(i + 2);
  return dcg / idcg;
}

function scoreQuery(returned, relevant) {
  return {
    recall_at_1: recallAt(returned, relevant, 1),
    recall_at_5: recallAt(returned, relevant, 5),
    mrr_at_5: reciprocalRankAt(returned, relevant, 5),
    ndcg_at_5: ndcgAt(returned, relevant, 5),
  };
}

const METRICS = ['recall_at_1', 'recall_at_5', 'mrr_at_5', 'ndcg_at_5'];

function meanMetrics(rows) {
  const scored = rows.filter((r) => r.metrics && r.metrics.ndcg_at_5 !== null);
  const out = { n: scored.length };
  for (const m of METRICS) {
    out[m] = scored.length ? round(scored.reduce((s, r) => s + r.metrics[m], 0) / scored.length) : null;
  }
  return out;
}

function round(x, digits = 4) { return Number(x.toFixed(digits)); }

module.exports = { recallAt, reciprocalRankAt, ndcgAt, scoreQuery, meanMetrics, METRICS, round };
