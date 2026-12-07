#!/usr/bin/env node
'use strict';
// Independent audit of the LLM judge.
//   node memory-search/rag/eval/audit-judge.js calibrate          # judge vs AI-authored reference labels (judge-calibration.json; NOT human labels)
//   node memory-search/rag/eval/audit-judge.js replay --split=heldout --n=10   # re-issue logged calls, compare verdicts
// Writes benchmarks/rag/judge-calibration-results.json (calibrate; replay results are merged in).
const fs = require('node:fs');
const path = require('node:path');
const { loadRecords } = require('../../src/corpus');
const { RAG_CONFIG } = require('../config');
const { createChatClient } = require('../ollama-chat');
const { createJudge } = require('./judge');

const OUT_DIR = path.join(__dirname, '..', '..', 'benchmarks', 'rag');
const RESULTS = path.join(OUT_DIR, 'judge-calibration-results.json');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.split('=')[1] : d; };

function judgeClient() {
  return createChatClient({ ...RAG_CONFIG.judge, baseUrl: RAG_CONFIG.ollamaUrl });
}

async function calibrate() {
  const client = judgeClient();
  const check = await client.check();
  if (!check.available) throw new Error(check.reason);
  const judge = createJudge(client);
  const records = new Map(loadRecords().map((r) => [r.id, r]));
  const doc = JSON.parse(fs.readFileSync(path.join(__dirname, 'judge-calibration.json'), 'utf8'));
  const cases = [];
  for (const c of doc.cases) {
    const e = c.task === 'faithfulness'
      ? await judge.faithfulness({ calibration_id: c.id }, c.claim, c.sources.map((id) => { const r = records.get(id); return { source_ref: id, date: r.date, text: `${r.title}. ${r.text}` }; }))
      : await judge.correctness({ calibration_id: c.id }, c.question, c.reference, c.answer);
    cases.push({ id: c.id, task: c.task, reference_label: c.reference_label, judge_verdict: e.verdict, agree: e.verdict === c.reference_label, judge_rationale: e.rationale, parse_error: e.parse_error });
    console.log(`  ${c.id} reference(AI-authored)=${c.reference_label.padEnd(19)} judge=${String(e.verdict).padEnd(19)} ${e.verdict === c.reference_label ? 'agree' : 'DISAGREE'}`);
  }
  const tally = (xs) => ({ correct: xs.filter((c) => c.agree).length, total: xs.length });
  const out = { provenance_correction: 'Reference labels were written by Claude Code (AI), not by a human.', generated_at: new Date().toISOString(), judge_model: client.model, judge_digest: check.digest, options: client.options,
    agreement: tally(cases), by_task: { faithfulness: tally(cases.filter((c) => c.task === 'faithfulness')), correctness: tally(cases.filter((c) => c.task === 'correctness')) },
    cases, transcript: judge.transcript };
  const prev = fs.existsSync(RESULTS) ? JSON.parse(fs.readFileSync(RESULTS, 'utf8')) : {};
  if (prev.replay) out.replay = prev.replay;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(RESULTS, JSON.stringify(out, null, 2) + '\n');
  console.log(`Agreement with AI-authored reference labels (not human): ${out.agreement.correct}/${out.agreement.total}`);
}

async function replay() {
  const split = arg('split', 'heldout');
  const n = Number(arg('n', 10));
  const file = path.join(OUT_DIR, `judge-transcripts-${split}.jsonl`);
  if (!fs.existsSync(file)) throw new Error(`No transcripts at ${file}; run the eval with the judge first`);
  const entries = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const step = Math.max(1, Math.floor(entries.length / n));
  const sample = entries.filter((_, i) => i % step === 0).slice(0, n); // deterministic, evenly spaced sample
  const judge = createJudge(judgeClient());
  const rows = [];
  for (const e of sample) {
    const r = await judge.replay(e);
    rows.push({ prompt_sha256: e.prompt_sha256, task: e.task, question_id: e.question_id, logged: e.verdict, replayed: r.verdict, same: e.verdict === r.verdict });
  }
  const out = fs.existsSync(RESULTS) ? JSON.parse(fs.readFileSync(RESULTS, 'utf8')) : {};
  out.replay = { generated_at: new Date().toISOString(), split, same: rows.filter((r) => r.same).length, total: rows.length, rows };
  fs.writeFileSync(RESULTS, JSON.stringify(out, null, 2) + '\n');
  console.log(`Replay: ${out.replay.same}/${out.replay.total} identical verdicts`);
}

const cmd = process.argv[2];
(cmd === 'calibrate' ? calibrate() : cmd === 'replay' ? replay() : Promise.reject(new Error('Usage: audit-judge.js calibrate | replay --split=heldout --n=10')))
  .catch((err) => { console.error(`Judge audit: ${err.message}`); process.exitCode = 1; });
