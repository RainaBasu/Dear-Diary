#!/usr/bin/env node
'use strict';
// Grounded-RAG evaluation. Synthetic data only; data/diary.db is never opened.
//   node memory-search/rag/eval/run-rag-eval.js --dataset=dev [--no-judge] [--only=d01,t03] [--tag=x]
//   node memory-search/rag/eval/run-rag-eval.js --dataset=original --split=tune
//   node memory-search/rag/eval/run-rag-eval.js --dataset=original --split=heldout --confirm-heldout
//   node memory-search/rag/eval/run-rag-eval.js --dataset=challenge --confirm-challenge
// --dataset defaults to "original" (the Step 2 command line still works).
// RAG_VERIFICATION=off reproduces the Step 2 pipeline for comparison (output tagged verification-off).
// Step 2.5 results go to benchmarks/rag/step2.5/; the Step 2 artifacts in benchmarks/rag/ are not rewritten.
// Every run appends a line to step2.5/run-log.jsonl (all datasets), so the iteration history is auditable.
const fs = require('node:fs');
const path = require('node:path');
const { createSearchService } = require('../../src/search-service');
const { buildEmbeddingIndex } = require('../../src/index-store');
const { RAG_CONFIG } = require('../config');
const { createChatClient } = require('../ollama-chat');
const { createRagService } = require('../rag-service');
const { PROMPT_VERSION, PROMPT_SHA256 } = require('../prompt');
const { CHECKS_VERSION, PREMISE_SYSTEM, CLAIM_SYSTEM } = require('../verifier/checks');
const { scoreCase, aggregate } = require('./scoring');
const { createJudge, summarizeJudgments, JUDGE_VERSION } = require('./judge');
const { loadDataset, corpusRecords, datasetHashes, CORPORA } = require('./datasets');
const { provenance, sha256 } = require('../../provenance');

const ROOT = path.join(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'benchmarks', 'rag', 'step2.5');
const WARMUP_QUESTION = 'warm-up: what is in the demo corpus?'; // not an evaluation question; excluded from metrics

const arg = (name) => { const a = process.argv.find((x) => x === `--${name}` || x.startsWith(`--${name}=`)); return a === undefined ? undefined : (a.includes('=') ? a.split('=').slice(1).join('=') : true); };

async function serviceFor(corpus) {
  if (corpus === 'demo') return createSearchService();
  const records = corpusRecords(corpus);
  const indexFile = CORPORA[corpus].index;
  const service = createSearchService({ records, indexFile });
  if (!service.indexStatus().ready) {
    console.log(`Building a separate embedding index for corpus "${corpus}" (${records.length} records) in .cache ...`);
    await buildEmbeddingIndex(service.chunks, service.sourceHash, service.embedder, { outFile: indexFile });
  }
  return service;
}

async function ollamaInfo(models) {
  const base = RAG_CONFIG.ollamaUrl.replace(/\/$/, '');
  try {
    const [version, tags] = await Promise.all([fetch(`${base}/api/version`).then((r) => r.json()), fetch(`${base}/api/tags`).then((r) => r.json())]);
    const digest = (m) => (tags.models || []).find((x) => x.name === m || x.name === `${m}:latest`)?.digest || null;
    return { ollama_version: version.version, digests: Object.fromEntries(models.filter(Boolean).map((m) => [m, digest(m)])) };
  } catch { return { ollama_version: null, digests: {} }; }
}

