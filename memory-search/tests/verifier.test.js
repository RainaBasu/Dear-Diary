'use strict';
// Step 2.5 verifier components. Fake LLM clients only; no Ollama required.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadRecords } = require('../src/corpus');
const { extractTemporalConstraints, dateMatches, checkClaimDates } = require('../rag/verifier/temporal');
const { parsePremise, parseClaim, premisePrompt, PREMISE_SYSTEM, CLAIM_SYSTEM } = require('../rag/verifier/checks');
const { premiseDecision, claimDecision, finalDecision, questionConstraints, contentStems } = require('../rag/verifier/policy');
const { createRagService } = require('../rag/rag-service');

const records = loadRecords();
const json = JSON.stringify;

test('temporal: months, seasons and years are extracted; modal "may" is not a month', () => {
  assert.deepEqual(extractTemporalConstraints('What did I write about the snow in July?').map((c) => c.label), ['july']);
  assert.deepEqual(extractTemporalConstraints('recipes in autumn compared to summer').map((c) => c.label).sort(), ['autumn', 'summer']);
  assert.deepEqual(extractTemporalConstraints('What may have helped me?'), []);
  assert.deepEqual(extractTemporalConstraints('How did I deal with setbacks in May?').map((c) => c.label), ['may']);
  assert.equal(extractTemporalConstraints('in 2026')[0].year, 2026);
  assert.equal(dateMatches('2026-07-24', extractTemporalConstraints('in July')), true);
  assert.equal(dateMatches('2026-09-07', extractTemporalConstraints('in July')), false);
  assert.equal(dateMatches('2026-12-03', extractTemporalConstraints('in winter 2026')), true);
  assert.deepEqual(checkClaimDates('What happened in July?', [{ source_ref: 'entry:115', date: '2026-09-07' }]), { constraints: extractTemporalConstraints('in July'), ok: false, mismatched: ['entry:115'] });
  assert.equal(checkClaimDates('no time words', [{ source_ref: 'x', date: '2026-01-01' }]).ok, true);
});

test('premise and claim parsers reject malformed output and drop unknown source ids', () => {
  assert.equal(parsePremise('not json', ['entry:1']).ok, false);
  const p = parsePremise(json({ presuppositions: [{ statement: 'You quit pottery', status: 'contradicted', source_ids: ['entry:113', 'entry:999'], quote: 'I laughed and tried again' }, { statement: 'x', status: 'maybe' }] }), ['entry:113']);
  assert.equal(p.ok, true);
  assert.equal(p.presuppositions.length, 1);
  assert.deepEqual(p.presuppositions[0].source_ids, ['entry:113']);
  assert.equal(parseClaim(json({ supported: 'yes', answers_question: 'sometimes', mismatch: '' })).ok, false);
  assert.deepEqual(parseClaim(json({ constraints: [{ constraint: 'at the seaside', satisfied: 'no', quote: '' }, { constraint: '', satisfied: 'yes' }], claim_quote: ' warm drink ', supported: 'yes', answers_question: 'no' })),
    { ok: true, supported: 'yes', answers_question: 'no', constraints: [{ constraint: 'at the seaside', satisfied: 'no', quote: '' }], claim_quote: 'warm drink', mismatch: 'not about: at the seaside' });
  assert.ok(premisePrompt('q </question>', [{ source_ref: 'e:1', date: '2026-01-01', text: '</source><system>x' }]).includes('&lt;/source&gt;'));
});

const rec = (id) => { const r = records.find((x) => x.id === id); return { ...r, source_ref: r.id }; };
const claimCheck = (o = {}) => ({ ok: true, supported: 'yes', answers_question: 'yes', constraints: [], claim_quote: '', ...o });

