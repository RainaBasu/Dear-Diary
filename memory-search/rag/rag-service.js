'use strict';
// Grounded RAG pipeline:
//   question -> semantic retrieval -> evidence selection -> local LLM (Ollama) -> verification -> cited answer
const { RAG_CONFIG } = require('./config');
const { createChatClient } = require('./ollama-chat');
const { selectEvidence } = require('./evidence');
const { SYSTEM_PROMPT, PROMPT_VERSION, PROMPT_SHA256, buildUserPrompt, answerSchema } = require('./prompt');
const { verifyAnswer, INSUFFICIENT } = require('./verify');
const { checkPremises, checkClaim, CHECKS_VERSION } = require('./verifier/checks');
const { checkClaimDates } = require('./verifier/temporal');
const { premiseDecision, claimDecision, finalDecision } = require('./verifier/policy');

const addUsage = (a, b) => ({ prompt_tokens: (a.prompt_tokens || 0) + ((b && b.prompt_tokens) || 0), completion_tokens: (a.completion_tokens || 0) + ((b && b.completion_tokens) || 0) });

const badRequest = (message) => Object.assign(new Error(message), { status: 400, code: 'bad_request' });

function createRagService({ searchService, generator, verifier, verification = RAG_CONFIG.verification, k = RAG_CONFIG.retrieval.k, constrainCitations = RAG_CONFIG.constrainCitations, redactInjections = RAG_CONFIG.redactInjections } = {}) {
  if (!searchService) throw new Error('createRagService requires a searchService');
  const gen = generator || createChatClient({ ...RAG_CONFIG.generator, baseUrl: RAG_CONFIG.ollamaUrl });
  const ver = verification === 'off' ? null : (verifier || createChatClient({ ...RAG_CONFIG.verifier, baseUrl: RAG_CONFIG.ollamaUrl }));
  const retrievalMode = RAG_CONFIG.retrieval.mode;

  async function ask({ question, k: kOverride } = {}) {
    if (typeof question !== 'string' || !question.trim() || question.length > 300) throw badRequest('Question must contain 1–300 characters');
    const topK = kOverride === undefined ? k : kOverride;
    if (!Number.isInteger(topK) || topK < 1 || topK > 10) throw badRequest('k must be between 1 and 10');
    const q = question.trim();
    const t0 = Date.now();

    const retrieval = await searchService.search({ query: q, mode: retrievalMode, k: topK });
    const tRetrieved = Date.now();
    const evidence = selectEvidence(retrieval.results, searchService.records, { maxPassages: topK, redact: redactInjections });
    const evidenceIds = evidence.map((e) => e.source_ref);

    let generation = null;
    let verified;
    let usage = { prompt_tokens: 0, completion_tokens: 0 };
    const verification = { mode: ver ? 'relevance' : 'off', version: ver ? CHECKS_VERSION : null, model: ver ? ver.model : null,
      premise: null, claims: [], removed_claims: [], latency_ms: 0, usage: { prompt_tokens: 0, completion_tokens: 0 } };
    const skipped = (reason) => ({ status: INSUFFICIENT, reason, sentences: [], model_answerable: null,
      guardrails: { output_valid: null, skipped_generation: true, invalid_citations: [], removed_unsupported_sentences: [], low_overlap_sentences: [] } });
    let tGenStart = Date.now(), tGenEnd = tGenStart;

    if (!evidence.length) {
      verified = skipped('No records were retrieved for this question.');
    } else {
      // (1) Premise gate: does a single record support what the question takes for granted?
      if (ver) {
        const tv = Date.now();
        const premise = await checkPremises(ver, q, evidence);
        verification.latency_ms += Date.now() - tv;
        verification.usage = addUsage(verification.usage, premise.usage);
        const decision = premiseDecision(premise, evidence);
        verification.premise = { ok: premise.ok, error: premise.error || null, presuppositions: premise.presuppositions || [], pass: decision.pass,
          contradicted: decision.contradicted || [], unsupported: decision.unsupported || [], unverified_contradictions: decision.unverified_contradictions || [], failed_check: Boolean(decision.failed_check) };
        if (!decision.pass) verified = skipped(decision.reason);
      }
      if (!verified) {
        tGenStart = Date.now();
        generation = await gen.chat({ system: SYSTEM_PROMPT, user: buildUserPrompt(q, evidence), schema: answerSchema(evidenceIds, { constrainCitations }) });
        tGenEnd = Date.now();
        usage = addUsage(usage, generation.usage);
        verified = verifyAnswer(generation.content, evidence);
        // (2) Claim checks: support by the cited records AND relevance to this question; temporal constraints.
        if (ver && verified.status !== INSUFFICIENT) {
          const tv = Date.now();
          const byId = new Map(evidence.map((e) => [e.source_ref, e]));
          const claims = [];
          for (const sentence of verified.sentences) {
            const cited = sentence.citations.map((id) => byId.get(id));
            const check = await checkClaim(ver, q, sentence.text, cited);
            verification.usage = addUsage(verification.usage, check.usage);
            claims.push({ ...sentence, cited, check: { ok: check.ok, error: check.error || null, supported: check.supported, answers_question: check.answers_question, constraints: check.constraints || [], claim_quote: check.claim_quote || '', mismatch: check.mismatch || '' }, temporal: checkClaimDates(q, cited) });
          }
          verification.latency_ms += Date.now() - tv;
          const cd = claimDecision(claims, q);
          const fd = finalDecision(cd);
          const metBy = new Map([...cd.kept, ...cd.removed].map((c) => [c.text, c.constraints_met]));
          verification.question_constraints = cd.constraints;
          verification.uncovered_constraints = cd.uncovered;
          verification.claims = claims.map(({ text, citations, check, temporal }) => ({ text, citations, check, constraints_met: metBy.get(text) || [], temporal_ok: temporal.ok, temporal_mismatched: temporal.mismatched }));
          verification.removed_claims = cd.removed.map(({ text, removed_because }) => ({ text, removed_because }));
          verified = { ...verified, status: fd.status, reason: fd.reason, sentences: cd.kept };
        }
      }
    }
    usage = addUsage(usage, verification.usage);
    const tDone = Date.now();

    const citedIds = [...new Set(verified.sentences.flatMap((s) => s.citations))];
    const byId = new Map(evidence.map((e) => [e.source_ref, e]));
    return {
      question: q,
      status: verified.status,
      answer: {
        text: verified.sentences.map((s) => s.text).join(' '),
        sentences: verified.sentences.map(({ text, citations }) => ({ text, citations })),
      },
      insufficient_evidence_reason: verified.reason || null,
      citations: citedIds.map((id) => { const e = byId.get(id); return { source_ref: id, title: e.title, date: e.date, section: e.section, type: e.type }; }),
      retrieved: evidence.map((e) => ({ ...e, score: Number(e.score.toFixed(6)), cited: citedIds.includes(e.source_ref) })),
      retrieval: { method: retrievalMode, k: topK, embed_model: searchService.embedder.model, top_score: evidence.length ? Number(evidence[0].score.toFixed(6)) : null },
      model: { generator: gen.model, options: gen.options, prompt_version: PROMPT_VERSION, prompt_sha256: PROMPT_SHA256, citation_enum: constrainCitations, injection_redaction: redactInjections },
      guardrails: { ...verified.guardrails, model_answerable: verified.model_answerable },
      verification,
      usage: { prompt_tokens: generation || ver ? usage.prompt_tokens : null, completion_tokens: generation || ver ? usage.completion_tokens : null,
        generation: generation ? generation.usage : null, verification: ver ? verification.usage : null },
      latency_ms: { retrieval: tRetrieved - t0, generation: generation ? tGenEnd - tGenStart : 0, verification: verification.latency_ms, total: tDone - t0 },
      raw_model_output: generation ? generation.content : null,
      metadata: { corpus: searchService.corpus || 'synthetic-demo', generated_answer: verified.status !== INSUFFICIENT },
    };
  }

  return { ask, generator: gen, verifier: ver, status: () => gen.check() };
}

module.exports = { createRagService };
