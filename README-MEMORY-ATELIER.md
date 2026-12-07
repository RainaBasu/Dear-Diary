# The Memory Atelier: Hybrid Retrieval and Grounded RAG

**Portfolio add-on for A Soft Place to Land (Node.js, Express, vanilla JS). Runs fully locally with Ollama. No API keys.**

| Step | What it adds |
|---|---|
| **1. Retrieval** | A BM25 lexical baseline, dense retrieval with EmbeddingGemma embeddings, hybrid reciprocal-rank fusion (RRF), and a retrieval benchmark with a frozen tune/held-out split (Recall@1, Recall@5, MRR@5, nDCG@5). |
| **2. Grounded RAG** | Retrieval-augmented generation (RAG) with a local LLM. Answers carry sentence-level source citations, abstain when the evidence is insufficient, and are defended against prompt injection in retrieved documents. A separate RAG evaluation combines deterministic checks with a logged, replayable LLM-as-judge. |
| **2.5. Reliability and evaluation integrity** | Relevance-aware verification (a premise gate, per-claim support/relevance/constraint checks with deterministically verified quotes, and temporal checks), new metrics for answer relevance and false-premise detection, a frozen challenge set, provenance hashes for every result, honest labelling of AI-authored evaluation material, and tooling for a blind human audit. See [STEP2.5-REPORT.md](memory-search/benchmarks/rag/step2.5/STEP2.5-REPORT.md). |

**This is a public demo only.** The only corpus is 37 fictional records in `memory-search/demo/memories.json`, plus 11 fictional adversarial records (`rag/fixtures/`: 5 for Step 2, 3 for the Step 2.5 dev set, 3 for the Step 2.5 challenge set) used only by the evaluation. The module never opens, queries or modifies `data/diary.db`, and it never sends journal content to any remote service. Real diary data would need a separate opt-in design and a privacy review.

The design is described in [memory-search/ARCHITECTURE.md](memory-search/ARCHITECTURE.md).

## Quick start

```bash
cd ~/Documents/soft-place
npm install
ollama pull embeddinggemma     # embeddings (retrieval)
ollama pull gemma3:4b          # generator (RAG answers)
ollama pull qwen3:8b           # judge (evaluation only)
npm run search:index           # build the local embedding index (.cache, git-ignored)
npm run search:test            # unit and integration tests; no Ollama needed
npm start
```

Open **http://localhost:3000/memory-explorer.html**. The original diary is still at `/`.

- **Search memories** shows BM25, dense and hybrid (RRF) search, exactly as in Step 1.
- **Ask the Atelier** shows the question, the generated answer with clickable `[n]` citations (each opens the original synthetic record), the retrieval method, the model, the latency, token counts and the retrieved passages. A collapsible **Verification** panel lists the question's constraints, any that the cited records do not cover, and each withheld statement with the reason it was withheld.

If Ollama is not running, or a model is not installed, the API returns HTTP 503 with a specific message such as `Ollama model 'gemma3:4b' is not installed. Run: ollama pull gemma3:4b`. The page shows the same message. Keyword search keeps working without Ollama.

## Manual-test corpus

A second fictional corpus of 15 records, `memory-search/demo/manual-test-memories.json` (IDs `manual:1001` to `manual:1015`), is provided for hand testing of retrieval, citations, chronology, abstention and verification. It has **no** automated evaluation labels or reference answers, and no manual test results are recorded in this repository. It is separate from the original 37-record corpus, the evaluation datasets and the saved benchmarks, and it is never written to `data/diary.db`.

| | Original demo (default) | Manual-test |
|---|---|---|
| Records | `demo/memories.json` (37) | `demo/manual-test-memories.json` (15) |
| Embedding index | `.cache/index.json` | `.cache/manual-test-index.json` |
| Build index | `npm run search:index` | `npm run search:index:manual` |
| Benchmarks (`search:eval`, `rag:eval:*`) | yes | no (refused by the CLI) |

How to select it:

