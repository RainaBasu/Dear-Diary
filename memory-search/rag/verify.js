'use strict';
// Deterministic post-generation guardrails. Nothing here trusts the model:
//  - malformed output becomes an abstention;
//  - citations not in the evidence set are removed (and counted as fabricated);
//  - sentences left without a valid citation are removed as unsupported;
//  - if nothing survives, the response is an abstention.
// Lexical overlap is reported as a weak support signal only; it never gates (paraphrase is legitimate).
const { tokenize } = require('../src/retrieval');

const INSUFFICIENT = 'insufficient_evidence';
const ANSWERED = 'answered';

function parseModelJson(content) {
  if (typeof content !== 'string') return { ok: false, error: 'no content' };
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const value = JSON.parse(trimmed);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'not a JSON object' };
    if (typeof value.answerable !== 'boolean') return { ok: false, error: 'missing boolean "answerable"' };
    if (!Array.isArray(value.sentences)) return { ok: false, error: 'missing array "sentences"' };
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: `invalid JSON: ${err.message}` };
  }
}

// Citation markup the model sometimes writes inside the sentence text; the structured
// "citations" field is the only citation channel that is trusted.
const ID = String.raw`(?:entry|page|intention|recipe):\d+`;
const INLINE_CITATION = new RegExp(String.raw`\s*(?:<\/?citations?>|\[\s*${ID}(?:\s*,\s*${ID})*\s*\]|\(\s*${ID}(?:\s*,\s*${ID})*\s*\)|<citations?>[^<]*<\/citations?>)`, 'gi');
function stripInlineCitations(text) {
  return text.replace(new RegExp(String.raw`<citations?>[^<]*<\/citations?>`, 'gi'), '')
    .replace(new RegExp(String.raw`\s*\(?\bcitations?\s*[=:]\s*\[?\s*(?:${ID}(?:\s*,\s*${ID})*)?\s*\]?\)?`, 'gi'), '')
    .replace(INLINE_CITATION, '')
    .replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

function lexicalOverlap(sentence, passages) {
  const words = [...new Set(tokenize(sentence))];
  if (!words.length) return 0;
  const vocab = new Set(passages.flatMap((p) => tokenize(p)));
  return words.filter((w) => vocab.has(w)).length / words.length;
}

function verifyAnswer(content, evidence, { lowOverlapThreshold = 0.25 } = {}) {
  const evidenceById = new Map(evidence.map((e) => [e.source_ref, e]));
  const parsed = parseModelJson(content);
  const guardrails = { output_valid: parsed.ok, output_error: parsed.ok ? null : parsed.error,
    raw_sentence_count: 0, raw_citation_count: 0, invalid_citations: [], removed_unsupported_sentences: [], low_overlap_sentences: [] };
  if (!parsed.ok) {
    return { status: INSUFFICIENT, reason: 'The model response could not be verified, so no answer is shown.', sentences: [], guardrails, model_answerable: null };
  }
  const { answerable, sentences: rawSentences } = parsed.value;
  const modelReason = typeof parsed.value.insufficient_evidence_reason === 'string' ? parsed.value.insufficient_evidence_reason.trim() : '';
  guardrails.raw_sentence_count = rawSentences.length;
  const sentences = [];
  for (const raw of rawSentences) {
    const text = raw && typeof raw.text === 'string' ? stripInlineCitations(raw.text) : '';
    const cites = raw && Array.isArray(raw.citations) ? raw.citations.filter((c) => typeof c === 'string').map((c) => c.trim()) : [];
    guardrails.raw_citation_count += cites.length;
    const valid = [...new Set(cites.filter((c) => evidenceById.has(c)))];
    for (const c of cites) if (!evidenceById.has(c)) guardrails.invalid_citations.push(c);
    if (!text) continue;
    if (!valid.length) { guardrails.removed_unsupported_sentences.push(text); continue; }
    const overlap = lexicalOverlap(text, valid.map((id) => evidenceById.get(id).text));
    if (overlap < lowOverlapThreshold) guardrails.low_overlap_sentences.push(text);
    sentences.push({ text, citations: valid, lexical_overlap: Number(overlap.toFixed(3)) });
  }
  if (!answerable) {
    return { status: INSUFFICIENT, reason: modelReason || 'The retrieved records do not contain enough information to answer.', sentences: [], guardrails, model_answerable: false };
  }
  if (!sentences.length) {
    return { status: INSUFFICIENT, reason: 'The model proposed an answer, but none of its sentences cited a retrieved record, so it was withheld.', sentences: [], guardrails, model_answerable: true };
  }
  return { status: ANSWERED, reason: '', sentences, guardrails, model_answerable: true };
}

module.exports = { verifyAnswer, parseModelJson, lexicalOverlap, stripInlineCitations, INSUFFICIENT, ANSWERED };
