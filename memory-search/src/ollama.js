'use strict';
const DEFAULT_MODEL = process.env.EMBED_MODEL || 'embeddinggemma';
const DEFAULT_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

function createEmbedder({ model = DEFAULT_MODEL, baseUrl = DEFAULT_URL, fetchImpl = globalThis.fetch } = {}) {
  return {
    model,
    async embed(texts) {
      if (!Array.isArray(texts) || !texts.length || texts.some((t) => typeof t !== 'string')) {
        throw new Error('Expected a nonempty array of strings');
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120000);
      try {
        const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/embed`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, input: texts }), signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}; check that you ran 'ollama pull ${model}'`);
        const data = await response.json();
        const vectors = data.embeddings;
        if (!Array.isArray(vectors) || vectors.length !== texts.length || vectors.some((v) => !Array.isArray(v) || !v.length || v.some((n) => !Number.isFinite(n)))) {
          throw new Error('Invalid embedding response from Ollama');
        }
        return vectors;
      } catch (err) {
        if (err.cause || err.name === 'TypeError') {
          throw new Error(`Cannot reach Ollama at ${baseUrl}; start Ollama and pull ${model}`);
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
module.exports = { createEmbedder };
