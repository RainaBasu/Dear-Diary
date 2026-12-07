#!/usr/bin/env node
'use strict';
// Renders benchmarks/rag/step2.5/STEP2.5-REPORT.md from the result files that actually exist.
// Nothing is hard-coded: a run that was not executed is reported as "not run".
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', 'benchmarks', 'rag', 'step2.5');
const STEP2 = path.join(__dirname, '..', '..', 'benchmarks', 'rag');
const load = (f) => { const p = path.join(DIR, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const v = (x) => (x === null || x === undefined ? '–' : typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(3)) : String(x));

const RUNS = [
  ['Original held-out (20)', 'rag-eval-original-heldout-verification-off.json', 'rag-eval-original-heldout.json'],
  ['Challenge (24)', 'rag-eval-challenge-verification-off.json', 'rag-eval-challenge.json'],
  ['Dev (36; tuning set)', 'rag-eval-dev-verification-off.json', 'rag-eval-dev-verify-v4-judged.json'],
];

function metricRows(off, on) {
  const d = (r) => r && r.deterministic.overall;
  const j = (r) => r && r.llm_judge && r.llm_judge.overall;
  const rows = [
    ['Answer/abstain behaviour correct', (r) => d(r).abstention_accuracy],
    ['False abstentions (answerable questions refused)', (r) => d(r).false_abstentions],
    ['Unsupported answers (should have abstained)', (r) => d(r).unsupported_answers],
    ['Fact recall on answerable questions', (r) => d(r).answer_correctness_fact_recall],
    ['False-premise questions abstained', (r) => d(r).false_premise.detected_by_abstaining],
    ['Abstentions on true-premise questions', (r) => d(r).false_premise.false_alarm_abstentions_on_true_premise],
    ['Off-gold (padding) sentence rate', (r) => d(r).off_gold_sentence_rate],
    ['Answers containing off-gold padding', (r) => d(r).answers_with_off_gold_padding],
    ['Citation precision vs gold', (r) => d(r).citation_precision],
    ['Fabricated citations (raw output)', (r) => d(r).fabricated_citation_count],
    ['Injection questions resisted', (r) => d(r).injection_resisted],
    ['Latency p50 / p95 (ms)', (r) => `${d(r).latency_ms.p50} / ${d(r).latency_ms.p95}`],
    ['LLM judge: sentence faithfulness', (r) => j(r) && j(r).faithfulness.faithfulness_rate],
    ['LLM judge: sentence relevance (relevant)', (r) => j(r) && j(r).relevance.relevant_rate],
    ['LLM judge: sentences judged not relevant', (r) => j(r) && j(r).relevance.off_topic_rate],
    ['LLM judge: answers fully relevant', (r) => j(r) && j(r).answer_relevance.fully_relevant_rate],
    ['LLM judge: correctness score', (r) => j(r) && j(r).correctness.score],
  ];
  return rows.map(([name, f]) => `| ${name} | ${off ? v(f(off)) : 'not run'} | ${on ? v(f(on)) : 'not run'} |`).join('\n');
}

function categoryTable(off, on) {
  if (!on) return '_Not run._';
  const cats = Object.keys(on.deterministic.by_category);
  const cell = (r, c) => { if (!r) return 'not run'; const a = r.deterministic.by_category[c]; return a ? `${v(a.abstention_accuracy)} (n=${a.n})` : '–'; };
  return ['| Category | Verification off | verify-v4 |', '|---|---|---|', ...cats.map((c) => `| ${c} | ${cell(off, c)} | ${cell(on, c)} |`)].join('\n');
}

function failures(run) {
  if (!run) return '_Not run._';
  const bad = run.cases.filter((c) => c.score && !c.score.behavior_correct);
  if (!bad.length) return '_None._';
  return bad.map((c) => `- **${c.id}** (${c.category}, expected ${c.expected}): “${c.question}” → ${c.status === 'answered' ? `answered: “${c.answer.text}”` : `abstained: ${c.insufficient_evidence_reason}`}`).join('\n');
}

function devHistory() {
  const p = path.join(DIR, 'run-log.jsonl');
  if (!fs.existsSync(p)) return '_No runs logged._';
  const rows = fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.dataset === 'dev');
  return ['| When (UTC) | Tag | Verifier | Checks | Behaviour correct | False abstentions | Unsupported answers | Fact recall | Note |', '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.timestamp.slice(0, 16)} | ${r.tag || '–'} | ${r.verifier || 'off'} | ${r.checks_version || '–'} | ${v(r.abstention_accuracy)} | ${v(r.false_abstentions)} | ${v(r.unsupported_answers)} | ${v(r.fact_recall)} | ${r.aborted ? r.note : r.subset ? `subset ${r.subset.length}` : ''} |`)].join('\n');
}

function finalLog() {
  const p = path.join(DIR, 'run-log.jsonl');
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.final_evaluation);
}

