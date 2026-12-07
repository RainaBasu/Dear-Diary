'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadRecords, makeChunks } = require('../src/corpus');
const { bm25Search, reciprocalRankFusion } = require('../src/retrieval');
const { weightedRRF, convexCombination } = require('../experiments/fusion');
const { recallAt, reciprocalRankAt, ndcgAt } = require('../experiments/metrics');
const { assignSplits } = require('../experiments/split');

const DIR = path.join(__dirname, '..');
const v2 = JSON.parse(fs.readFileSync(path.join(DIR, 'experiments', 'queries-v2.json'), 'utf8')).queries;
const v1 = JSON.parse(fs.readFileSync(path.join(DIR, 'demo', 'eval-queries.json'), 'utf8'));

test('metrics match hand-computed values', () => {
  const ret = ['a', 'x', 'b', 'y', 'z'];
  assert.equal(recallAt(ret, ['a', 'b'], 1), 0.5);
  assert.equal(recallAt(ret, ['a', 'b'], 5), 1);
  assert.equal(reciprocalRankAt(['x', 'b'], ['a', 'b'], 5), 0.5);
  assert.equal(reciprocalRankAt(['x'], ['a'], 5), 0);
  const expected = (1 + 1 / Math.log2(4)) / (1 + 1 / Math.log2(3));
  assert.ok(Math.abs(ndcgAt(ret, ['a', 'b'], 5) - expected) < 1e-12);
  assert.equal(ndcgAt(['a', 'b'], ['a', 'b'], 5), 1);
  assert.equal(ndcgAt(ret, [], 5), null, 'undefined for no-relevant queries');
});

test('weighted RRF with equal weights and k=60 reproduces the production fusion', () => {
  const chunks = makeChunks(loadRecords());
  const lex = bm25Search(chunks, 'feeling like a stranger after moving', 75);
  const sem = [...chunks].reverse().map((chunk, i) => ({ chunk, score: 1 - i / 100 }));
  const a = reciprocalRankFusion([lex, sem], 75).map((h) => [h.chunk.id, h.score]);
  const b = weightedRRF([lex, sem], { k: 60, weights: [1, 1], limit: 75 }).map((h) => [h.chunk.id, h.score]);
  assert.deepEqual(b, a);
});

test('weighted RRF with zero BM25 weight preserves the semantic order; depth truncates', () => {
  const c = (id) => ({ chunk: { id }, score: 0 });
  const sem = ['s1', 's2', 's3'].map(c), lex = ['s3', 's2', 'x'].map(c);
  assert.deepEqual(weightedRRF([lex, sem], { k: 1, weights: [0, 1] }).slice(0, 3).map((h) => h.chunk.id), ['s1', 's2', 's3']);
  assert.ok(!weightedRRF([lex, sem], { k: 1, weights: [1, 1], depths: [1] }).some((h) => h.chunk.id === 'x'));
  const cc = convexCombination([{ chunk: { id: 'a' }, score: 9 }], [{ chunk: { id: 'b' }, score: 0.9 }, { chunk: { id: 'a' }, score: 0.1 }], { alpha: 0 });
  assert.equal(cc[0].chunk.id, 'b');
});

test('queries-v2 keeps the original 15 queries verbatim and labels only real sources', () => {
  const valid = new Set(loadRecords().map((r) => r.id));
  const original = v2.filter((q) => q.category === 'original');
  assert.deepEqual(original.map(({ id, query, relevant }) => ({ id, query, relevant })), v1);
  assert.equal(new Set(v2.map((q) => q.id)).size, v2.length);
  for (const q of v2) {
    for (const id of q.relevant) assert.ok(valid.has(id), `${q.id}: unknown ${id}`);
    assert.equal(q.category === 'no_relevant', q.relevant.length === 0, q.id);
  }
  for (const cat of ['paraphrase', 'temporal', 'ambiguous', 'no_relevant']) assert.ok(v2.some((q) => q.category === cat), cat);
});

test('tune / held-out split is frozen by the hash rule and stratified', () => {
  const expected = assignSplits(v2);
  for (const q of v2) assert.equal(q.split, expected.get(q.id), `${q.id} split was edited by hand`);
  for (const cat of new Set(v2.map((q) => q.category))) {
    const group = v2.filter((q) => q.category === cat);
    assert.ok(group.some((q) => q.split === 'tune') && group.some((q) => q.split === 'heldout'), cat);
  }
});
