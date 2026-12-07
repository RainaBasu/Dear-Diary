#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createSearchService } = require('./src/search-service');
const { buildEmbeddingIndex } = require('./src/index-store');
const { resolveCorpus, configuredCorpus, serviceOptions } = require('./src/corpora');

// --corpus=demo|manual-test (or MEMORY_CORPUS). Defaults to the original synthetic demo.
function selectedCorpus() {
  const flag = process.argv.find((x) => x.startsWith('--corpus='));
  return flag ? resolveCorpus(flag.split('=')[1]) : configuredCorpus();
}

async function main() {
  const command = process.argv[2] || 'help';
  const corpus = selectedCorpus();
  const service = corpus.key === 'demo' ? createSearchService() : createSearchService(serviceOptions(corpus));
  if (command === 'index') {
    console.log(`[${corpus.label}] Embedding ${service.chunks.length} synthetic chunks from ${path.basename(corpus.file)} with ${service.embedder.model}...`);
    const index = await buildEmbeddingIndex(service.chunks, service.sourceHash, service.embedder, { outFile: corpus.indexFile });
    console.log(`Index ready: ${index.items.length} vectors, ${index.model}. Stored locally in memory-search/.cache/${path.basename(corpus.indexFile)} (ignored by Git).`);
  } else if (command === 'search') {
    const query = process.argv.slice(3).filter((x) => !x.startsWith('--')).join(' ');
    const mode = (process.argv.find((x) => x.startsWith('--mode=')) || '--mode=keyword').split('=')[1];
    console.log(JSON.stringify(await service.search({ query, mode }), null, 2));
  } else if (command === 'eval') {
    if (!corpus.hasEvalSet) throw new Error(`The ${corpus.label} has no automated evaluation labels; it is for manual testing only. Run eval without --corpus (original demo).`);
    const mode = (process.argv.find((x) => x.startsWith('--mode=')) || '--mode=keyword').split('=')[1];
    const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo', 'eval-queries.json'), 'utf8'));
    const rows = [];
    for (const item of cases) {
      const response = await service.search({ query: item.query, mode, k: 5 });
      const returned = response.results.map((r) => r.source_ref);
      const relevant = new Set(item.relevant);
      const retrievedRelevant = returned.filter((id) => relevant.has(id)).length;
      const first = returned.findIndex((id) => relevant.has(id));
      rows.push({ id: item.id, query: item.query,
        recall_at_5: retrievedRelevant / relevant.size,
        reciprocal_rank_at_5: first < 0 ? 0 : 1 / (first + 1),
        relevant: item.relevant, returned });
    }
    const average = (field) => Number((rows.reduce((s, r) => s + r[field], 0) / rows.length).toFixed(4));
    const report = { mode, corpus: 'synthetic-demo', model: mode === 'keyword' ? null : service.embedder.model,
      timestamp: new Date().toISOString(), queries: rows.length,
      recall_at_5: average('recall_at_5'), mrr_at_5: average('reciprocal_rank_at_5'), results: rows };
    const outputDir = path.join(__dirname, 'reports');
    fs.mkdirSync(outputDir, { recursive: true });
    const outputFile = path.join(outputDir, `eval-${mode}.json`);
    fs.writeFileSync(outputFile, JSON.stringify(report, null, 2) + '\n');
    console.log(`${mode}: Recall@5=${report.recall_at_5}, MRR@5=${report.mrr_at_5}, queries=${report.queries}`);
    console.log(`Full per-query report: ${outputFile}`);
  } else if (command === 'ask') {
    const question = process.argv.slice(3).filter((x) => !x.startsWith('--')).join(' ');
    const { createRagService } = require('./rag/rag-service');
    const r = await createRagService({ searchService: service }).ask({ question });
    if (process.argv.includes('--json')) { console.log(JSON.stringify(r, null, 2)); return; }
    console.log(r.status === 'answered' ? r.answer.sentences.map((x) => `${x.text} [${x.citations.join(', ')}]`).join('\n') : `Insufficient evidence: ${r.insufficient_evidence_reason}`);
    console.log(`\n(${r.retrieval.method} top-${r.retrieval.k} · ${r.model.generator} · ${r.latency_ms.total} ms · tokens ${r.usage.prompt_tokens}/${r.usage.completion_tokens})`);
  } else {
    console.log('Usage:\n  node memory-search/cli.js index\n  node memory-search/cli.js search "a quiet day" --mode=keyword|semantic|hybrid\n  node memory-search/cli.js eval --mode=keyword|semantic|hybrid\n  node memory-search/cli.js ask "what made the neighborhood feel like home?" [--json]\n\nAdd --corpus=manual-test (or set MEMORY_CORPUS=manual-test) to index, search or ask the manual-test dataset.');
  }
}
main().catch((err) => { console.error(`Memory search: ${err.message}`); process.exitCode = 1; });