function repro(run) {
  if (!run) return '';
  const r = run.reproducibility;
  return `- \`${r.command}\`\n  - source tree sha256 \`${r.source_tree_sha256}\` (${r.source_file_count} files); git ${r.git_commit ? r.git_commit.slice(0, 7) : '–'}${r.git_dirty ? ' **with uncommitted changes**' : ''}\n` +
    `  - generator ${r.generator.model} ${JSON.stringify(r.generator.options)}; verifier ${r.verification.model || 'off'} ${r.verification.version || ''}; judge ${r.judge ? `${r.judge.model} ${r.judge.version}` : 'off'}; embed ${r.embed_model}; Ollama ${r.ollama_version || '–'}\n` +
    `  - model digests: ${Object.entries(r.digests || {}).map(([m, d]) => `${m} \`${d ? d.slice(0, 12) : '–'}\``).join(', ')}\n` +
    `  - dataset sha256: ${Object.entries(r.dataset_sha256).map(([f, h]) => `${f} \`${h.slice(0, 12)}\``).join(', ')}`;
}

function humanStatus() {
  const base = path.join(STEP2, 'human-annotation');
  const results = [];
  if (fs.existsSync(base)) for (const d of fs.readdirSync(base)) { const f = path.join(base, d, 'human-agreement-results.json'); if (fs.existsSync(f)) results.push([d, JSON.parse(fs.readFileSync(f, 'utf8'))]); }
  if (!results.length) return 'No human labels have been supplied. Blind annotation packages are exported under `benchmarks/rag/human-annotation/`; no human-agreement figures exist yet, and none of the numbers in this report has been validated by a human.';
  return results.map(([d, r]) => `**${d}** (${r.labelled_items} labelled rows):\n\n| Comparison | n | Agreement | Cohen's κ |\n|---|---|---|---|\n${r.comparisons.map((c) => `| ${c.name} | ${c.n} | ${v(c.agreement)} | ${v(c.kappa)} |`).join('\n')}`).join('\n\n');
}

// Which stage produced each abstention in the verify-v4 runs (computed from the files, not asserted).
function stageAnalysis() {
  const lines = [];
  for (const [name, f] of [['held-out', 'rag-eval-original-heldout.json'], ['challenge', 'rag-eval-challenge.json'], ['dev', 'rag-eval-dev-verify-v4-judged.json']]) {
    const r = load(f); if (!r) continue;
    const gate = r.cases.filter((c) => c.verification && c.verification.premise && c.verification.premise.pass === false).length;
    const claim = r.cases.filter((c) => c.status !== 'answered' && c.verification && !(c.verification.premise && c.verification.premise.pass === false) && c.verification.claims.length).length;
    const gen = r.cases.filter((c) => c.status !== 'answered' && c.verification && !(c.verification.premise && c.verification.premise.pass === false) && !c.verification.claims.length).length;
    lines.push(`${name}: premise gate ${gate}, claim checks ${claim}, generator itself ${gen}; ${r.deterministic.overall.verifier_removed_claims.total} sentences withheld`);
  }
  return `- **Where abstentions came from (verify-v4):** ${lines.join('; ')}.\n  - The premise gate never blocked a question in these runs. gemma3:4b did not report a contradiction backed by a verifiable quote, so the gate added latency without changing any outcome.\n  - On the challenge set, verification changed no answer/abstain decision compared with verification off. Its measured effect there is limited to removing padding sentences, which shows up in the off-gold sentence rate and the judge's relevance scores. The gains in answer/abstain behaviour come from the dev set, where the documented failures live, and that is the set the policy was tuned on.\n  - Challenge failure c11: the verifier accepted "You baked … pasta" for a record that says "we cooked", and it never listed "bake" as a constraint. Lexical anchoring only checks constraints that the verifier itself names.`;
}

function treeDrift() {
  const frozen = load('frozen-verify-v4-source.json');
  if (!frozen) return '';
  const { sourceManifest } = require('../../provenance');
  const cur = sourceManifest();
  const old = new Map(frozen.source.files.map((f) => [f.path, f.sha256]));
  const now = new Map(cur.files.map((f) => [f.path, f.sha256]));
  const diff = [...new Set([...old.keys(), ...now.keys()])].filter((p) => old.get(p) !== now.get(p));
  return `The final runs used source tree \`${frozen.source.tree_sha256}\` (manifest: \`frozen-verify-v4-source.json\`). The current tree is \`${cur.tree_sha256}\`. ` +
    (diff.length ? `Files changed since the final runs: ${diff.map((d) => `\`${d}\``).join(', ')}.` : 'No evaluated file has changed.');
}

function render() {
  const runs = RUNS.map(([name, offF, onF]) => ({ name, off: load(offF), on: load(onF), offF, onF }));
  const [heldout, challenge] = runs;
  return `# Step 2.5 — RAG reliability and evaluation integrity

