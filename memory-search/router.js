'use strict';
const path = require('node:path');
const express = require('express');
const { createSearchService } = require('./src/search-service');
const { createRagService } = require('./rag/rag-service');
const { CORPORA, configuredCorpus, resolveCorpus, serviceOptions } = require('./src/corpora');

// Corpus selection: each request may pass `corpus` (query string, or JSON body for /ask).
// Without it, the server default applies: MEMORY_CORPUS env var, else the original demo.
// Every corpus has its own records file and its own embedding index (see src/corpora.js).
function createRouter({ searchService, ragService, defaultCorpus = configuredCorpus().key } = {}) {
  const router = express.Router();
  const fail = (res, err) => res.status(err.status || 502).json({ error: err.message, code: err.code || 'error' });
  const services = new Map();
  // Injected services (tests) stand in for the default corpus.
  if (searchService) services.set(defaultCorpus, { searchService, rag: ragService || createRagService({ searchService }) });

  function forCorpus(key) {
    const corpus = resolveCorpus(key === undefined || key === '' ? defaultCorpus : key);
    if (!services.has(corpus.key)) {
      const s = createSearchService(serviceOptions(corpus));
      services.set(corpus.key, { searchService: s, rag: corpus.key === defaultCorpus && ragService ? ragService : createRagService({ searchService: s }) });
    }
    return { corpus, ...services.get(corpus.key) };
  }
  const describe = (corpus, s) => ({ key: corpus.key, id: corpus.id, label: corpus.label, file: `memory-search/demo/${path.basename(corpus.file)}`, sourceCount: s.records.length });

  router.get('/corpora', (_req, res) => {
    res.json({ default: defaultCorpus, corpora: Object.values(CORPORA).map((c) => ({ key: c.key, id: c.id, label: c.label })) });
  });

  router.get('/status', async (req, res) => {
    let ctx;
    try { ctx = forCorpus(req.query.corpus); } catch (err) { return fail(res, err); }
    const { corpus, searchService: s, rag } = ctx;
    const generation = await rag.status();
    res.json({ corpus: s.corpus || corpus.id, corpusInfo: describe(corpus, s), defaultCorpus,
      sourceCount: s.records.length,
      chunkCount: s.chunks.length, modes: ['keyword', 'semantic', 'hybrid'],
      sections: [...new Set(s.records.map((r) => r.section))],
      semanticIndex: s.indexStatus(),
      generationEnabled: Boolean(generation.available),
      generation: { model: rag.generator.model, retrieval: 'semantic', ...generation } });
  });

  router.get('/', async (req, res) => {
    try {
      const { searchService: s } = forCorpus(req.query.corpus);
      const result = await s.search({
        query: req.query.q, mode: req.query.mode || 'keyword',
        section: req.query.section || '', from: req.query.from || '', to: req.query.to || '',
        k: req.query.k === undefined ? 5 : Number(req.query.k),
      });
      res.json(result);
    } catch (err) { fail(res, err); }
  });

  // Original synthetic record, used by citation links in the browser.
  router.get('/records/:id', (req, res) => {
    let s;
    try { ({ searchService: s } = forCorpus(req.query.corpus)); } catch (err) { return fail(res, err); }
    const record = s.records.find((r) => r.id === req.params.id);
    if (!record) return res.status(404).json({ error: 'Unknown synthetic source ID', code: 'not_found' });
    const { id, type, section, date, title, text } = record;
    res.json({ id, type, section, date, title, text, synthetic: true, corpus: s.corpus });
  });

  // Grounded RAG answer with citations.
  router.post('/ask', async (req, res) => {
    try {
      const body = req.body || {};
      const { rag } = forCorpus(body.corpus);
      const result = await rag.ask({ question: body.question, k: body.k === undefined ? undefined : Number(body.k) });
      res.json(result);
    } catch (err) { fail(res, err); }
  });

  return router;
}

const router = createRouter();
router.createRouter = createRouter;
module.exports = router;
