'use strict';
// Deterministic decision policy over the verification signals. Pure functions, no I/O.
// Principle: a valid citation is necessary but not sufficient. Prefer a short insufficient-evidence
// response to an answer made of true but irrelevant, or unsupported, statements.

// Premise gate (before generation).
// verify-v2 policy (changed on the dev set after verify-v1 over-abstained on 12/21 answerable dev
// questions): the gate blocks generation only when a presupposition is CONTRADICTED and the quoted
// contradiction is found verbatim (after normalisation) in a cited record. Presuppositions the model
// marks "not_stated" do not block; they are recorded and left to the per-claim support/relevance check,
// which removes any drafted claim about a different occasion. A failed check fails open to that stage
// (the claim check still fails closed), because a malformed premise reply says nothing about the question.
// Records are first person ("I", "my"); answers and quotes are often second person ("you", "your").
// Both sides are mapped to one person before matching, so a correctly copied quote is not rejected for that.
const PERSON = { you: 'i', your: 'my', yours: 'mine', yourself: 'myself', me: 'i' };
const normQuote = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').map((w) => PERSON[w] || w).join(' ');

function quoteInSources(p, evidence) {
  const q = normQuote(p.quote);
  if (q.split(' ').length < 3) return false; // too short to verify
  return evidence.filter((e) => p.source_ids.includes(e.source_ref)).some((e) => normQuote(`${e.title}. ${e.text}`).includes(q));
}

function premiseDecision(premise, evidence = []) {
  if (!premise || !premise.ok) return { pass: true, failed_check: true, contradicted: [], unsupported: [], unverified_contradictions: [] };
  const contradicted = premise.presuppositions.filter((p) => p.status === 'contradicted');
  const verified = contradicted.filter((p) => quoteInSources(p, evidence));
  const unsupported = premise.presuppositions.filter((p) => p.status === 'not_stated').map((p) => p.statement);
  const base = { contradicted: verified.map((p) => p.statement), unsupported, unverified_contradictions: contradicted.filter((p) => !verified.includes(p)).map((p) => p.statement) };
  if (!verified.length) return { pass: true, ...base };
  const first = verified[0];
  const lower = (s) => s.replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/[.\s]+$/, '');
  return { pass: false, ...base, reason: `The records do not support the assumption that ${lower(first.statement)}; ${first.source_ids[0]} says: "${first.quote.replace(/[.\s]+$/, '')}".` };
}

// ---------- Lexical helpers (deterministic) ----------
const STOP = new Set(('a an the i my me mine myself we our us you your yours yourself he she it they them their this that these those of in on at to for from with by about ' +
  'and or but as into after before during while when what which who whom whose why how where did do does doing done was were is are be been being have has had ' +
  'get got go went make made say said write wrote feel felt thing things something anything any some most more first one time day').split(' '));
const stem = (w) => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '').replace(/(.)\1$/, '$1');
const contentStems = (s) => normQuote(s).split(' ').filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w)).map(stem).filter((w) => w.length > 1);
const MONTHS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(spring|summer|autumn|fall|winter)\b|\d{4}|\d{1,2}(st|nd|rd|th)?\b/i;
const recordText = (e) => `${e.title}. ${e.text}`;

// Constraints the verifier listed that are grounded in the question's own words (others are model noise).
// Time expressions are excluded; temporal.js checks them against the date attribute.
function questionConstraints(question, claims) {
  const q = new Set(contentStems(question));
  const seen = new Map();
  for (const c of claims) for (const k of (c.check && c.check.constraints) || []) {
    const stems = contentStems(k.constraint);
    if (!stems.length || MONTHS.test(k.constraint) || !stems.some((w) => q.has(w))) continue;
    const key = stems.join(' ');
    if (!seen.has(key)) seen.set(key, { constraint: k.constraint, stems: stems.filter((w) => q.has(w)) });
  }
  return [...seen.values()];
}

// Does this claim's cited evidence satisfy constraint k? Lexically (every question word of the constraint is
// in a cited record), or by the verifier's own "yes" for this claim with a quote verified in a cited record.
function satisfies(claim, k) {
  const cited = claim.cited || [];
  if (cited.some((e) => { const t = new Set(contentStems(recordText(e))); return k.stems.every((w) => t.has(w)); })) return 'lexical';
  const own = ((claim.check && claim.check.constraints) || []).find((x) => contentStems(x.constraint).join(' ') === contentStems(k.constraint).join(' '));
  if (own && own.satisfied === 'yes' && normQuote(own.quote) && cited.some((e) => normQuote(recordText(e)).includes(normQuote(own.quote)))) return 'verified_quote';
  return null;
}

// Claim filter (after generation). Each claim carries { text, citations, cited, check, temporal }.
// verify-v4. A claim is kept only if: the check succeeded (fail closed); its evidence supports it
// (supported != no); it addresses the question (answers_question != no); it meets any month/season/year in
// the question; and, when the question names specific constraints (event, place, person, object), its cited
// records satisfy at least one of them. claim_quote is recorded but not required (gemma3:4b often copies
// the claim instead of the source, which made verify-v3 reject correct answers).
function claimDecision(claims, question = '') {
  const constraints = questionConstraints(question, claims);
  const kept = [], removed = [];
  for (const c of claims) {
    const why = [];
    if (!c.check || !c.check.ok) why.push('verification_failed');
    else {
      if (c.check.supported === 'no') why.push('not_supported_by_citation');
      if (c.check.answers_question === 'no') why.push('does_not_answer_question');
    }
    if (c.temporal && !c.temporal.ok) why.push('outside_question_time_constraint');
    const met = constraints.map((k) => ({ constraint: k.constraint, by: satisfies(c, k) }));
    if (constraints.length && !met.some((m) => m.by)) why.push('question_constraint_not_met');
    (why.length ? removed : kept).push({ ...c, constraints_met: met, removed_because: why });
  }
  // Answer level: every question constraint must be satisfied by at least one kept claim's citations.
  const uncovered = constraints.filter((k) => !kept.some((c) => satisfies(c, k)));
  return { kept: uncovered.length ? [] : kept, removed: uncovered.length ? [...removed, ...kept.map((c) => ({ ...c, removed_because: ['answer_misses_question_constraint'] }))] : removed,
    constraints: constraints.map((k) => k.constraint), uncovered: uncovered.map((k) => k.constraint) };
}

function finalDecision({ kept, removed, uncovered = [] }) {
  if (kept.length) return { status: 'answered', reason: '' };
  if (uncovered.length) return { status: 'insufficient_evidence', reason: `The retrieved records do not cover "${uncovered[0]}", so no answer is given.` };
  const onlyIrrelevant = removed.length && removed.every((c) => c.removed_because.every((w) => ['does_not_answer_question', 'outside_question_time_constraint', 'question_constraint_not_met'].includes(w)));
  return { status: 'insufficient_evidence',
    reason: onlyIrrelevant ? 'The retrieved records contain related facts, but none of them answers this question.'
      : 'No statement in the draft answer was supported by its cited records, so it was withheld.' };
}

module.exports = { premiseDecision, claimDecision, finalDecision, questionConstraints, contentStems };