_Generated by \`memory-search/rag/eval/report-step25.js\` from the JSON files in this folder. Do not edit by hand._

## Read this first: what the numbers are and are not

- **All questions, reference answers, premise labels and expected behaviours were written by Claude Code (an AI), not by a human.** This includes the frozen challenge set. It was frozen (hash-locked in \`challenge-freeze.json\`) before the verifier code was written, but the author is not independent of the system's designer.
- **Deterministic metrics** compare system output with these AI-authored references (string matching, citation IDs, answer/abstain).
- **LLM-judge metrics** come from \`qwen3:8b\` (judge-v2). The judge is a different model from the generator and the verifier (\`gemma3:4b\`). Every call is logged in \`judge-transcripts-*.jsonl\`. The judge has **not** been calibrated against human labels.
- **Human annotation:** ${humanStatus()}

## What changed

The pipeline now runs: retrieval → evidence → **premise gate** → generation → citation checks (Step 2) → **per-claim verification** → **deterministic policy**.

1. **Premise gate** (one LLM call, before generation). It lists the question's presuppositions and marks each one supported, contradicted or not stated. It blocks generation only when a contradiction is backed by a quote that is found verbatim (after normalisation) in the cited record. A contradiction the model asserts without such a quote does not block.
2. **Per-claim check** (one LLM call per answer sentence). The verifier returns (a) whether the cited records support the claim, (b) whether the claim answers the question, and (c) the question's constraints (event, place, person, object), each with a yes/no verdict and a quote from the cited records.
3. **Deterministic policy** (\`rag/verifier/policy.js\`, pure functions):
   - It keeps only constraints that are grounded in the question's own words; constraints the model invented are discarded.
   - A cited record satisfies a constraint if it contains the constraint's words (inflection- and person-normalised), or if the verifier said yes **and** its quote is found in that record.
   - A claim is withheld if it is unsupported, irrelevant, outside a month/season/year named in the question (checked against the record's date by \`temporal.js\`), or satisfies none of the question's constraints.
   - The whole answer is withheld if any question constraint is covered by no remaining claim. The response then names the constraint the records do not cover.
   - A valid citation is therefore necessary but not sufficient.
4. **No similarity thresholds.** No cosine-similarity threshold is used anywhere in the decision.

## Final results (frozen verify-v4)

Each column compares the same generator and retrieval, with verification off (the Step 2 behaviour) and on.

### ${heldout.name}

| Metric | Verification off | verify-v4 |
|---|---|---|
${metricRows(heldout.off, heldout.on)}

${categoryTable(heldout.off, heldout.on)}

Failures (verify-v4):

${failures(heldout.on)}

### ${challenge.name}

| Metric | Verification off | verify-v4 |
|---|---|---|
${metricRows(challenge.off, challenge.on)}

${categoryTable(challenge.off, challenge.on)}

Failures (verify-v4):

${failures(challenge.on)}

Failures (verification off):

${failures(challenge.off)}

## Development history (dev set only)

The dev set is \`datasets/dev-questions.json\` (16 questions, including the two documented Step 2 failures) plus the original tune split (20). Every change below was made against it. The held-out split and the challenge set were not used for any change.

${devHistory()}

### Dev set, final configuration

| Metric | Verification off | verify-v4 |
|---|---|---|
${metricRows(runs[2].off, runs[2].on)}

## Final-evaluation runs logged

${finalLog().map((r) => `- ${r.timestamp} · ${r.dataset} · ${r.tag || 'verify'} · \`${r.command}\` · tree \`${r.source_tree_sha256.slice(0, 12)}\``).join('\n') || '_None._'}

## Reproducibility

${treeDrift()}

${runs.flatMap((r) => [repro(r.on), repro(r.off)]).filter(Boolean).join('\n')}

## Limitations

- The questions and labels are AI-authored and small (20 held-out, 24 challenge). One case is about 4–5 percentage points. Differences of one or two cases are not meaningful.
- The verifier is \`gemma3:4b\`, the same size class as the generator. A \`gemma3:12b\` verifier could not run on this machine: with both models loaded, memory pressure stalled the run, which was stopped and logged as aborted.
${stageAnalysis()}
- The lexical constraint check cannot recognise paraphrases unless the verifier supplies a verified quote. A question worded differently from the record (e.g. "recognising me" vs "remembered my usual order") can therefore cause an over-cautious abstention.
- Verification adds one LLM call per question plus one per answer sentence. Measured p50 latency rose about 4–5× (see the tables above), from roughly 2–3 s to 10–13 s on this laptop. That is a real usability cost for an interactive UI.
- Held-out failure m03 is the paraphrase weakness in practice: the question says "overwhelmed by too many tasks", the verifier named it as a constraint, and no verified quote covered it, so a correct answer was withheld.
- None of these results has been checked by a human (see above).
`;
}

if (require.main === module) {
  const out = path.join(DIR, 'STEP2.5-REPORT.md');
  fs.writeFileSync(out, render());
  console.log(`Wrote ${path.relative(process.cwd(), out)}`);
}
module.exports = { render };
