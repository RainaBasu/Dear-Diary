'use strict';
// Isolation and switching tests for the manual-test corpus. These tests check plumbing only:
// they contain no expected answers or relevance labels for the manual-test records.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { loadRecords, DEMO_FILE } = require('../src/corpus');
const { INDEX_FILE } = require('../src/index-store');
const { CORPORA, resolveCorpus, configuredCorpus, serviceOptions } = require('../src/corpora');
const { createSearchService } = require('../src/search-service');
const { createRouter } = require('../router');

const manual = CORPORA['manual-test'];

test('manual-test corpus is a separate, valid 15-record file using the shared schema', () => {
  assert.equal(path.basename(manual.file), 'manual-test-memories.json');
  assert.notEqual(manual.file, DEMO_FILE);
  const records = loadRecords(manual.file);
  assert.equal(records.length, 15);
  for (const r of records) {
    assert.deepEqual(Object.keys(r).sort(), ['date', 'id', 'section', 'source_id', 'text', 'title', 'type']);
    assert.match(r.id, /^manual:10\d\d$/);
  }
  const demoIds = new Set(loadRecords().map((r) => r.id));
  assert.equal(demoIds.size, 37, 'original demo corpus still has 37 records');
  for (const r of records) assert.ok(!demoIds.has(r.id), `ID collision with original corpus: ${r.id}`);
});

test('each corpus has its own index file; the original index path is unchanged', () => {
  assert.equal(CORPORA.demo.indexFile, INDEX_FILE);
  assert.equal(path.basename(INDEX_FILE), 'index.json');
  assert.notEqual(manual.indexFile, INDEX_FILE);
  assert.equal(path.dirname(manual.indexFile), path.dirname(INDEX_FILE));
});

test('selector: default is the original demo; MEMORY_CORPUS switches; unknown names are rejected', () => {
  assert.equal(configuredCorpus({}).key, 'demo');
  assert.equal(configuredCorpus({ MEMORY_CORPUS: 'manual-test' }).key, 'manual-test');
  assert.throws(() => resolveCorpus('diary'), /Unknown corpus/);
  // Library default (used by benchmarks) stays on the original corpus regardless of env.
  assert.equal(createSearchService({ embedder: { model: 'fake', embed: async () => [] } }).records.length, 37);
});

test('manual service builds and reads only its own index file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-corpus-'));
  const { buildEmbeddingIndex } = require('../src/index-store');
  const embedder = { model: 'fake', embed: async (texts) => texts.map((t) => [t.length % 7, 1]) };
  const indexFile = path.join(dir, 'manual-test-index.json');
  const s = createSearchService({ ...serviceOptions(manual), indexFile, embedder });
  await buildEmbeddingIndex(s.chunks, s.sourceHash, embedder, { outFile: indexFile });
  assert.ok(fs.existsSync(indexFile));
  assert.equal(s.indexStatus().ready, true);
  const r = await s.search({ query: 'necklace', mode: 'semantic' });
  assert.equal(r.metadata.corpus, 'manual-test');
  assert.ok(r.results.every((x) => x.source_ref.startsWith('manual:')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('HTTP: ?corpus= switches search, status and records; demo remains the default', async (t) => {
  const app = express(); app.use(express.json());
  app.use('/api', createRouter({ defaultCorpus: 'demo' }));
  const server = app.listen(0); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };

  let r = await get('/?q=necklace&mode=keyword');
  assert.equal(r.status, 200); assert.equal(r.body.metadata.corpus, 'synthetic-demo');
  assert.ok(r.body.results.every((x) => !x.source_ref.startsWith('manual:')));

  r = await get('/?q=necklace&mode=keyword&corpus=manual-test');
  assert.equal(r.status, 200); assert.equal(r.body.metadata.corpus, 'manual-test'); assert.equal(r.body.total_sources, 15);
  assert.ok(r.body.results.length > 0 && r.body.results.every((x) => x.source_ref.startsWith('manual:')));

  r = await get('/records/manual:1001?corpus=manual-test');
  assert.equal(r.status, 200); assert.equal(r.body.title, 'The Unexpected Bookshop');
  r = await get('/records/manual:1001');
  assert.equal(r.status, 404, 'manual records are not visible through the original corpus');

  r = await get('/?q=x&corpus=nope');
  assert.equal(r.status, 400);
  r = await get('/corpora');
  assert.deepEqual(r.body.corpora.map((c) => c.key), ['demo', 'manual-test']);
});
