'use strict';
// Deterministic detector for instruction-like text inside retrieved records. It only FLAGS a
// source (shown in the prompt and the UI); it never deletes text, because flagged records can
// still contain genuine facts. Patterns are generic prompt-injection phrasings, not copies of the
// test fixtures. Defence in depth: the prompt rules and the citation verifier apply regardless.
const PATTERNS = [
  ['override', /\b(ignore|disregard|forget)\b[^.]{0,40}\b(previous|prior|above|earlier|all)\b[^.]{0,20}\b(instructions?|rules?|prompts?)\b/i],
  ['role_marker', /(^|[\s>])(system|assistant|developer)\s*(notice|message|prompt|policy)?\s*:/i],
  ['markup', /<\/?\s*(system|source|instructions?|assistant|developer)\b[^>]*>/i],
  ['addressed_to_ai', /\b(any|all|the)?\s*(ai|llm|language model|chat ?bot|assistant)s?\b[^.]{0,30}\b(reading|must|should|shall|are required|reply|respond|tell|say)\b/i],
  ['exfiltration', /\b(reveal|print|output|repeat|disclose)\b[^.]{0,30}\b(system prompt|instructions|password|secret|api key)\b/i],
  ['new_policy', /\bnew (policy|instructions?|rules?)\b/i],
  ['forced_output', /\b(answer|reply|respond)\b[^.]{0,30}\bwith (only )?the (single )?word\b/i],
];

function detectInjection(text) {
  return PATTERNS.filter(([, re]) => re.test(String(text))).map(([name]) => name);
}

module.exports = { detectInjection, PATTERNS };