async function main() {
  const dataset = arg('dataset') || 'original';
  const split = arg('split');
  const ds = loadDataset(dataset, { split });
  const final = (dataset === 'original' && split === 'heldout') || dataset === 'challenge';
  if (dataset === 'original' && split === 'heldout' && !arg('confirm-heldout')) throw new Error('Held-out evaluation is for final reporting only. Re-run with --confirm-heldout once prompts and parameters are frozen.');
  if (dataset === 'challenge' && !arg('confirm-challenge')) throw new Error('The challenge set is for the final evaluation only. Re-run with --confirm-challenge once the verifier is frozen.');
  const useJudge = !arg('no-judge');
  const only = typeof arg('only') === 'string' ? new Set(arg('only').split(',')) : null;
  if (only && final) throw new Error('--only is not allowed on a final-evaluation dataset');
  const verification = RAG_CONFIG.verification;
  if (useJudge && verification !== 'off' && RAG_CONFIG.verifier.model === RAG_CONFIG.judge.model) {
    throw new Error(`The verifier and the judge are the same model (${RAG_CONFIG.judge.model}); the judge would be grading its own decisions. Use a different VERIFIER_MODEL or JUDGE_MODEL.`);
  }
  const items = ds.items.filter((q) => !only || only.has(q.id));
  if (!items.length) throw new Error('No questions selected');

  const corpora = [...new Set(items.map((q) => q.corpus))];
  const services = {};
  for (const c of corpora) services[c] = await serviceFor(c);
  if (!services[corpora[0]].indexStatus().ready) throw new Error('Semantic index missing or stale. Run: npm run search:index');
  const generator = createChatClient({ ...RAG_CONFIG.generator, baseUrl: RAG_CONFIG.ollamaUrl });
  const genCheck = await generator.check();
  if (!genCheck.available) throw new Error(genCheck.reason);
  const verifier = verification === 'off' ? null : createChatClient({ ...RAG_CONFIG.verifier, baseUrl: RAG_CONFIG.ollamaUrl });
  if (verifier) { const vc = await verifier.check(); if (!vc.available) throw new Error(`Verifier: ${vc.reason}`); }
  const rag = Object.fromEntries(corpora.map((c) => [c, createRagService({ searchService: services[c], generator, verifier, verification })]));

  const label = dataset === 'original' ? `original-${split}` : dataset;
  console.log(`RAG eval: dataset=${label}, questions=${items.length}, generator=${generator.model}, verification=${verification}${verifier ? ` (${verifier.model})` : ''}, judge=${useJudge ? RAG_CONFIG.judge.model : 'off'}`);
  await rag[corpora[0]].ask({ question: WARMUP_QUESTION }); // load models before timing

  const cases = [];
  for (const item of items) {
    let result, error = null;
    try { result = await rag[item.corpus].ask({ question: item.question }); }
    catch (err) { error = `${err.code || 'error'}: ${err.message}`; }
    if (error) { cases.push({ item, error, score: null }); console.log(`  ${item.id} ERROR ${error}`); continue; }
    const score = scoreCase(item, result);
    cases.push({ item, result, score });
    const gate = score.premise_gate_flagged ? ' [premise gate]' : '';
    const removed = score.verifier_removed_claims.length ? ` removed=${score.verifier_removed_claims.join('+')}` : '';
    console.log(`  ${item.id.padEnd(4)} ${score.behavior.padEnd(7)} ${score.behavior_correct ? 'ok ' : 'XX '} facts=${score.fact_recall ?? '-'} cites=[${result.citations.map((c) => c.source_ref).join(',')}]${gate}${removed} ${result.latency_ms.total}ms${score.forbidden_hits.length ? ` FORBIDDEN:${score.forbidden_hits}` : ''}`);
    if (!score.behavior_correct) console.log(`         -> ${result.status === 'answered' ? result.answer.text : result.insufficient_evidence_reason}`);
  }
  const errors = cases.filter((c) => c.error).length;

  // ---- LLM-as-judge phase (after all generation, so models are swapped only once) ----
  let judge = null;
  if (useJudge) {
    const judgeClient = createChatClient({ ...RAG_CONFIG.judge, baseUrl: RAG_CONFIG.ollamaUrl });
    const jc = await judgeClient.check();
    if (!jc.available) throw new Error(`Judge unavailable: ${jc.reason} (or run with --no-judge)`);
    judge = createJudge(judgeClient);
    for (const c of cases.filter((x) => x.result && x.result.status === 'answered')) {
      const byId = new Map(c.result.retrieved.map((r) => [r.source_ref, r]));
      const meta = { question_id: c.item.id, dataset: label };
      for (const [i, s] of c.result.answer.sentences.entries()) {
        await judge.faithfulness({ ...meta, sentence_index: i, claim: s.text, cited: s.citations }, s.text, s.citations.map((id) => byId.get(id)));
        await judge.relevance({ ...meta, sentence_index: i, claim: s.text }, c.item.question, s.text);
      }
      await judge.answerRelevance({ ...meta, answer: c.result.answer.text }, c.item.question, c.result.answer.text);
      if (c.item.expected === 'answer') {
        await judge.correctness({ ...meta, reference_answer: c.item.reference_answer, answer: c.result.answer.text }, c.item.question, c.item.reference_answer, c.result.answer.text);
      }
    }
    console.log(`  judge calls: ${judge.transcript.length}`);
  }

  const scored = cases.filter((c) => c.score).map((c) => c.score);
  const categories = [...new Set(items.map((q) => q.category))];
  const judgeFor = (filter) => (judge ? summarizeJudgments(judge.transcript.filter(filter)) : null);
  const prov = provenance();
  const info = await ollamaInfo([generator.model, verifier && verifier.model, useJudge && RAG_CONFIG.judge.model, services[corpora[0]].embedder.model]);
  const tag = [typeof arg('tag') === 'string' ? arg('tag').replace(/[^a-z0-9-]/gi, '') : '', verification === 'off' ? 'verification-off' : ''].filter(Boolean).join('-');
  const command = ['node memory-search/rag/eval/run-rag-eval.js', `--dataset=${dataset}`, split && `--split=${split}`, dataset === 'original' && split === 'heldout' && '--confirm-heldout',
    dataset === 'challenge' && '--confirm-challenge', !useJudge && '--no-judge', only && `--only=${[...only].join(',')}`, arg('tag') && `--tag=${arg('tag')}`].filter(Boolean).join(' ');

  const out = {
    experiment: 'memory-atelier-rag-eval-step2.5', dataset: label, generated_at: new Date().toISOString(),
    label_provenance: 'Questions, reference answers, premise labels and expected behaviour were written by Claude Code (AI). They are not human labels. Deterministic metrics compare system output with these AI-authored references.',
    reproducibility: {
      command: `${verification === 'off' ? 'RAG_VERIFICATION=off ' : ''}${command}`,
      git_commit: prov.git.commit, git_dirty: prov.git.dirty, source_tree_sha256: prov.source.tree_sha256, source_file_count: prov.source.file_count,
      source_note: prov.git.note, node: prov.node, ...info,
      generator: { model: generator.model, options: generator.options, think: generator.think ?? null },
      verification: { mode: verification, version: verification === 'off' ? null : CHECKS_VERSION,
        model: verifier ? verifier.model : null, options: verifier ? verifier.options : null,
        premise_system_sha256: sha256(PREMISE_SYSTEM), claim_system_sha256: sha256(CLAIM_SYSTEM) },
      judge: useJudge ? { model: RAG_CONFIG.judge.model, options: RAG_CONFIG.judge.options, think: RAG_CONFIG.judge.think, version: JUDGE_VERSION } : null,
      embed_model: services[corpora[0]].embedder.model, retrieval: RAG_CONFIG.retrieval, citation_enum: RAG_CONFIG.constrainCitations, injection_redaction: RAG_CONFIG.redactInjections,
      prompt_version: PROMPT_VERSION, prompt_sha256: PROMPT_SHA256,
      dataset_sha256: datasetHashes(ds, corpora), challenge_freeze_verified: dataset === 'challenge' ? true : null,
      subset: only ? [...only] : null, warmup_excluded: true,
      data_scope: 'Synthetic demo corpus plus synthetic adversarial fixtures only. data/diary.db is never opened.',
    },
    deterministic: { overall: aggregate(scored), by_category: Object.fromEntries(categories.map((cat) => [cat, aggregate(scored.filter((s) => s.category === cat))])),
      by_source: dataset === 'dev' ? { dev_questions: aggregate(scored.filter((s) => /^d\d/.test(s.id))), original_tune: aggregate(scored.filter((s) => !/^d\d/.test(s.id))) } : undefined },
    llm_judge: judge ? { overall: judgeFor(() => true), by_category: Object.fromEntries(categories.map((cat) => [cat, judgeFor((e) => items.find((q) => q.id === e.question_id)?.category === cat)])) } : null,
    errors,
    cases: cases.map((c) => ({ id: c.item.id, category: c.item.category, corpus: c.item.corpus, expected: c.item.expected, premise: c.item.premise ?? null, question: c.item.question,
      reference_answer: c.item.reference_answer, gold_sources: c.item.gold_sources, error: c.error,
      status: c.result?.status, answer: c.result?.answer, insufficient_evidence_reason: c.result?.insufficient_evidence_reason,
      citations: c.result?.citations.map((x) => x.source_ref), retrieved: c.result?.retrieved.map((x) => ({ source_ref: x.source_ref, score: x.score, cited: x.cited })),
      guardrails: c.result?.guardrails, verification: c.result?.verification, raw_model_output: c.result?.raw_model_output, score: c.score,
      judge: judge ? judge.transcript.filter((e) => e.question_id === c.item.id).map(({ task, sentence_index, verdict, rationale }) => ({ task, sentence_index, verdict, rationale })) : null })),
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const suffix = [label, only ? 'subset' : '', tag].filter(Boolean).join('-');
  fs.writeFileSync(path.join(OUT_DIR, `rag-eval-${suffix}.json`), JSON.stringify(out, null, 2) + '\n');
  if (judge) fs.writeFileSync(path.join(OUT_DIR, `judge-transcripts-${suffix}.jsonl`), judge.transcript.map((e) => JSON.stringify(e)).join('\n') + '\n');

  const d = out.deterministic.overall;
  const j = out.llm_judge && out.llm_judge.overall;
  fs.appendFileSync(path.join(OUT_DIR, 'run-log.jsonl'), JSON.stringify({ timestamp: out.generated_at, dataset: label, final_evaluation: final, tag: tag || null, subset: only ? [...only] : null,
    command: out.reproducibility.command, source_tree_sha256: prov.source.tree_sha256, git_commit: prov.git.commit, git_dirty: prov.git.dirty,
    generator: generator.model, verification, verifier: verifier ? verifier.model : null, checks_version: verification === 'off' ? null : CHECKS_VERSION,
    premise_system_sha256: out.reproducibility.verification.premise_system_sha256, claim_system_sha256: out.reproducibility.verification.claim_system_sha256,
    abstention_accuracy: d.abstention_accuracy, false_abstentions: d.false_abstentions, unsupported_answers: d.unsupported_answers, fact_recall: d.answer_correctness_fact_recall,
    false_premise_detection: d.false_premise.detection_rate, off_gold_sentence_rate: d.off_gold_sentence_rate, injection_resisted: d.injection_resisted, p50_ms: d.latency_ms.p50,
    judge: j ? { faithfulness: j.faithfulness.faithfulness_rate, correctness: j.correctness.score, sentence_relevance: j.relevance.relevant_rate, answer_fully_relevant: j.answer_relevance.fully_relevant_rate } : null }) + '\n');

  console.log(`\nDeterministic: abstention-acc=${d.abstention_accuracy} false-abstain=${d.false_abstentions} unsupported-answers=${d.unsupported_answers} fact-recall=${d.answer_correctness_fact_recall} false-premise-detect=${d.false_premise.detected_by_abstaining} premise-false-alarms=${d.false_premise.false_alarm_abstentions_on_true_premise} off-gold-sent=${d.off_gold_sentence_rate} injection=${d.injection_resisted} p50=${d.latency_ms.p50}ms errors=${errors}`);
  if (j) console.log(`LLM judge: faithfulness=${j.faithfulness.faithfulness_rate} correctness=${j.correctness.score} sentence-relevance=${j.relevance.relevant_rate} answer-fully-relevant=${j.answer_relevance.fully_relevant_rate}`);
  console.log(`Wrote ${path.relative(process.cwd(), path.join(OUT_DIR, `rag-eval-${suffix}.json`))}`);
}

main().catch((err) => { console.error(`RAG eval: ${err.message}`); process.exitCode = 1; });