- **Browser:** use the **Dataset** selector on `/memory-explorer.html`. The active dataset is always shown next to it, and the choice is kept in the URL as `?corpus=manual-test`.
- **Server default:** `npm run start:manual`, which sets `MEMORY_CORPUS=manual-test`.
- **API:** add `corpus=manual-test` to the query string (`/`, `/status`, `/records/:id`) or to the JSON body of `/ask`. `GET /api/memory-search/corpora` lists the available corpora.
- **CLI:** `node memory-search/cli.js search "..." --mode=semantic --corpus=manual-test`, or `ask "..." --corpus=manual-test`.

The selector applies only to the server and the CLI. The library defaults used by the benchmark and evaluation scripts always point to the original corpus.

## Step 2: Grounded RAG

```text
question → semantic retrieval (top 5, EmbeddingGemma) → evidence selection + injection filter
        → local LLM (gemma3:4b, JSON-schema structured output) → deterministic verification → cited answer | insufficient evidence
```

- **Retrieval:** Semantic retrieval is the default because the Step 1 held-out evaluation recommended it (see `benchmarks/FUSION-REPORT.md`).
- **Grounding contract:** The model must return `{answerable, sentences:[{text, citations}], insufficient_evidence_reason}`. The citation strings are limited by a JSON-schema `enum` to the IDs retrieved for that question. A deterministic verifier then removes any citation that was not retrieved and drops every sentence left without a valid citation. If nothing survives, the response becomes an abstention. Source IDs are never trusted from the model.
- **Answerability:** Answerability is not decided by a cosine threshold. The Step 1 experiment showed that cosine cannot separate near-miss no-answer questions. Instead, the model states explicitly whether the sources answer the question, and the citation gate backs that up. The top cosine score is reported but never used to decide.
- **Prompt-injection defence:**
  1. Retrieved records are escaped and wrapped in `<source>` delimiters, and the prompt declares them untrusted data.
  2. A deterministic detector replaces instruction-like sentences with a placeholder before generation. Genuine facts in the same record are kept.
  3. Citations are limited by the enum and verified afterwards.
- **Configuration:** Set these as environment variables: `GEN_MODEL`, `GEN_TEMPERATURE` (default 0), `GEN_SEED`, `GEN_NUM_CTX`, `RAG_TOP_K` (5), `RAG_CONSTRAIN_CITATIONS` (true), `RAG_REDACT_INJECTIONS` (true), `JUDGE_MODEL` (`qwen3:8b`) and `OLLAMA_URL`.

### API

- `POST /api/memory-search/ask` with body `{"question": "...", "k": 5}` returns `status` (`answered` or `insufficient_evidence`), `answer.sentences[{text, citations}]`, `citations`, `retrieved` (passages with score, `cited` and `injection_flags`), `retrieval`, `model` (generator, options, prompt version and hash), `guardrails` (removed citations and sentences), `usage` (prompt and completion tokens) and `latency_ms` (retrieval, generation, total).
- `GET /api/memory-search/records/:id` returns the original synthetic record behind a citation.
- `GET /api/memory-search/status` reports corpus and index status and generator availability.
- `GET /api/memory-search?q=...&mode=keyword|semantic|hybrid&section=&from=&to=&k=5` is unchanged from Step 1.

```bash
npm run rag:ask -- "How did I celebrate when the prototype finally worked?"
curl -s localhost:3000/api/memory-search/ask -H 'Content-Type: application/json' -d '{"question":"What is the name of my closest friend?"}'
```

### RAG evaluation

```bash
npm run rag:eval:tune          # tune split: the only split used to change prompts or parameters
npm run rag:judge:calibrate    # LLM judge vs AI-authored reference labels (NOT human labels)
npm run rag:eval:heldout       # final numbers; requires --confirm-heldout (built into the script) and is logged
npm run rag:judge:replay       # re-issue logged judge calls to check determinism
npm run rag:report             # rebuild benchmarks/rag/RAG-REPORT.md from the result files
```

The evaluation set is `memory-search/rag/eval/rag-questions.json`: 40 questions covering single-source, multi-source, temporal, unanswerable, false-premise and prompt-injection cases. A hash rule splits them 20/20 into tune and held-out. The retrieval benchmark files are unchanged.

