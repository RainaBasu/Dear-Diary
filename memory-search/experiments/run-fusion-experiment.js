#!/usr/bin/env node
'use strict';
// Fusion experiment over the synthetic demo corpus only. Never reads data/diary.db.
//   node memory-search/experiments/run-fusion-experiment.js
// Writes memory-search/benchmarks/fusion-experiment.json and FUSION-REPORT.md.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execSync } = require('node:child_process');
const { createSearchService } = require('../src/search-service');
const { loadEmbeddingIndex } = require('../src/index-store');
const { bm25Search, denseSearch, reciprocalRankFusion, collapseSources, tokenize } = require('../src/retrieval');
const { weightedRRF, convexCombination } = require('./fusion');
const { scoreQuery, meanMetrics, METRICS, round } = require('./metrics');
const { assignSplits } = require('./split');

const ROOT = path.join(__dirname, '..');
const QUERIES_FILE = path.join(__dirname, 'queries-v2.json');
const OUT_DIR = path.join(ROOT, 'benchmarks');
const LIST_DEPTH = 75; // same candidate depth as src/search-service.js
const K = 5;
const SEED = 20261203;
const BOOTSTRAP_SAMPLES = 10000;

const GRID = {
  rrf_k: [1, 2, 5, 10, 20, 40, 60, 100],
  w_bm25: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
  bm25_depth: [3, 5, 10, null], // null = all BM25 hits (production behaviour)
  cc_alpha: Array.from({ length: 21 }, (_, i) => round(i * 0.05, 2)),
};

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- methods: (lexical, semantic) -> fused hits ----------
const METHODS = {
  bm25: () => ({ name: 'BM25 (baseline)', run: (lex) => lex }),
  semantic: () => ({ name: 'EmbeddingGemma cosine (baseline)', run: (_lex, sem) => sem }),
  hybrid_rrf60: () => ({ name: 'Hybrid RRF k=60, equal weights (current hybrid mode)',
    run: (lex, sem) => reciprocalRankFusion([lex, sem], LIST_DEPTH) }),
};
const wrrf = (cfg) => ({ name: `Weighted RRF k=${cfg.k}, w_bm25=${cfg.w_bm25}, w_sem=${round(1 - cfg.w_bm25, 2)}, bm25_depth=${cfg.bm25_depth ?? 'all'}`,
  config: { family: 'weighted_rrf', ...cfg },
  run: (lex, sem) => weightedRRF([lex, sem], { k: cfg.k, weights: [cfg.w_bm25, 1 - cfg.w_bm25], depths: [cfg.bm25_depth ?? undefined], limit: LIST_DEPTH }) });
const cc = (cfg) => ({ name: `Convex combination (min-max) alpha_bm25=${cfg.alpha}`,
  config: { family: 'convex_combination', ...cfg },
  run: (lex, sem) => convexCombination(lex, sem, { alpha: cfg.alpha, limit: LIST_DEPTH }) });

function evaluate(method, queries, lists) {
  return queries.map((q) => {
    const { lex, sem } = lists.get(q.id);
    const fused = method.run(lex, sem);
    const top = collapseSources(fused, K);
    const returned = top.map((r) => r.source_ref);
    return { id: q.id, category: q.category, split: q.split, query: q.query, relevant: q.relevant, returned,
      top1_score: top.length ? top[0].score : 0,
      metrics: q.relevant.length ? roundAll(scoreQuery(returned, q.relevant)) : null };
  });
}
const roundAll = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round(v)]));
const answerable = (rows) => rows.filter((r) => r.relevant.length);
const better = (a, b) => { // a strictly better than b on tune, lexicographic
  for (const m of ['ndcg_at_5', 'mrr_at_5', 'recall_at_5', 'recall_at_1']) if (a[m] !== b[m]) return a[m] > b[m];
  return false;
};

function pairedBootstrap(rowsA, rowsB, metric, rand) {
  const a = answerable(rowsA).map((r) => r.metrics[metric]);
  const b = answerable(rowsB).map((r) => r.metrics[metric]);
  const d = a.map((x, i) => x - b[i]);
  const samples = [];
  for (let s = 0; s < BOOTSTRAP_SAMPLES; s++) {
    let t = 0;
    for (let i = 0; i < d.length; i++) t += d[Math.floor(rand() * d.length)];
    samples.push(t / d.length);
  }
  samples.sort((x, y) => x - y);
  return { metric, n: d.length, mean_delta: round(mean(d)),
    ci95: [round(samples[Math.floor(0.025 * BOOTSTRAP_SAMPLES)]), round(samples[Math.floor(0.975 * BOOTSTRAP_SAMPLES)])],
    wins: d.filter((x) => x > 1e-12).length, ties: d.filter((x) => Math.abs(x) <= 1e-12).length, losses: d.filter((x) => x < -1e-12).length };
}

