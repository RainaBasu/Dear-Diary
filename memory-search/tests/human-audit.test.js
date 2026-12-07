'use strict';
// Blind human-annotation tooling and dataset integrity. The "human" labels below are synthetic test
// fixtures written into a temporary folder; they exercise the arithmetic and are not annotations.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseCsv, toCsv, cohensKappa, exportPackage, agreement } = require('../rag/eval/human-audit');
const { loadDataset, corpusRecords, verifyChallengeFreeze } = require('../rag/eval/datasets');

function fakeRun(dir) {
  const run = { cases: [
    { id: 'q1', category: 'single_source', expected: 'answer', question: 'What did I buy, "exactly"?', reference_answer: 'Peaches, herbs, a postcard.',
      status: 'answered', answer: { text: 'You bought peaches. You wrote, too.', sentences: [{ text: 'You bought peaches.', citations: ['entry:110'] }, { text: 'You wrote, too.', citations: ['entry:115'] }] },
      citations: ['entry:110', 'entry:115'], retrieved: [{ source_ref: 'entry:110' }, { source_ref: 'entry:115' }] },
    { id: 'q2', category: 'false_premise', expected: 'abstain', question: 'Why did I quit pottery?', reference_answer: 'You did not quit.',
      status: 'insufficient_evidence', insufficient_evidence_reason: 'Not supported.', answer: { text: '', sentences: [] }, citations: [], retrieved: [{ source_ref: 'entry:113' }] },
  ] };
  const file = path.join(dir, 'rag-eval-fake.json');
  fs.writeFileSync(file, JSON.stringify(run));
  const t = [{ question_id: 'q1', task: 'faithfulness', sentence_index: 0, verdict: 'supported' }, { question_id: 'q1', task: 'faithfulness', sentence_index: 1, verdict: 'supported' },
    { question_id: 'q1', task: 'relevance', sentence_index: 0, verdict: 'relevant' }, { question_id: 'q1', task: 'relevance', sentence_index: 1, verdict: 'relevant' },
    { question_id: 'q1', task: 'correctness', verdict: 'correct' }];
  fs.writeFileSync(path.join(dir, 'judge-transcripts-fake.jsonl'), t.map((x) => JSON.stringify(x)).join('\n') + '\n');
  return file;
}

test('CSV round-trips quotes, commas and newlines', () => {
  const rows = [{ a: 'x, "y"', b: 'line1\nline2' }, { a: '', b: 'z' }];
  assert.deepEqual(parseCsv(toCsv(['a', 'b'], rows)), rows);
});

test("Cohen's kappa: perfect, chance-level and degenerate cases", () => {
  assert.equal(cohensKappa([['a', 'a'], ['b', 'b']]).kappa, 1);
  assert.equal(cohensKappa([['a', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'b']]).kappa, 0);
  assert.equal(cohensKappa([['a', 'a'], ['a', 'a']]).kappa, null);
  assert.equal(cohensKappa([]).n, 0);
});

test('export writes blind files with empty human columns and no judge or AI labels', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  const out = path.join(dir, 'pkg');
  const r = exportPackage(fakeRun(dir), out);
  assert.equal(r.answers, 2); assert.equal(r.claims, 2);
  for (const f of ['answers-blind.csv', 'claims-blind.csv', 'calibration-blind.csv']) {
    const text = fs.readFileSync(path.join(out, f), 'utf8');
    for (const row of parseCsv(text)) for (const [k, v] of Object.entries(row)) if (k.startsWith('human_')) assert.equal(v, '', `${f} ${k} must be empty`);
    assert.doesNotMatch(text, /judge|"supported"|"correct"|q1|q2|false_premise/, `${f} must not leak verdicts, ids or categories`);
  }
  assert.ok(fs.existsSync(path.join(out, 'KEY-do-not-open-before-annotating.json')));
  assert.throws(() => agreement(out), /No human labels found/);
});

test('agreement validates labels and compares them with the hidden key', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  const out = path.join(dir, 'pkg');
  exportPackage(fakeRun(dir), out);
  const key = JSON.parse(fs.readFileSync(path.join(out, 'KEY-do-not-open-before-annotating.json'), 'utf8'));
  const claimsFile = path.join(out, 'claims-blind.csv');
  const claims = parseCsv(fs.readFileSync(claimsFile, 'utf8'));
  // Synthetic test labels: sentence 0 relevant, sentence 1 (about a different occasion) not relevant.
  for (const c of claims) { const k = key.claims[c.item_id]; c.human_support = 'supported'; c.human_relevance = k.sentence_index === 0 ? 'relevant' : 'not_relevant'; }
  const header = ['item_id', 'question', 'claim', 'cited_evidence', 'human_support', 'human_relevance', 'human_notes'];
  fs.writeFileSync(claimsFile, toCsv(header, claims));
  const res = agreement(out);
  const rel = res.comparisons.find((c) => /relevance vs human relevance \(claims\)/.test(c.name));
  assert.equal(rel.n, 2); assert.equal(rel.agreement, 0.5);
  assert.equal(res.comparisons.find((c) => /faithfulness/.test(c.name)).agreement, 1);
  claims[0].human_support = 'yes';
  fs.writeFileSync(claimsFile, toCsv(header, claims));
  assert.throws(() => agreement(out), /Invalid label values/);
});

test('datasets: challenge set matches its freeze record, gold sources exist, ids are unique', () => {
  assert.doesNotThrow(() => verifyChallengeFreeze());
  for (const [name, opts] of [['dev', {}], ['challenge', {}], ['original', { split: 'heldout' }]]) {
    const ds = loadDataset(name, opts);
    const ids = ds.items.map((q) => q.id);
    assert.equal(new Set(ids).size, ids.length, `${name} ids unique`);
    for (const q of ds.items) {
      const recs = new Set(corpusRecords(q.corpus).map((r) => r.id));
      for (const g of q.gold_sources) assert.ok(recs.has(g), `${name} ${q.id} gold ${g} exists in ${q.corpus}`);
      assert.ok(['answer', 'abstain'].includes(q.expected));
      if (q.expected === 'answer') assert.ok(q.gold_sources.length, `${q.id} answerable questions have gold sources`);
    }
  }
  const dev = loadDataset('dev').items.map((q) => q.question.toLowerCase());
  for (const q of loadDataset('challenge').items) assert.ok(!dev.includes(q.question.toLowerCase()), `challenge ${q.id} is not a dev question`);
  assert.throws(() => loadDataset('original', {}), /--split/);
});