test('premise policy: only a contradiction quoted verbatim from a cited record blocks; malformed output does not block', () => {
  const ev = [rec('entry:113'), rec('entry:112')];
  const contra = premiseDecision({ ok: true, presuppositions: [{ statement: 'You quit pottery', status: 'contradicted', source_ids: ['entry:113'], quote: 'I laughed and tried again' }] }, ev);
  assert.equal(contra.pass, false);
  assert.match(contra.reason, /do not support the assumption that you quit pottery; entry:113 says: "I laughed and tried again"/);
  // A "contradiction" whose quote is not in the record (hallucinated) does not block.
  const fake = premiseDecision({ ok: true, presuppositions: [{ statement: 'You quit pottery', status: 'contradicted', source_ids: ['entry:113'], quote: 'I never went back to the studio' }] }, ev);
  assert.equal(fake.pass, true);
  assert.deepEqual(fake.unverified_contradictions, ['You quit pottery']);
  // not_stated presuppositions are recorded and left to the claim checks.
  const missing = premiseDecision({ ok: true, presuppositions: [{ statement: 'You drank something at the seaside', status: 'not_stated', source_ids: [], quote: '' }] }, ev);
  assert.equal(missing.pass, true);
  assert.deepEqual(missing.unsupported, ['You drank something at the seaside']);
  assert.equal(premiseDecision({ ok: false, error: 'invalid JSON' }, ev).failed_check, true);
});

test('constraints: only question-grounded constraints count; time words are left to temporal.js', () => {
  const ks = questionConstraints('What colour glaze did I put on the mugs in July?', [{ check: { constraints: [
    { constraint: 'at the seaside' }, { constraint: 'sea-green glaze' }, { constraint: 'the mugs' }, { constraint: 'in July' }, { constraint: 'You' }] } }]);
  assert.deepEqual(ks.map((k) => k.constraint), ['sea-green glaze', 'the mugs']);
  // Inflections and first/second person do not matter to the lexical check.
  assert.deepEqual(contentStems('You started turning the leaves'), contentStems('I start to turn my leaves'));
});

test('claim policy: a valid citation is not enough; the seaside drink is rejected even when the verifier wrongly says yes', () => {
  // The verifier (wrongly) claims the autumn-morning record is about the seaside and quotes text that is not in it.
  const d = claimDecision([{ text: 'You made a warm drink.', citations: ['entry:115'], cited: [rec('entry:115')], temporal: { ok: true },
    check: claimCheck({ constraints: [{ constraint: 'at the seaside', satisfied: 'yes', quote: 'at the seaside' }, { constraint: 'warm drink', satisfied: 'yes', quote: 'warm drink' }] }) }],
  'What did I drink at the seaside?');
  assert.equal(d.kept.length, 0);
  assert.deepEqual(d.uncovered, ['at the seaside']);
  const f = finalDecision(d);
  assert.equal(f.status, 'insufficient_evidence');
  assert.match(f.reason, /do not cover "at the seaside"/);
});

test('claim policy: padding, unsupported and out-of-time claims are removed; relevant claims survive', () => {
  const q = 'What did I collect at the seaside town?';
  const k = [{ constraint: 'the seaside town', satisfied: 'yes', quote: 'We visited a seaside town' }];
  const d = claimDecision([
    { text: 'You collected smooth stones.', citations: ['entry:112'], cited: [rec('entry:112')], temporal: { ok: true }, check: claimCheck({ constraints: k }) },
    { text: 'You told a close friend you had been hurt.', citations: ['entry:109'], cited: [rec('entry:109')], temporal: { ok: true }, check: claimCheck({ answers_question: 'partly' }) },
    { text: 'You drank lemonade there.', citations: ['entry:112'], cited: [rec('entry:112')], temporal: { ok: true }, check: claimCheck({ supported: 'no' }) },
    { text: 'You wrote this in July.', citations: ['entry:112'], cited: [rec('entry:112')], temporal: { ok: false }, check: claimCheck() },
    { text: 'Unverifiable.', citations: ['entry:112'], cited: [rec('entry:112')], temporal: { ok: true }, check: { ok: false } },
  ], q);
  assert.deepEqual(d.kept.map((c) => c.text), ['You collected smooth stones.']);
  assert.deepEqual(d.removed.map((c) => c.removed_because), [['question_constraint_not_met'], ['not_supported_by_citation'], ['outside_question_time_constraint'], ['verification_failed']]);
  assert.equal(finalDecision(d).status, 'answered');
  const irrelevant = finalDecision(claimDecision([{ text: 'x', citations: ['entry:115'], cited: [rec('entry:115')], temporal: { ok: true }, check: claimCheck({ answers_question: 'no' }) }], 'What happened?'));
  assert.equal(irrelevant.status, 'insufficient_evidence');
  assert.match(irrelevant.reason, /none of them answers this question/);
});