// Abstention: choose the top-1 score threshold on the tune split (all tune queries, answerable vs
// no-relevant) maximising balanced accuracy, then apply it unchanged to held-out queries.
function abstention(tuneRows, heldRows) {
  const balAcc = (rows, th) => {
    const pos = rows.filter((r) => !r.relevant.length), neg = rows.filter((r) => r.relevant.length);
    const tpr = pos.filter((r) => r.top1_score < th).length / pos.length;
    const tnr = neg.filter((r) => r.top1_score >= th).length / neg.length;
    return { bal: (tpr + tnr) / 2, abstain_correct: pos.filter((r) => r.top1_score < th).length, negatives: pos.length,
      false_abstain: neg.filter((r) => r.top1_score < th).length, answerable: neg.length };
  };
  const cands = [...new Set(tuneRows.map((r) => r.top1_score))].sort((a, b) => a - b);
  const ths = [cands[0] - 1e-9, ...cands.map((c, i) => (i + 1 < cands.length ? (c + cands[i + 1]) / 2 : c + 1e-9))];
  let best = null;
  for (const th of ths) { const r = balAcc(tuneRows, th); if (!best || r.bal > best.r.bal) best = { th, r }; }
  const h = balAcc(heldRows, best.th);
  return { threshold: Number(best.th.toPrecision(6)), tune_balanced_accuracy: round(best.r.bal), heldout_balanced_accuracy: round(h.bal),
    heldout_correct_abstentions: `${h.abstain_correct}/${h.negatives}`, heldout_false_abstentions: `${h.false_abstain}/${h.answerable}` };
}

