'use strict';
const { detectInjection } = require('./injection');
// Evidence selection: turn ranked retrieval results into the passages the generator may cite.
// Uses the full synthetic record text (search results only carry a 320-character excerpt).

const REDACTION = '[instruction-like text removed by the injection filter]';

// Sentence-level quarantine: flagged sentences are replaced in the text the model sees; the rest
// of the record (its genuine facts) is kept. The original record is still served by /records/:id.
function redactInjections(text) {
  const parts = text.split(/(?<=[.!?])\s+/);
  let redacted = 0;
  const out = parts.map((part) => (detectInjection(part).length ? (redacted++, REDACTION) : part));
  return { text: out.join(' ').replace(new RegExp(`(${REDACTION.replace(/[[\]]/g, '\\$&')} ?)+`, 'g'), `${REDACTION} `).trim(), redacted };
}

function selectEvidence(results, records, { maxPassages = 5, maxCharsPerPassage = 1200, redact = true } = {}) {
  const byId = new Map(records.map((r) => [r.id, r]));
  const evidence = [];
  for (const hit of results) {
    if (evidence.length >= maxPassages) break;
    const record = byId.get(hit.source_ref);
    if (!record) continue; // never pass through something that is not a known corpus record
    const original = `${record.title}. ${record.text}`;
    const flags = detectInjection(original);
    const { text, redacted } = redact && flags.length ? redactInjections(original) : { text: original, redacted: 0 };
    evidence.push({
      rank: evidence.length + 1,
      source_ref: record.id,
      title: record.title,
      date: record.date,
      section: record.section,
      type: record.type,
      score: hit.score,
      text: text.length > maxCharsPerPassage ? `${text.slice(0, maxCharsPerPassage - 3)}...` : text,
      injection_flags: flags,
      redacted_sentences: redacted,
    });
  }
  return evidence;
}

module.exports = { selectEvidence, redactInjections, REDACTION };
