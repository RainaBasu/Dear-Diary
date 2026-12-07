'use strict';
// Registry of the fictional corpora the Memory Atelier can serve. Each corpus has its own
// records file and its own embedding index, so building one never touches the other.
//
// The selector applies only to the browser API (router.js) and the CLI (cli.js). The library
// defaults in search-service.js remain the original demo corpus, so the benchmark and
// evaluation scripts cannot be pointed at another corpus by accident.
const path = require('node:path');
const { DEMO_FILE } = require('./corpus');
const { INDEX_FILE } = require('./index-store');

const DEMO_DIR = path.join(__dirname, '..', 'demo');
const CACHE_DIR = path.join(__dirname, '..', '.cache');

const CORPORA = Object.freeze({
  demo: Object.freeze({
    key: 'demo',
    id: 'synthetic-demo', // unchanged identifier, as recorded in existing reports
    label: 'Original synthetic demo',
    file: DEMO_FILE,
    indexFile: INDEX_FILE,
    hasEvalSet: true,
  }),
  'manual-test': Object.freeze({
    key: 'manual-test',
    id: 'manual-test',
    label: 'Manual-test dataset',
    file: path.join(DEMO_DIR, 'manual-test-memories.json'),
    indexFile: path.join(CACHE_DIR, 'manual-test-index.json'),
    hasEvalSet: false, // deliberately no automated labels; tested by hand
  }),
});

const DEFAULT_CORPUS = 'demo';

function resolveCorpus(key) {
  const k = key === undefined || key === null || key === '' ? DEFAULT_CORPUS : String(key);
  const corpus = CORPORA[k];
  if (!corpus) {
    throw Object.assign(new Error(`Unknown corpus '${k}'. Use one of: ${Object.keys(CORPORA).join(', ')}`), { status: 400, code: 'bad_corpus' });
  }
  return corpus;
}

/** Default corpus for the server and CLI: MEMORY_CORPUS env var, falling back to the original demo. */
function configuredCorpus(env = process.env) {
  return resolveCorpus(env.MEMORY_CORPUS);
}

/** Options for createSearchService() that bind it to one corpus's records and index. */
function serviceOptions(corpus) {
  const { loadRecords } = require('./corpus');
  return { records: loadRecords(corpus.file), indexFile: corpus.indexFile, corpus: corpus.id };
}

module.exports = { CORPORA, DEFAULT_CORPUS, resolveCorpus, configuredCorpus, serviceOptions };
