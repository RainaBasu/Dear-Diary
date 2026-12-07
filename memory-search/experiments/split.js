'use strict';
// Deterministic, stratified tune / held-out split. Queries are ordered within each category by
// sha256(SALT + id); the first floor(n/2) are "tune", the rest "heldout". The split is written
// into queries-v2.json and a test checks the file still matches this rule, so it cannot be
// quietly edited after looking at held-out results.
const crypto = require('node:crypto');
const SALT = 'memory-atelier-split-v1';

function assignSplits(queries, salt = SALT) {
  const byCategory = new Map();
  for (const q of queries) {
    if (!byCategory.has(q.category)) byCategory.set(q.category, []);
    byCategory.get(q.category).push(q);
  }
  const split = new Map();
  for (const group of byCategory.values()) {
    const ordered = [...group].sort((a, b) => hash(a.id, salt).localeCompare(hash(b.id, salt)));
    const nTune = Math.floor(ordered.length / 2);
    ordered.forEach((q, i) => split.set(q.id, i < nTune ? 'tune' : 'heldout'));
  }
  return split;
}
function hash(id, salt = SALT) { return crypto.createHash('sha256').update(`${salt}:${id}`).digest('hex'); }

module.exports = { SALT, assignSplits };