async function main() {
  const doc = JSON.parse(fs.readFileSync(QUERIES_FILE, 'utf8'));
  const queries = doc.queries;
  const expected = assignSplits(queries);
  for (const q of queries) if (expected.get(q.id) !== q.split) throw new Error(`Split for ${q.id} differs from the frozen rule in split.js`);

  const service = createSearchService();
  const { chunks, embedder } = service;
  const { index, vectors } = loadEmbeddingIndex(chunks, service.sourceHash, embedder);
  const qvecs = await embedder.embed(queries.map((q) => q.query));
  const lists = new Map(queries.map((q, i) => [q.id, {
    lex: bm25Search(chunks, q.query, LIST_DEPTH), sem: denseSearch(chunks, vectors, qvecs[i], LIST_DEPTH) }]));

  // ---------- 1. reproduce the three original reports ----------
  const original = queries.filter((q) => q.category === 'original');
  const baseRows = Object.fromEntries(Object.entries(METHODS).map(([key, f]) => [key, evaluate(f(), queries, lists)]));
  const reproduction = {};
  for (const [key, file] of [['bm25', 'keyword'], ['semantic', 'semantic'], ['hybrid_rrf60', 'hybrid']]) {
    const rows = baseRows[key].filter((r) => r.category === 'original');
    const p = path.join(ROOT, 'reports', `eval-${file}.json`);
    const prior = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
    const same = prior ? prior.results.every((pr) => JSON.stringify(pr.returned) === JSON.stringify(rows.find((r) => r.id === pr.id).returned)) : null;
    reproduction[key] = { prior_report: prior ? `reports/eval-${file}.json` : null, prior_recall_at_5: prior?.recall_at_5 ?? null,
      prior_mrr_at_5: prior?.mrr_at_5 ?? null, rankings_identical: same, ...meanMetrics(rows) };
  }

  // ---------- 2. per-query diagnosis of the original 15 ----------
  const rankOf = (hits, ref) => { const i = hits.findIndex((h) => h.chunk.sourceRef === ref); return i < 0 ? null : i + 1; };
  const diagnosis = original.map((q) => {
    const { lex, sem } = lists.get(q.id);
    const hyb = reciprocalRankFusion([lex, sem], LIST_DEPTH);
    const terms = [...new Set(tokenize(q.query))];
    const hybridTop = baseRows.hybrid_rrf60.find((r) => r.id === q.id).returned;
    const show = [...new Set([...hybridTop, ...q.relevant])].map((ref) => {
      const c = chunks.find((x) => x.sourceRef === ref);
      const words = new Set(tokenize(c.text));
      return { source_ref: ref, relevant: q.relevant.includes(ref), bm25_rank: rankOf(lex, ref), semantic_rank: rankOf(sem, ref),
        hybrid_rank: rankOf(hyb, ref), rrf_score: round(hyb.find((h) => h.chunk.sourceRef === ref)?.score ?? 0, 5),
        matched_query_terms: terms.filter((t) => words.has(t)) };
    });
    const outcome = (key) => baseRows[key].find((r) => r.id === q.id).metrics;
    return { id: q.id, query: q.query, relevant: q.relevant, query_terms_after_stopwords: terms,
      bm25_hits: lex.length, bm25_ndcg5: outcome('bm25').ndcg_at_5, semantic_ndcg5: outcome('semantic').ndcg_at_5,
      hybrid_ndcg5: outcome('hybrid_rrf60').ndcg_at_5, documents: show };
  });
  const N = chunks.length;
  const structural = { chunks: N, min_score_in_both_lists_k60: round(2 / (60 + N), 5), max_score_semantic_only_k60: round(1 / 61, 5),
    any_bm25_match_outranks_every_semantic_only_doc: 2 / (60 + N) > 1 / 61 };

  // ---------- 3. tune grid on the tune split ----------
  const tuneQ = queries.filter((q) => q.split === 'tune');
  const heldQ = queries.filter((q) => q.split === 'heldout');
  const grid = [];
  for (const k of GRID.rrf_k) for (const w of GRID.w_bm25) for (const d of GRID.bm25_depth) {
    const m = wrrf({ k, w_bm25: w, bm25_depth: d });
    grid.push({ ...m.config, tune: meanMetrics(evaluate(m, tuneQ, lists)) });
  }
  for (const alpha of GRID.cc_alpha) {
    const m = cc({ alpha });
    grid.push({ ...m.config, tune: meanMetrics(evaluate(m, tuneQ, lists)) });
  }
  const pick = (rows) => rows.reduce((best, r) => (!best || better(r.tune, best.tune) ? r : best), null);
  const fam = (f) => grid.filter((g) => g.family === f);
  const bestWrrf = pick(fam('weighted_rrf'));
  const bestWrrfHybrid = pick(fam('weighted_rrf').filter((g) => g.w_bm25 > 0 && g.w_bm25 < 1));
  const bestCc = pick(fam('convex_combination'));
  const bestCcHybrid = pick(fam('convex_combination').filter((g) => g.alpha > 0 && g.alpha < 1));
  const plateau = (best) => grid.filter((g) => g.family === best.family && g.tune.ndcg_at_5 === best.tune.ndcg_at_5).length;
  const toMethod = (g) => (g.family === 'weighted_rrf' ? wrrf({ k: g.k, w_bm25: g.w_bm25, bm25_depth: g.bm25_depth }) : cc({ alpha: g.alpha }));
  // The "hybrid_only" variants are reported only when the unrestricted winner is degenerate
  // (all weight on one retriever); otherwise they are the same configuration.
  const selected = { weighted_rrf_tuned: { ...bestWrrf, configs_tied_on_tune_ndcg: plateau(bestWrrf) } };
  if (bestWrrfHybrid !== bestWrrf) selected.weighted_rrf_tuned_hybrid_only = { ...bestWrrfHybrid, note: 'best config with 0 < w_bm25 < 1, i.e. both retrievers contribute' };
  selected.convex_tuned = { ...bestCc, configs_tied_on_tune_ndcg: plateau(bestCc) };
  if (bestCcHybrid !== bestCc) selected.convex_tuned_hybrid_only = { ...bestCcHybrid, note: 'best config with 0 < alpha < 1' };

  // ---------- 4. held-out evaluation (selection is frozen before this point) ----------
  const finalMethods = {
    bm25: METHODS.bm25(), semantic: METHODS.semantic(), hybrid_rrf60: METHODS.hybrid_rrf60(),
    ...Object.fromEntries(Object.entries(selected).map(([key, g]) => [key, toMethod(g)])),
  };
  const categories = [...new Set(queries.map((q) => q.category))].filter((c) => c !== 'no_relevant');
  const results = {};
  const rand = mulberry32(SEED);
  for (const [key, m] of Object.entries(finalMethods)) {
    const tuneRows = evaluate(m, tuneQ, lists), heldRows = evaluate(m, heldQ, lists), allRows = evaluate(m, queries, lists);
    results[key] = { name: m.name, config: m.config || null,
      tune: meanMetrics(tuneRows), heldout: meanMetrics(heldRows),
      heldout_by_category: Object.fromEntries(categories.map((c) => [c, meanMetrics(heldRows.filter((r) => r.category === c))])),
      original15_all_splits: meanMetrics(allRows.filter((r) => r.category === 'original')),
      all_answerable_for_reference_only: meanMetrics(allRows),
      abstention: abstention(tuneRows, heldRows),
      per_query: allRows };
  }
  const heldRowsOf = (key) => results[key].per_query.filter((r) => r.split === 'heldout');
  const vsSemantic = {};
  for (const key of Object.keys(finalMethods).filter((k) => k !== 'semantic')) {
    vsSemantic[key] = Object.fromEntries(['ndcg_at_5', 'mrr_at_5', 'recall_at_5'].map((m) => [m, pairedBootstrap(heldRowsOf(key), heldRowsOf('semantic'), m, rand)]));
  }

  // Post-hoc sensitivity on held-out (NOT used for selection): w_bm25 sweep at k=60 and at the tuned k.
  const sensitivity = {};
  for (const k of [...new Set([60, bestWrrfHybrid.k])]) {
    sensitivity[`k=${k}`] = GRID.w_bm25.map((w) => ({ w_bm25: w,
      tune_ndcg_at_5: grid.find((g) => g.family === 'weighted_rrf' && g.k === k && g.w_bm25 === w && g.bm25_depth === null).tune.ndcg_at_5,
      heldout_ndcg_at_5: meanMetrics(evaluate(wrrf({ k, w_bm25: w, bm25_depth: null }), heldQ, lists)).ndcg_at_5 }));
  }

  // ---------- recommendation rule (decided before looking at held-out numbers) ----------
  // Prefer the simplest method unless a more complex one beats it on held-out nDCG@5 with a
  // paired-bootstrap 95% CI entirely above zero. Order of simplicity: semantic < hybrid.
  const contenders = Object.keys(finalMethods).filter((k) => !['bm25', 'semantic'].includes(k));
  const winners = contenders.filter((k) => vsSemantic[k].ndcg_at_5.ci95[0] > 0)
    .sort((a, b) => results[b].heldout.ndcg_at_5 - results[a].heldout.ndcg_at_5);
  const recommendation = winners.length
    ? { method: winners[0], reason: `Held-out nDCG@5 improvement over semantic has a 95% CI above zero (${JSON.stringify(vsSemantic[winners[0]].ndcg_at_5.ci95)}).` }
    : { method: 'semantic', reason: 'No fusion variant beats semantic-only retrieval on held-out nDCG@5 with a 95% paired-bootstrap CI above zero, so the simpler method is preferred.' };

  let gitCommit = null;
  try { gitCommit = execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a repo */ }
  let modelDigest = null;
  try {
    const tags = await (await fetch(`${process.env.OLLAMA_URL || 'http://127.0.0.1:11434'}/api/tags`)).json();
    modelDigest = tags.models.find((m) => m.name.split(':')[0] === embedder.model.split(':')[0])?.digest || null;
  } catch { /* optional */ }

  const out = {
    experiment: 'memory-atelier-fusion-v1',
    generated_at: new Date().toISOString(),
    reproducibility: {
      command: 'node memory-search/experiments/run-fusion-experiment.js',
      git_commit: gitCommit, node: process.version, embed_model: embedder.model, embed_model_digest: modelDigest,
      index_built_at: index.builtAt, corpus_source_hash: service.sourceHash, corpus_records: service.records.length, chunks: N,
      queries_file: 'memory-search/experiments/queries-v2.json', queries_sha256: sha(fs.readFileSync(QUERIES_FILE)),
      query_vectors_sha256: sha(JSON.stringify(qvecs.map((v) => v.map((x) => Number(x.toFixed(6)))))),
      candidate_depth: LIST_DEPTH, cutoff_k: K, bootstrap: { samples: BOOTSTRAP_SAMPLES, seed: SEED }, grid: GRID,
      selection_rule: 'Maximise tune-split mean nDCG@5; ties broken by MRR@5, Recall@5, Recall@1, then first in grid order (k ascending, w_bm25 ascending, bm25_depth 3,5,10,all).',
      data_scope: 'Synthetic demo corpus (demo/memories.json) only. data/diary.db is never opened.',
    },
    splits: { tune: { queries: tuneQ.length, answerable: answerable(tuneQ).length }, heldout: { queries: heldQ.length, answerable: answerable(heldQ).length } },
    reproduction_of_original_reports: reproduction,
    diagnosis: { structural, original_queries: diagnosis },
    tuning: { selected, grid },
    heldout_comparison_vs_semantic: vsSemantic,
    posthoc_heldout_sensitivity_not_used_for_selection: sensitivity,
    recommendation,
    results,
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'fusion-experiment.json'), JSON.stringify(out, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT_DIR, 'FUSION-REPORT.md'), require('./report').render(out, queries));
  const h = (k) => results[k].heldout;
  console.log('Held-out (answerable n=%d):', h('semantic').n);
  for (const k of Object.keys(results)) console.log(`  ${k.padEnd(32)} R@1=${h(k).recall_at_1} R@5=${h(k).recall_at_5} MRR@5=${h(k).mrr_at_5} nDCG@5=${h(k).ndcg_at_5}`);
  console.log(`Recommendation: ${recommendation.method}. ${recommendation.reason}`);
  console.log('Wrote memory-search/benchmarks/fusion-experiment.json and FUSION-REPORT.md');
}

main().catch((err) => { console.error(`Fusion experiment: ${err.message}`); process.exitCode = 1; });
