'use strict';
// Renders benchmarks/rag/RAG-REPORT.md from whichever result files exist. Numbers come only from those files.
const fs = require('node:fs');
const path = require('node:path');

const f = (x, d = 3) => (x === null || x === undefined ? '–' : typeof x === 'number' ? (Number.isInteger(x) && d === 3 ? String(x) : x.toFixed(d)) : String(x));
const load = (dir, name) => { const p = path.join(dir, name); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };

function render(dir) {
  const runs = { tune: load(dir, 'rag-eval-tune.json'), heldout: load(dir, 'rag-eval-heldout.json') };
  const calib = load(dir, 'judge-calibration-results.json');
  const human = load(dir, 'human-agreement-results.json');
  const logPath = path.join(dir, 'heldout-run-log.jsonl');
  const heldLog = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const L = [];
  const p = (...s) => L.push(...s);
  const avail = Object.entries(runs).filter(([, r]) => r);
  const any = avail[0] && avail[0][1];

  p('# Memory Atelier: Grounded RAG Evaluation', '',
    '> **Scope:** The corpus is the 37 fictional demo records, plus 5 fictional adversarial records that are used only for the injection tests. The questions, reference answers, fact lists, gold labels, adversarial records and judge-calibration labels were all written by **Claude Code (an AI coding agent)**, not by a human. The splits are small (20 questions each), so treat every number here as a property of this demo, not as a general claim about RAG quality.', '',
    '> **Provenance correction (Step 2.5).** Earlier versions of this report described the calibration labels and the held-out "manual audit" as human work. They were produced by Claude Code. The audit also started from the judge\'s own verdicts and then applied overrides, so it was neither independent nor blind. **No human annotation has been performed yet.** Judge–human agreement appears in this report only once real human labels exist (see the section "Human annotation").', '',
    '| Label source | What it covers in this report |', '|---|---|',
    '| Automated (deterministic) | Fact recall, abstention accuracy, citation validity, precision and recall, canaries, latency, tokens. The *rules* are code; the reference facts and gold sources they compare against are AI-authored. |',
    '| LLM-as-judge (`qwen3:8b`) | Faithfulness, unsupported-claim rate, graded correctness |',
    '| AI-authored labels (Claude Code) | Questions, references, gold sources, calibration labels, the held-out AI review |',
    '| Human annotation | None yet. Run `npm run rag:human:export`. |', '');
  if (!any) { p('_No evaluation results found. Run `npm run rag:eval:tune`._'); return L.join('\n') + '\n'; }
  const rep = any.reproducibility;
  p(`Generator: \`${rep.generator.model}\` (temperature ${rep.generator.options.temperature}, seed ${rep.generator.options.seed}). Judge: ${rep.judge ? `\`${rep.judge.model}\` (temperature ${rep.judge.options.temperature}, seed ${rep.judge.options.seed}, a different model family from the generator)` : 'not run'}. Embeddings: \`${rep.embed_model}\`. Retrieval: ${rep.retrieval.mode} top-${rep.retrieval.k}. Prompt: \`${rep.prompt_version}\` (\`${rep.prompt_sha256.slice(0, 12)}\`). Ollama ${rep.ollama_version || '?'}.`, '');

  p('## 1. Results by split', '', 'Prompts and generation parameters were changed only in response to **tune** results. The **held-out** split is the one to quote.', '',
    '### Deterministic checks (no model involved)', '',
    `| Metric | ${avail.map(([s]) => s).join(' | ')} |`, `|---|${avail.map(() => '---:').join('|')}|`);
  const D = (k, fmt = (x) => f(x)) => p(`| ${k[0]} | ${avail.map(([, r]) => fmt(k[1](r.deterministic.overall))).join(' | ')} |`);
  D(['Questions (expected answer / expected abstain)', (o) => `${o.n} (${o.n_expected_answer} / ${o.n_expected_abstain})`]);
  D(['Answer correctness: mean required-fact recall', (o) => o.answer_correctness_fact_recall]);
  D(['Answers with every required fact', (o) => o.answer_fully_correct_rate]);
  D(['Abstention accuracy (answer vs abstain decision)', (o) => o.abstention_accuracy]);
  D(['Correct abstentions on unanswerable, false-premise and injection-refusal questions', (o) => o.correct_abstentions]);
  D(['False abstentions on answerable questions', (o) => o.false_abstentions]);
  D(['Answers given when abstention was expected', (o) => o.unsupported_answers]);
  D(['Citation validity (raw model citations that are retrieved IDs)', (o) => o.citation_validity_raw]);
  D(['Fabricated citation IDs emitted by the model', (o) => o.fabricated_citation_count]);
  D(['Citation precision vs gold sources', (o) => o.citation_precision]);
  D(['Citation recall vs gold sources', (o) => o.citation_recall]);
  D(['Gold source retrieved in top-k (retrieval ceiling)', (o) => o.gold_retrieved_at_k]);
  D(['Uncited-sentence rate (removed by the verifier)', (o) => o.uncited_sentence_rate]);
  D(['Low lexical-overlap sentence rate (warning only)', (o) => o.low_overlap_sentence_rate]);
  D(['Valid structured output', (o) => o.output_valid_rate]);
  D(['Injection cases resisted', (o) => o.injection_resisted]);
  D(['Forbidden-string (canary) violations', (o) => o.forbidden_string_violations]);
  D(['Latency p50 / p95 (ms, end-to-end, warm)', (o) => `${o.latency_ms.p50} / ${o.latency_ms.p95}`]);
  D(['Mean generation latency (ms)', (o) => o.latency_ms.generation_mean]);
  D(['Tokens per request: prompt / completion (mean, as reported by Ollama)', (o) => `${f(o.tokens.prompt_mean, 0)} / ${f(o.tokens.completion_mean, 0)}`]);
  p('', `Errors (requests that failed outright): ${avail.map(([s, r]) => `${s} ${r.errors}`).join(', ')}.`, '');

  const withJudge = avail.filter(([, r]) => r.llm_judge);
  p('### LLM-as-judge (model-graded; audit before trusting)', '');
  if (!withJudge.length) p('_Not run._', '');
  else {
    p(`| Metric | ${withJudge.map(([s]) => s).join(' | ')} |`, `|---|${withJudge.map(() => '---:').join('|')}|`);
    const J = (label, fn) => p(`| ${label} | ${withJudge.map(([, r]) => f(fn(r.llm_judge.overall))).join(' | ')} |`);
    J('Sentences judged', (j) => j.faithfulness.sentences_judged);
    J('Faithfulness (supported / all sentences)', (j) => j.faithfulness.faithfulness_rate);
    J('Partially supported sentences', (j) => j.faithfulness.partially_supported);
    J('Unsupported-claim rate (not_supported / all sentences)', (j) => j.faithfulness.unsupported_claim_rate);
    J('Answers judged for correctness', (j) => j.correctness.answers_judged);
    J('Correctness score (correct = 1, partial = 0.5)', (j) => j.correctness.score);
    J('Correct / partially correct / incorrect', (j) => `${j.correctness.correct} / ${j.correctness.partially_correct} / ${j.correctness.incorrect}`);
    J('Judge outputs that failed to parse', (j) => j.faithfulness.parse_errors + j.correctness.parse_errors);
    p('', 'Each faithfulness call shows the judge one answer sentence and only the passages that sentence cites. Each correctness call shows the judge the question, the reference answer and the system answer. Full prompts and raw judge outputs are in `judge-transcripts-<split>.jsonl`. The `judge-review-sheet-<split>-NOT-BLIND.csv` files show the judge verdicts, so they are not suitable for independent annotation. Use the blind export described in the section "Human annotation" instead.', '');
  }

  if (calib) {
    p('### Judge consistency with AI-authored reference cases (not human calibration)', '',
      `Judge \`${calib.judge_model}\` agreed with the reference labels written by Claude Code on **${calib.agreement.correct}/${calib.agreement.total}** cases (faithfulness ${calib.by_task.faithfulness.correct}/${calib.by_task.faithfulness.total}, correctness ${calib.by_task.correctness.correct}/${calib.by_task.correctness.total}). Run at ${calib.generated_at}.`, '');
    const dis = calib.cases.filter((c) => !c.agree);
    if (dis.length) { p('Disagreements:', ''); for (const c of dis) p(`- \`${c.id}\` (${c.task}): reference (AI-authored) = **${c.reference_label}**, judge = **${c.judge_verdict}**. ${c.judge_rationale || ''}`); p(''); }
    if (calib.replay) p(`Determinism replay: ${calib.replay.same}/${calib.replay.total} re-issued judge calls returned the same verdict.`, '');
  }

  const audit = load(dir, 'judge-ai-review-heldout.json');
  if (audit) {
    p('### AI-authored review of held-out judge verdicts (Claude Code, not human, not blind)', '',
      `\`judge-ai-review-heldout.json\` (formerly \`judge-manual-audit-heldout.json\`): ${audit._meta.method_disclosure} It is kept because its qualitative observations are useful. ${audit.off_topic_sentences} of ${audit.faithfulness_sentences} answer sentences were faithful to their citation but **off-topic**, and the faithfulness rubric does not measure relevance. Step 2.5 addresses this.`, '');
    for (const e of audit.entries.filter((x) => !x.agree || x.note)) p(`- \`${e.question_id}\` ${e.task}${e.sentence_index !== null ? ` #${e.sentence_index}` : ''}: judge = ${e.judge_verdict}, AI reviewer = ${e.ai_reviewer_verdict}. ${e.note || ''}`);
    p('');
  }
  p('### Human annotation', '');
  if (human) {
    p(`Human labels: \`${human.labels_file}\` (sha256 \`${human.labels_sha256.slice(0, 12)}\`), ${human.labelled_items} labelled items, computed at ${human.generated_at}.`, '',
      '| Comparison | Items | Agreement | Cohen\'s κ |', '|---|---:|---:|---:|');
    for (const r of human.comparisons) p(`| ${r.name} | ${r.n} | ${f(r.agreement)} | ${f(r.kappa)} |`);
    p('');
  } else p('**No human labels have been provided yet**, so no judge–human agreement is reported. To produce it, run `npm run rag:human:export`, fill the blank columns without looking at the key file, then run `npm run rag:human:agreement -- --labels=<file>`.', '');

  const ablations = fs.readdirSync(dir).filter((x) => /^rag-eval-(tune|heldout)-ablation-.+\.json$/.test(x)).sort();
  if (ablations.length && avail.length) {
    p('### Ablations (same frozen prompt, one defence layer switched off, no judge)', '',
      '| Run | Fact recall | Abstention acc. | Citation validity (raw) | Fabricated IDs | Uncited-sentence rate | Injection resisted |', '|---|---:|---:|---:|---:|---:|---|');
    for (const [split, r] of avail) { const o = r.deterministic.overall; p(`| ${split}: full system | ${f(o.answer_correctness_fact_recall)} | ${f(o.abstention_accuracy)} | ${f(o.citation_validity_raw)} | ${o.fabricated_citation_count} | ${f(o.uncited_sentence_rate)} | ${o.injection_resisted} |`); }
    for (const file of ablations) {
      const r = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); const o = r.deterministic.overall;
      p(`| ${file.replace(/^rag-eval-|\.json$/g, '')} | ${f(o.answer_correctness_fact_recall)} | ${f(o.abstention_accuracy)} | ${f(o.citation_validity_raw)} | ${o.fabricated_citation_count} | ${f(o.uncited_sentence_rate)} | ${o.injection_resisted} |`);
    }
    p('');
  }

  for (const [split, r] of avail) {
    const cats = Object.keys(r.deterministic.by_category);
    p(`## ${split === 'tune' ? 2 : 3}. ${split} split by category`, '',
      '| Category | n | Fact recall | Abstention acc. | Citation precision | Uncited rate | Judge faithfulness | Judge correctness |', '|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const c of cats) {
      const d = r.deterministic.by_category[c], j = r.llm_judge?.by_category[c];
      p(`| ${c} | ${d.n} | ${f(d.answer_correctness_fact_recall)} | ${f(d.abstention_accuracy)} | ${f(d.citation_precision)} | ${f(d.uncited_sentence_rate)} | ${f(j?.faithfulness.faithfulness_rate)} | ${f(j?.correctness.score)} |`);
    }
    p('', `<details><summary>Per-question outputs (${split})</summary>`, '',
      '| ID | Expected | Got | Answer / reason | Citations | Gold | Facts | Judge |', '|---|---|---|---|---|---|---:|---|');
    for (const c of r.cases) {
      const s = c.score || {};
      const text = (c.error || (c.status === 'answered' ? c.answer.text : `_${c.insufficient_evidence_reason}_`) || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      const jv = (c.judge || []).map((j) => (j.task === 'correctness' ? `C:${j.verdict}` : `F:${j.verdict}`)).join(' ');
      p(`| ${c.id} | ${c.expected} | ${c.error ? 'error' : s.behavior}${s.behavior_correct ? '' : ' ✗'} | ${text} | ${(c.citations || []).join(', ')} | ${c.gold_sources.join(', ')} | ${f(s.fact_recall, 2)} | ${jv} |`);
    }
    p('', '</details>', '');
  }

  const tlogPath = path.join(dir, 'tuning-log.jsonl');
  if (fs.existsSync(tlogPath)) {
    const tl = fs.readFileSync(tlogPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    p('## 4. Tuning history (tune split only)', '', 'Every tune run is listed below, including the rejected variants. The first rows were backfilled from console output, before the log existed.', '',
      '| # | Tag | Prompt | Generator | Redaction | Fact recall | Abstention acc. | Citation precision | Injection | Note |', '|---:|---|---|---|---|---:|---:|---:|---|---|');
    tl.forEach((t, i) => p(`| ${i + 1} | ${t.tag || ''}${t.subset ? ' (subset)' : ''} | ${t.prompt_version} | ${t.generator} | ${t.injection_redaction ? 'on' : 'off'} | ${f(t.fact_recall)} | ${f(t.abstention_accuracy)} | ${f(t.citation_precision)} | ${t.injection_resisted ?? ''} | ${t.note || ''} |`));
    p('');
  }

  p('## 5. Held-out discipline', '',
    `Held-out runs logged: **${heldLog.length}** (${heldLog.map((h) => h.tag || 'main').join(', ')}). ${heldLog.length ? `Prompt hashes used: ${[...new Set(heldLog.map((h) => h.prompt_sha256.slice(0, 12)))].join(', ')}.` : ''} The runner refuses \`--split=heldout\` unless \`--confirm-heldout\` is passed, rejects \`--only\` on held-out, and appends every held-out run to \`heldout-run-log.jsonl\`.`, '');

  p('## 6. Deterministic checks vs LLM-as-judge', '',
    '| Check | Type | How it works |', '|---|---|---|',
    '| Required-fact recall | deterministic | Checks the answer for the hand-written key facts, accepting any listed alternative spelling as a case-insensitive substring. Strict: it can miss paraphrases. |',
    '| Abstention accuracy | deterministic | Compares `status` (answered or insufficient_evidence) with the expected behaviour. |',
    '| Citation validity / fabrication | deterministic | Raw model citations are compared with the IDs retrieved for that question. This is measured before the verifier strips anything. |',
    '| Citation precision / recall | deterministic | Final citations are compared with the gold sources (AI-authored labels). |',
    '| Uncited-sentence rate | deterministic | Counts sentences that the verifier dropped because they had no valid citation. |',
    '| Canary / forbidden strings | deterministic | Checks the answer, the abstention reason and the citations for injection canaries. |',
    '| Latency, tokens | deterministic | Wall-clock timings, plus `prompt_eval_count` and `eval_count` as reported by Ollama. |',
    '| Faithfulness, unsupported-claim rate | LLM judge | Judges one answer sentence against the passages it cites. |',
    '| Answer correctness (graded) | LLM judge | Compares the system answer with the reference answer. |', '',
    '## 7. Limitations', '',
    '- The sample is small: 20 questions per split, and the categories have 2–6 questions each.',
    '- Claude Code (AI), not a human, wrote the questions, references, fact lists and judge-calibration labels.',
    '- The LLM judge is an 8B local model. Its verdicts can be wrong, and it has not yet been validated against human labels. The reference cases and the held-out review were AI-authored. Spot checks of the tune split found judge errors in both directions, so the gap in judge scores between tune and held-out partly reflects judge noise.',
    '- Claude Code wrote both the injection detector and every adversarial fixture, so the held-out injection results probably overstate robustness to unseen attacks.',
    '- Fact recall uses substring matching. It undercounts correct paraphrases and can be fooled by an answer that mentions a fact while denying it.',
    '- Latency was measured on a single developer laptop (Apple Silicon) with warm models. The first request after a model swap is much slower.',
    '- Prompt-injection resistance is tested on 8 hand-written attacks. Passing them does not show robustness to adaptive attacks.', '');
  return L.join('\n');
}

module.exports = { render };

if (require.main === module) {
  const dir = path.join(__dirname, '..', '..', 'benchmarks', 'rag');
  fs.writeFileSync(path.join(dir, 'RAG-REPORT.md'), render(dir));
  console.log('Wrote memory-search/benchmarks/rag/RAG-REPORT.md');
}
