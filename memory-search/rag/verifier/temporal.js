'use strict';
// Deterministic temporal-constraint check. If the question names months, seasons or years, a
// claim is only relevant when at least one of its cited records is dated inside one of them.
// Record dates are the dates the entries were written (the only dates the corpus has).
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SEASONS = { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], fall: [9, 10, 11], winter: [12, 1, 2] };

function extractTemporalConstraints(question) {
  const q = String(question).toLowerCase();
  const out = [];
  MONTHS.forEach((m, i) => {
    // "may" is also a modal verb: only treat it as a month after in/during/of/early/late/mid or before a year.
    const re = m === 'may' ? /\b(?:in|during|of|early|late|mid|since|until)\s+may\b|\bmay\s+(?:19|20)\d\d\b/ : new RegExp(`\\b${m}\\b`);
    if (re.test(q)) out.push({ kind: 'month', label: m, months: [i + 1] });
  });
  for (const [s, months] of Object.entries(SEASONS)) if (new RegExp(`\\b${s}\\b`).test(q)) out.push({ kind: 'season', label: s, months });
  for (const y of q.match(/\b(?:19|20)\d\d\b/g) || []) out.push({ kind: 'year', label: y, year: Number(y) });
  return out;
}

function dateMatches(date, constraints) {
  if (!constraints.length) return true;
  const [y, m] = date.split('-').map(Number);
  const monthish = constraints.filter((c) => c.kind !== 'year');
  const years = constraints.filter((c) => c.kind === 'year');
  const monthOk = !monthish.length || monthish.some((c) => c.months.includes(m));
  const yearOk = !years.length || years.some((c) => c.year === y);
  return monthOk && yearOk;
}

// Returns { constraints, ok, mismatched: [source ids whose dates fall outside] } for one claim.
function checkClaimDates(question, citedEvidence) {
  const constraints = extractTemporalConstraints(question);
  if (!constraints.length) return { constraints, ok: true, mismatched: [] };
  const mismatched = citedEvidence.filter((e) => !dateMatches(e.date, constraints)).map((e) => e.source_ref);
  return { constraints, ok: mismatched.length < citedEvidence.length, mismatched };
}

module.exports = { extractTemporalConstraints, dateMatches, checkClaimDates };
