'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadRecords } = require('../src/corpus');
const { createSearchService } = require('../src/search-service');

test('every evaluation relevance label refers to a real public-demo source', () => {
  const valid = new Set(loadRecords().map((r) => r.id));
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'eval-queries.json'), 'utf8'));
  assert.ok(cases.length >= 10);
  for (const item of cases) {
    assert.ok(item.query && item.relevant.length, item.id);
    for (const id of item.relevant) assert.ok(valid.has(id), `Unknown qrel ${id}`);
  }
});
test('invalid modes and overly broad dates reject with 400',async()=>{
  const service = createSearchService();
  await assert.rejects(()=>service.search({query:'test',mode:'unsupported'}),/mode/);
  await assert.rejects(()=>service.search({query:'test',from:'2026-12-01',to:'2026-01-01'}),/date/);
  await assert.rejects(()=>service.search({query:'test',k:200}),/k must/);
});
test('keyword evaluation is deterministic across runs',async()=>{
  const service = createSearchService();
  const a = await service.search({query:'sage butter pasta',mode:'keyword'});
  const b = await service.search({query:'sage butter pasta',mode:'keyword'});
  assert.deepEqual(a,b);
});