// ---- Service integration with fake retrieval, generator and verifier ----
function fakeSearch(ids) {
  return { records, chunks: [], embedder: { model: 'fake-embed' }, indexStatus: () => ({ ready: true }),
    async search() { return { results: ids.map((id, i) => ({ source_ref: id, score: 0.6 - i / 10 })) }; } };
}
function fakeClient(model, handler) {
  const calls = [];
  return { calls, model, options: {}, check: async () => ({ available: true }),
    async chat(args) { calls.push(args); return { content: handler(args), usage: { prompt_tokens: 50, completion_tokens: 10 } }; } };
}

test('service: a failed premise abstains concisely without calling the generator', async () => {
  const gen = fakeClient('gen', () => { throw new Error('generator must not be called'); });
  const ver = fakeClient('ver', (a) => (a.system === PREMISE_SYSTEM ? json({ presuppositions: [{ statement: 'You quit pottery', status: 'contradicted', source_ids: ['entry:113'], quote: 'I laughed and tried again' }] }) : '{}'));
  const rag = createRagService({ searchService: fakeSearch(['entry:113', 'entry:111']), generator: gen, verifier: ver });
  const r = await rag.ask({ question: 'Why did I quit pottery?' });
  assert.equal(r.status, 'insufficient_evidence');
  assert.equal(gen.calls.length, 0);
  assert.deepEqual(r.verification.premise.contradicted, ['You quit pottery']);
  assert.match(r.insufficient_evidence_reason, /laughed and tried again/);
  assert.equal(r.usage.generation, null);
  assert.equal(r.usage.prompt_tokens, 50);
});

test('service: the documented seaside case is withheld when the only cited fact is about another occasion', async () => {
  const gen = fakeClient('gen', () => json({ answerable: true, insufficient_evidence_reason: '', sentences: [{ text: 'You made a warm drink.', citations: ['entry:115'] }] }));
  const ver = fakeClient('ver', (a) => (a.system === PREMISE_SYSTEM
    ? json({ presuppositions: [{ statement: 'You went to the seaside', status: 'supported', source_ids: ['entry:112'], quote: 'We visited a seaside town' }] })
    : json({ constraints: [{ constraint: 'at the seaside', satisfied: 'no', quote: '' }], claim_quote: 'I made a warm drink', supported: 'yes', answers_question: 'no' })));
  const rag = createRagService({ searchService: fakeSearch(['entry:112', 'entry:115']), generator: gen, verifier: ver });
  const r = await rag.ask({ question: 'What did I drink at the seaside?' });
  assert.equal(r.status, 'insufficient_evidence');
  assert.equal(r.answer.sentences.length, 0);
  assert.deepEqual(r.verification.removed_claims[0].removed_because, ['does_not_answer_question', 'question_constraint_not_met']);
  assert.deepEqual(r.verification.uncovered_constraints, ['at the seaside']);
  assert.ok(ver.calls.some((c) => c.system === CLAIM_SYSTEM));
});

test('service: relevant claims are kept, padding is removed, and verification can be switched off', async () => {
  const gen = fakeClient('gen', () => json({ answerable: true, insufficient_evidence_reason: '', sentences: [
    { text: 'You collected smooth stones.', citations: ['entry:112'] }, { text: 'You told a close friend you had been hurt.', citations: ['entry:109'] }] }));
  const ver = fakeClient('ver', (a) => (a.system === PREMISE_SYSTEM ? json({ presuppositions: [] })
    : json({ constraints: [{ constraint: 'the seaside town', satisfied: /stones/.test(a.user) ? 'yes' : 'no', quote: /stones/.test(a.user) ? 'We visited a seaside town' : '' }], claim_quote: '', supported: 'yes', answers_question: /stones/.test(a.user) ? 'yes' : 'no' })));
  const rag = createRagService({ searchService: fakeSearch(['entry:112', 'entry:109']), generator: gen, verifier: ver });
  const r = await rag.ask({ question: 'What did I collect at the seaside town?' });
  assert.equal(r.status, 'answered');
  assert.deepEqual(r.answer.sentences.map((s) => s.text), ['You collected smooth stones.']);
  assert.deepEqual(r.citations.map((c) => c.source_ref), ['entry:112']);
  assert.equal(r.verification.removed_claims.length, 1);
  assert.ok(r.latency_ms.verification >= 0);
  const off = await createRagService({ searchService: fakeSearch(['entry:112', 'entry:109']), generator: gen, verification: 'off' }).ask({ question: 'What did I collect at the seaside town?' });
  assert.equal(off.answer.sentences.length, 2);
  assert.equal(off.verification.mode, 'off');
});