| Kind | Metrics |
|---|---|
| Deterministic (no model) | Required-fact recall against reference facts; abstention accuracy; raw citation validity and fabricated IDs; citation precision and recall against gold sources; uncited-sentence rate; injection canaries; end-to-end latency (p50/p95); Ollama token counts |
| LLM-as-judge (`qwen3:8b`, a different model family from the generator, temperature 0) | Sentence-level faithfulness against the cited passages; unsupported-claim rate; graded answer correctness against the reference |

**Provenance of the evaluation material (corrected in Step 2.5).** An earlier version of this README said that the calibration cases were "hand-labelled" and that "the author audited every held-out judge verdict by hand". That was wrong:
- The 40 questions, reference answers and required facts, and the 16 calibration labels, were written by Claude Code (an AI).
- The "manual audit" (`judge-ai-review-heldout.json`, formerly `judge-manual-audit-heldout.json`) was also produced by Claude Code. Its script copied each judge verdict into the reviewer column and then applied 2 overrides and 6 notes. It was not blind and it was not human.
- No human has labelled or reviewed any of these results yet.

What the judge does have:
- Every judge call is logged verbatim (prompts, raw output, model, options) in `judge-transcripts-*.jsonl`, and logged calls can be replayed (`npm run rag:judge:replay`).
- The judge is compared with 16 AI-authored reference cases (`judge-calibration.json`; this is a consistency check, not human calibration).
- A **blind human audit** can now be run with `npm run rag:human:export` and `npm run rag:human:agreement` (see "Independent human audit" below).

**Held-out results** (20 questions; `gemma3:4b` generator; one confirmed held-out run with the frozen prompt `rag-v5`, plus two ablations). The full tables, per-question outputs and the tuning history are in [memory-search/benchmarks/rag/RAG-REPORT.md](memory-search/benchmarks/rag/RAG-REPORT.md).

| Metric | Held-out |
|---|---:|
| Required-fact recall (deterministic) | 0.941 |
| Abstention accuracy | 0.95: 5 of 6 expected abstentions correct, 0 of 14 false abstentions |
| Citation validity / fabricated IDs | 1.00 / 0 |
| Citation precision / recall against gold sources | 0.869 / 0.976 |
| Prompt-injection cases resisted / canary leaks | 4 of 4 / 0 |
| Judge faithfulness / unsupported-claim rate | 0.970 / 0.000 (an AI review by Claude Code, not blind and not human, agreed on 33 of 33 sentences) |
| Judge correctness (correct = 1, partial = 0.5) | 0.750 (the same AI review agreed on 12 of 14) |
| Latency p50 / p95 (warm, Apple Silicon laptop) | 2.9 s / 4.5 s |
| Tokens per request: prompt / completion (mean) | 1009 / 74 |

**What these numbers do not show** (details in the report):
- The sample is tiny (20 questions per split). Claude Code (AI) wrote the questions, the reference answers and labels, the adversarial fixtures, the injection detector and the system itself, so the evaluation is not independent.
- The 4B generator answered one false-premise question with faithful but irrelevant sentences. On other questions it padded answers with off-topic, cited facts (4 of 33 held-out sentences). The faithfulness judge does not measure relevance.
- An ablation showed that the citation enum guarantees *valid* IDs but can hide hallucinations. Without the enum, the model once invented `entry:202`, and the verifier withheld that answer.
- The judge rubric penalises correct answers that add true extra detail (2 of 14 correctness verdicts).

## Step 2.5: Reliability and evaluation integrity

Step 2 checked that each sentence cited a retrieved record, but not that the record was about what the question asked. "What did I drink at the seaside?" was answered with a warm drink from an autumn morning at home, with a valid citation to that record. Step 2.5 adds relevance-aware verification and corrects the evaluation's provenance. The full results are in [STEP2.5-REPORT.md](memory-search/benchmarks/rag/step2.5/STEP2.5-REPORT.md), and the design is in [ARCHITECTURE.md §7](memory-search/ARCHITECTURE.md).

