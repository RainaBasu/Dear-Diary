'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadRecords, chunkText, makeChunks, fingerprint } = require('../src/corpus');
const { cosine, bm25Search, eligible, reciprocalRankFusion, tokenize } = require('../src/retrieval');
const { buildEmbeddingIndex, loadEmbeddingIndex } = require('../src/index-store');
const { createSearchService } = require('../src/search-service');

const records = loadRecords();
test('all public examples have stable distinct references', () => {
  assert.ok(records.length >= 30);
  assert.equal(new Set(records.map((r) => r.id)).size, records.length);
  assert.ok(records.every((r) => !['letter', 'locked-letter'].includes(r.type)));
});
test('chunking preserves source boundaries and includes overlap', () => {
  assert.deepEqual(chunkText('one two three four five six seven', 4, 2), ['one two three four', 'three four five six', 'five six seven']);
  assert.ok(makeChunks(records).every((r) => r.sourceRef));
});
test('BM25 retrieves a specific known synthetic recipe', () => {
  const hits = bm25Search(makeChunks(records), 'sage butter rigatoni', 5);
  assert.equal(hits[0].chunk.sourceRef, 'recipe:401');
});
test('date and section filters do not leak unrelated sources', () => {
  const matches = eligible(makeChunks(records), {section:'recipes',from:'2026-06-01',to:'2026-09-01'});
  assert.ok(matches.length > 0);
  assert.ok(matches.every((hit) => hit.section === 'recipes' && hit.date >= '2026-06-01' && hit.date <= '2026-09-01'));
});
test('cosine similarity and RRF are deterministic', () => {
  assert.equal(cosine([1,0],[1,0]),1);
  assert.equal(cosine([1,0],[0,1]),0);
  assert.ok(tokenize('The new CITY').includes('city'));
  const one={chunk:{id:'1'},score:1}, two={chunk:{id:'2'},score:1};
  assert.equal(reciprocalRankFusion([[one,two],[one]],5)[0].chunk.id,'1');
});
test('keyword mode works without Ollama and returns provenance', async () => {
  const service=createSearchService({records,embedder:{model:'fake',embed:async()=>{throw Error('no Ollama')}}});
  const response=await service.search({query:'sage butter pasta',mode:'keyword'});
  assert.equal(response.results[0].source_ref,'recipe:401');
  assert.equal(response.metadata.generated_answer,false);
});
test('semantic and hybrid modes work with a deterministic fake embedder', async (t) => {
  // Fake vectors verify pipeline mechanics only; they are NOT actual model quality metrics.
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atelier-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const filepath=path.join(dir,'index.json');
  const embedder={model:'fake-test-model',embed:async(texts)=>texts.map((s)=>[
    /sage|butter|pasta|rigatoni/i.test(s)?1:0,
    /friend|trust|honest/i.test(s)?1:0,
    /move|home|apartment|neighborhood/i.test(s)?1:0,
    0.01,
  ])};
  const service=createSearchService({records,embedder,indexFile:filepath});
  assert.equal(service.indexStatus().ready,false);
  await buildEmbeddingIndex(service.chunks,service.sourceHash,embedder,{outFile:filepath,batchSize:7});
  assert.equal(loadEmbeddingIndex(service.chunks,service.sourceHash,embedder,filepath).index.items.length,service.chunks.length);
  assert.equal(service.indexStatus().ready,true);
  const semantic=await service.search({query:'sage butter pasta',mode:'semantic',k:5});
  assert.ok(semantic.results.some((r)=>r.source_ref==='recipe:401'));
  const hybrid=await service.search({query:'sage butter pasta',mode:'hybrid',k:5});
  assert.ok(hybrid.results.some((r)=>r.source_ref==='recipe:401'));
  assert.equal(hybrid.metadata.model,'fake-test-model');
});
test('index detects changes to corpus',async(t)=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atelier-stale-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'index.json');
  const embedder={model:'fake',embed:async(texts)=>texts.map(()=>[1,0])};
  const chunks=makeChunks(records); const hash=fingerprint(chunks);
  await buildEmbeddingIndex(chunks,hash,embedder,{outFile:file});
  assert.throws(()=>loadEmbeddingIndex(chunks,hash+'different',embedder,file),/stale/);
});
