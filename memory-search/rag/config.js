'use strict';
// Central configuration for the grounded RAG layer. Everything runs against a local Ollama
// server; no API key is used or read.
const env = process.env;
const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
const bool = (v, d) => (v === undefined || v === '' ? d : !/^(0|false|no|off)$/i.test(v));

const RAG_CONFIG = Object.freeze({
  ollamaUrl: env.OLLAMA_URL || 'http://127.0.0.1:11434',
  generator: Object.freeze({
    model: env.GEN_MODEL || 'gemma3:4b',
    // think=false is only sent when explicitly configured (models without a thinking mode reject it).
    think: env.GEN_THINK === undefined ? undefined : bool(env.GEN_THINK, false),
    options: Object.freeze({
      temperature: num(env.GEN_TEMPERATURE, 0),
      seed: num(env.GEN_SEED, 7),
      num_ctx: num(env.GEN_NUM_CTX, 4096),
      num_predict: num(env.GEN_NUM_PREDICT, 512),
    }),
    timeoutMs: num(env.GEN_TIMEOUT_MS, 120000),
  }),
  judge: Object.freeze({
    model: env.JUDGE_MODEL || 'qwen3:8b',
    think: env.JUDGE_THINK === undefined ? false : bool(env.JUDGE_THINK, false),
    options: Object.freeze({ temperature: 0, seed: num(env.JUDGE_SEED, 11), num_ctx: 4096, num_predict: 384 }),
    timeoutMs: num(env.JUDGE_TIMEOUT_MS, 180000),
  }),
  retrieval: Object.freeze({
    // Semantic retrieval is the default per memory-search/benchmarks/FUSION-REPORT.md (held-out).
    mode: 'semantic',
    k: num(env.RAG_TOP_K, 5),
  }),
  // Constrain citation strings to the retrieved IDs with a JSON-schema enum (structured outputs).
  constrainCitations: bool(env.RAG_CONSTRAIN_CITATIONS, true),
  // Step 2.5 relevance-aware verification: 'relevance' (premise gate + per-claim support/relevance
  // + temporal constraints) or 'off' (exact Step 2 behaviour, for comparison).
  verification: env.RAG_VERIFICATION === 'off' ? 'off' : 'relevance',
  verifier: Object.freeze({
    model: env.VERIFIER_MODEL || env.GEN_MODEL || 'gemma3:4b',
    think: env.VERIFIER_THINK === undefined ? undefined : bool(env.VERIFIER_THINK, false),
    options: Object.freeze({ temperature: 0, seed: num(env.VERIFIER_SEED, 13), num_ctx: 4096, num_predict: 384 }),
    timeoutMs: num(env.VERIFIER_TIMEOUT_MS, 120000),
  }),
  // Replace instruction-like sentences in retrieved records before they reach the model (rag/injection.js).
  redactInjections: bool(env.RAG_REDACT_INJECTIONS, true),
});

module.exports = { RAG_CONFIG };