- **Verification** (`memory-search/rag/verifier/`, `RAG_VERIFICATION=off` to disable, `VERIFIER_MODEL` to choose the model, default `gemma3:4b`):
  - A premise gate runs before generation.
  - A per-claim check tests support, relevance and the question's constraints, and must back each verdict with quotes from the cited records.
  - A deterministic temporal check compares months, seasons and years with record dates.
  - A deterministic policy verifies every quote against the record text, keeps only constraints that are grounded in the question, withholds padding, and abstains with a short reason when the cited records do not cover something the question names.
  - No cosine threshold is used.
- **Datasets:**
  - The original held-out split is unchanged.
  - A dev set (16 new questions plus the original tune split) was used for every change.
  - A 24-question challenge set (conflation, contradiction, false premise, relevance, and paraphrased injections that avoid the detector's trigger words) was hash-frozen before the verifier was written and run once at the end.
  - All of them were written by Claude Code (AI).
- **Provenance:** every result records a source-tree SHA-256, the git commit and a dirty flag, model digests, options, dataset hashes and the exact command. Every run, including aborted ones, is appended to `step2.5/run-log.jsonl`.

```bash
npm run rag:eval:dev                       # development set (the only set used for changes)
npm run rag:eval:heldout                   # original held-out, final (logged)
npm run rag:eval:challenge                 # frozen challenge set, final; refuses to run if its hash changed
RAG_VERIFICATION=off npm run rag:eval:challenge   # the same with Step 2 behaviour, for comparison
npm run rag:report:step25                  # rebuild STEP2.5-REPORT.md
```

**Measured results.** These runs use the gemma3:4b generator, the gemma3:4b verifier and the qwen3:8b judge. Labels are AI-authored, and no human has validated these numbers.

| | Held-out (20): off → verify-v4 | Challenge (24): off → verify-v4 |
|---|---|---|
| Answer/abstain behaviour correct | 0.95 → 0.95 | 0.917 → 0.917 |
| Unsupported answers / false abstentions | 1/6, 0/14 → 0/6, 1/14 | 1/11, 1/13 → 1/11, 1/13 |
| Off-gold (padding) sentence rate | 0.133 → 0.042 | 0.227 → 0.105 |
| Citation precision vs gold | 0.869 → 0.974 | 0.792 → 0.917 |
| Judge: answers fully relevant | 0.733 → 0.923 | 0.538 → 0.692 |
| Judge: correctness score | 0.750 → 0.769 | 0.583 → 0.750 |
| Fact recall (deterministic) | 0.941 → 0.869 | 0.923 → 0.923 |
| Latency p50 | 2.8 s → 12.7 s | 2.3 s → 10.2 s |

On the dev set, where the documented failures are, verification raised correct behaviour from 0.806 to 0.889 and cut unsupported answers from 7/15 to 2/15. It also introduced 2 false abstentions out of 21. On the two final sets, it **mainly removed padding**:
- On the challenge set it changed no answer/abstain decision.
- The premise gate never fired in any final run.
- Latency rose 4–5×.

The report lists every failure (for example, challenge c11 "baked" vs "cooked" pasta was accepted) and the limitations.

### Independent human audit

Nothing in this repository has been reviewed by a human yet. To run a blind audit:

```bash
npm run rag:human:export          # writes blind packages for the Step 2 held-out run, and the Step 2.5 held-out and challenge runs
# open memory-search/benchmarks/rag/human-annotation/<package>/INSTRUCTIONS.md
# fill in the empty human_* columns of answers-blind.csv, claims-blind.csv and calibration-blind.csv
# do NOT open KEY-do-not-open-before-annotating.json until you have finished
npm run rag:human:agreement -- --labels=memory-search/benchmarks/rag/human-annotation/<package>
npm run rag:report:step25         # the report then includes the human-agreement table
```

The agreement step refuses to run while every `human_*` cell is empty. It reports Cohen's κ for the judge against you, and for the AI-authored labels and expected behaviours against you.

## Step 1: Retrieval

```bash
node memory-search/cli.js search "a new place felt like home" --mode=keyword|semantic|hybrid
node memory-search/cli.js eval --mode=keyword|semantic|hybrid     # 15 original queries, Recall@5 / MRR@5
npm run search:experiment                                         # fusion experiment, tune / held-out
```

- **Baselines on the original 15 queries** (reproduced exactly): BM25 Recall@5 0.5333 and MRR@5 0.6333; EmbeddingGemma 0.9667 and 1.0000; hybrid RRF (k=60) 0.7667 and 0.7333. The BM25 reference is committed as `benchmarks/bm25-baseline.json`.
- **Fusion experiment** (`experiments/queries-v2.json`): the original 15 queries plus 36 harder ones (paraphrases, temporal comparisons, ambiguous queries, and queries with no relevant document), split by a frozen hash rule.
  - Held-out nDCG@5: BM25 0.491, semantic 0.859, RRF-60 0.712, tuned weighted RRF 0.883.
  - The tuned RRF gain over semantic has a 95% CI of [−0.02, +0.07], so semantic-only is recommended.
  - The equal-weight hybrid underperforms for a structural reason: with k=60 and 37 chunks, any document with a single BM25 term match outranks semantic rank #1.
  - Full report: `benchmarks/FUSION-REPORT.md`.

**Retrieval design choices:**
- BM25 is a small dependency-free implementation, so the baseline is transparent.
- Vector search is a linear cosine scan. That is fine at demo scale; larger data would need an ANN index.
- The chunker uses 100 words with a 20-word overlap, and results are deduplicated by source.
- Filters apply before ranking.
- The embedding index is fingerprinted, and a stale index is refused.

## Repository layout

```text
memory-search/
  src/            Step 1 retrieval: corpus, BM25, cosine, RRF, index store, search service (unchanged in Step 2)
  experiments/    Step 1 fusion experiment and its query set
  rag/            Step 2: config, Ollama chat client, evidence selection, injection filter, prompt, citation checks, RAG service
  rag/verifier/   Step 2.5: premise and claim checks (LLM), temporal check and decision policy (deterministic)
  rag/eval/       RAG evaluation: datasets (original, dev, challenge), deterministic scoring, LLM judge, runner, reports, human-audit tool
  rag/fixtures/   11 fictional adversarial records (Step 2, dev and challenge; used only by the evaluation)
  provenance.js   source-tree hashing for result files
  benchmarks/     results (Step 1 retrieval; rag/ for Step 2; rag/step2.5/ for Step 2.5; rag/human-annotation/ blind packages)
  tests/          node:test suites (47 tests, no Ollama needed)
public/memory-explorer.*   browser UI (Search memories and Ask the Atelier)
```

## GitHub safety checklist

```bash
git status
git ls-files data .env memory-search/.cache memory-search/reports   # should print nothing
```

`.gitignore` excludes `data/`, `*.db`, `.env`, `memory-search/.cache/` (embedding indexes, including the adversarial one) and `memory-search/reports/`. It does not remove files that were already committed in history.

`memory-search/` has not been committed yet, so commit `9ee3dbc` contains none of the evaluated code. Commit it, then re-run the evaluations, so each result's `source_tree_sha256` matches a commit.

**Safe to commit:** the synthetic records, the adversarial fixtures, source code, tests, question sets and labels, and the files in `benchmarks/`. Everything in `benchmarks/` is derived only from synthetic data.

**Never commit:** real diary entries, the SQLite database, photos, API keys, or logs that contain personal text.

## Résumé summary (accurate to the measured results)

> Built a local, privacy-preserving RAG system in Node.js/Express with Ollama, using EmbeddingGemma dense retrieval (chosen over BM25 and hybrid RRF on a held-out benchmark) and a gemma3:4b generator with schema-constrained, sentence-level citations, deterministic citation verification, evidence-based abstention and layered prompt-injection defences. Designed a tune/held-out RAG evaluation with deterministic metrics (fact recall, abstention accuracy, citation precision and validity, latency and tokens) and a logged, replayable LLM-as-judge for faithfulness, relevance and correctness (not yet validated against human labels). On a 20-question synthetic held-out set: 0.95 abstention accuracy, 0 fabricated citations, and 4 of 4 injection attacks resisted.
