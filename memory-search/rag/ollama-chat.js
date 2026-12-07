'use strict';
// Minimal client for Ollama's /api/chat endpoint (non-streaming, structured outputs).

class OllamaError extends Error {
  constructor(message, { status = 503, code = 'ollama_error', model } = {}) {
    super(message);
    this.name = 'OllamaError';
    this.status = status;
    this.code = code;
    this.model = model;
  }
}

function createChatClient({ model, baseUrl = 'http://127.0.0.1:11434', options = {}, think, timeoutMs = 120000, fetchImpl = globalThis.fetch } = {}) {
  if (!model) throw new Error('A chat model name is required');
  const root = baseUrl.replace(/\/$/, '');

  async function request(pathname, init, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetchImpl(`${root}${pathname}`, { ...init, signal: controller.signal });
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new OllamaError(`Ollama model '${model}' did not respond within ${ms} ms`, { status: 504, code: 'ollama_timeout', model });
      }
      throw new OllamaError(`Cannot reach Ollama at ${root}. Start the Ollama app or run 'ollama serve'.`, { code: 'ollama_unreachable', model });
    } finally {
      clearTimeout(timer);
    }
  }

  async function chat({ system, user, schema }) {
    const body = { model, stream: false, options, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
    if (schema) body.format = schema;
    if (think !== undefined) body.think = think;
    const started = Date.now();
    const response = await request('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs);
    let data;
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) {
      const detail = typeof data.error === 'string' ? data.error : `HTTP ${response.status}`;
      if (response.status === 404 || /not found/i.test(detail)) {
        throw new OllamaError(`Ollama model '${model}' is not installed. Run: ollama pull ${model}`, { code: 'model_not_found', model });
      }
      throw new OllamaError(`Ollama error for '${model}': ${detail}`, { status: 502, code: 'ollama_error', model });
    }
    const content = data.message && typeof data.message.content === 'string' ? data.message.content : null;
    if (content === null) throw new OllamaError(`Ollama returned no message content for '${model}'`, { status: 502, code: 'ollama_bad_response', model });
    const ns = (x) => (Number.isFinite(x) ? Math.round(x / 1e6) : null);
    return {
      content,
      model: data.model || model,
      done_reason: data.done_reason || null,
      usage: {
        prompt_tokens: Number.isFinite(data.prompt_eval_count) ? data.prompt_eval_count : null,
        completion_tokens: Number.isFinite(data.eval_count) ? data.eval_count : null,
      },
      timing_ms: { wall: Date.now() - started, ollama_total: ns(data.total_duration), load: ns(data.load_duration),
        prompt_eval: ns(data.prompt_eval_duration), eval: ns(data.eval_duration) },
    };
  }

  // Lightweight availability check used by /status and error messages.
  async function check() {
    try {
      const response = await request('/api/tags', { method: 'GET' }, 3000);
      if (!response.ok) return { available: false, reason: `Ollama returned HTTP ${response.status}` };
      const data = await response.json();
      const names = (data.models || []).map((m) => m.name);
      const wanted = model.includes(':') ? model : `${model}:latest`;
      const found = (data.models || []).find((m) => m.name === wanted || m.name === model);
      return found
        ? { available: true, digest: found.digest || null, parameter_size: found.details?.parameter_size || null }
        : { available: false, reason: `Model '${model}' is not installed. Run: ollama pull ${model}`, installed: names };
    } catch (err) {
      return { available: false, reason: err.message };
    }
  }

  return { model, options, think, chat, check };
}

module.exports = { createChatClient, OllamaError };
