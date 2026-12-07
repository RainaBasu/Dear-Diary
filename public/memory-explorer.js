'use strict';
const form = document.getElementById('searchForm');
const resultsList = document.getElementById('resultsList');
const count = document.getElementById('count');
const errorBox = document.getElementById('error');
const indexState = document.getElementById('indexState');
const $ = (id) => document.getElementById(id);

// ---------- Active dataset (corpus) ----------
// Every API call carries ?corpus= (or body.corpus). The choice is kept in the URL and, as a
// per-browser convenience, in localStorage. The server default is used when neither is set.
const CORPUS_KEY = 'memoryAtelier.corpus';
let corpus = new URLSearchParams(location.search).get('corpus') || (() => { try { return localStorage.getItem(CORPUS_KEY); } catch { return null; } })() || '';
const SECTION_LABELS = { daybook: 'Daybook', musings: 'Musings', faith: 'Faith', detours: 'Detours', forecasts: 'Forecasts', sankalpa: 'Sankalpa', recipes: 'Recipes' };
function setSections(sections) {
  const select = $('section'); const current = select.value;
  select.replaceChildren(new Option('All sections', ''));
  for (const s of sections) select.append(new Option(SECTION_LABELS[s] || s, s));
  select.value = sections.includes(current) ? current : '';
}
function showCorpus(info) {
  const manual = info.key !== 'demo';
  $('corpus').value = info.key;
  $('corpusName').textContent = info.label;
  $('corpusDetail').textContent = `${info.sourceCount} fictional records · ${info.file}`;
  $('corpusBadge').classList.toggle('manual', manual);
  $('sourceFile').textContent = info.file;
  document.title = `Memory Atelier · ${info.label}`;
  for (const n of document.querySelectorAll('.demo-only')) n.hidden = manual;
  for (const id of ['query', 'question']) { const input = $(id); if (manual && input.value === input.dataset.demoValue) input.value = ''; }
}
function resetOutputs() {
  resultsList.replaceChildren(); const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Run a search to see grounded source passages.'; resultsList.append(p);
  count.textContent = ''; errorBox.hidden = true;
  $('answerArea').replaceChildren(); const a = document.createElement('p'); a.className = 'muted'; a.textContent = 'Ask a question to see a cited answer.'; $('answerArea').append(a);
  $('askMeta').textContent = ''; $('askError').hidden = true;
}
function renderResults(data) {
  resultsList.replaceChildren();
  count.textContent = `${data.results.length} results · ${data.total_sources} source records searched · ${data.mode}`;
  if (!data.results.length) {
    const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Nothing matched. Try another phrase or remove filters.';
    resultsList.append(p); return;
  }
  for (const result of data.results) {
    const card = document.createElement('article'); card.className = 'result-card';
    const header = document.createElement('header');
    const title = document.createElement('h3'); title.textContent = result.title;
    const meta = document.createElement('span'); meta.className = 'result-meta'; meta.textContent = `${result.section} · ${result.date}`;
    header.append(title, meta);
    const p = document.createElement('p'); p.textContent = result.excerpt;
    const ref = document.createElement('div'); ref.className = 'source';
    ref.textContent = `SOURCE ${result.source_ref} · score ${result.score.toFixed(4)} · synthetic data`;
    card.append(header, p, ref); resultsList.append(card);
  }
}
async function loadStatus() {
  try {
    const response = await fetch(`/api/memory-search/status?${new URLSearchParams(corpus ? { corpus } : {})}`);
    const data = await response.json();
    if (data.code === 'bad_corpus' && corpus) { corpus = ''; return loadStatus(); } // stale saved choice → server default
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    corpus = data.corpusInfo.key;
    showCorpus(data.corpusInfo); setSections(data.sections || []);
    const indexCmd = corpus === 'demo' ? 'npm run search:index' : `npm run search:index -- --corpus=${corpus}`;
    indexState.textContent = data.semanticIndex.ready ? 'Semantic index ready' : `Keyword search ready · build the embedding index for semantic (${indexCmd})`;
    const gen = data.generation || {};
    $('genState').textContent = !data.semanticIndex.ready ? `Needs the semantic index (${indexCmd})`
      : gen.available ? `Local model ready · ${gen.model}` : (gen.reason || 'Generation model unavailable');
  } catch (error) { indexState.textContent = `API unavailable: ${error.message}`; $('genState').textContent = 'API unavailable'; $('corpusName').textContent = 'unavailable'; }
}
$('corpus').addEventListener('change', () => {
  corpus = $('corpus').value;
  try { localStorage.setItem(CORPUS_KEY, corpus); } catch { /* storage unavailable */ }
  const url = new URL(location.href); url.searchParams.set('corpus', corpus); history.replaceState(null, '', url);
  resetOutputs(); indexState.textContent = 'Checking index…'; $('genState').textContent = 'Checking model…';
  loadStatus();
});
form.addEventListener('submit', async (event) => {
  event.preventDefault(); errorBox.hidden = true;
  const params = new URLSearchParams({q:$('query').value.trim(),mode:$('mode').value,k:'5',corpus});
  const asked = corpus;
  for (const id of ['section','from','to']) if ($(id).value) params.set(id,$(id).value);
  if (!params.get('q')) return;
  count.textContent = 'Searching…';
  try {
    const response = await fetch(`/api/memory-search?${params}`);
    const data = await response.json();
    if (asked !== corpus) return; // dataset switched while the request was in flight
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    renderResults(data);
  } catch (error) {
    count.textContent = ''; errorBox.textContent = error.message; errorBox.hidden = false;
  }
});
loadStatus();

// ---------- Mode tabs ----------
const tabs = [['tabSearch', 'searchView'], ['tabAsk', 'askView']];
function selectTab(tabId) {
  for (const [t, view] of tabs) {
    const on = t === tabId;
    $(t).setAttribute('aria-selected', String(on)); $(t).tabIndex = on ? 0 : -1; $(view).hidden = !on;
  }
}
for (const [t] of tabs) $(t).addEventListener('click', () => selectTab(t));
document.querySelector('.mode-tabs').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const next = document.activeElement.id === 'tabSearch' ? 'tabAsk' : 'tabSearch';
  selectTab(next); $(next).focus();
});

// ---------- Citation dialog: shows the original synthetic record ----------
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
async function openSource(id) {
  const dialog = $('sourceDialog');
  $('sourceMeta').textContent = id; $('sourceTitle').textContent = 'Loading…'; $('sourceText').textContent = '';
  if (!dialog.open) dialog.showModal();
  try {
    const response = await fetch(`/api/memory-search/records/${encodeURIComponent(id)}?${new URLSearchParams({ corpus })}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    $('sourceMeta').textContent = `${data.id} · ${data.section} · ${data.date}`;
    $('sourceTitle').textContent = data.title; $('sourceText').textContent = data.text;
  } catch (error) { $('sourceTitle').textContent = 'Could not load this source'; $('sourceText').textContent = error.message; }
}
function citeButton(id, number) {
  const b = el('button', 'cite', `[${number}]`); b.type = 'button';
  b.title = `Open source ${id}`; b.setAttribute('aria-label', `Source ${number}: ${id}`);
  b.addEventListener('click', () => openSource(id));
  return b;
}

// ---------- Ask the Atelier ----------
const REMOVAL_REASONS = {
  not_supported_by_citation: 'its cited record does not state it',
  does_not_answer_question: 'it does not answer this question',
  question_constraint_not_met: 'its cited record is about a different event, place or person',
  answer_misses_question_constraint: 'the answer did not cover everything the question names',
  outside_question_time_constraint: 'its cited record is from a different time than the question asks about',
  verification_failed: 'it could not be verified',
};
function renderVerification(v) {
  const box = el('details', 'verify');
  const removed = v.removed_claims || [];
  box.append(el('summary', '', `Verification · ${v.version} · ${v.model}${removed.length ? ` · ${removed.length} statement(s) withheld` : ''}`));
  const list = el('ul');
  const item = (text) => list.append(el('li', '', text));
  if (v.premise) {
    if (v.premise.failed_check) item('Question assumptions: the check returned malformed output, so it was skipped (later checks still apply).');
    else if (!v.premise.pass) item(`Question assumption contradicted by a record: ${v.premise.contradicted.join('; ')}.`);
    else item(`Question assumptions: no contradiction found${v.premise.unsupported.length ? ` (not confirmed before answering: ${v.premise.unsupported.join('; ')})` : ''}.`);
  }
  if (v.question_constraints && v.question_constraints.length) item(`The question names: ${v.question_constraints.join(', ')}${v.uncovered_constraints && v.uncovered_constraints.length ? `; not covered by the cited records: ${v.uncovered_constraints.join(', ')}` : ''}.`);
  for (const c of removed) item(`Withheld “${c.text}” because ${c.removed_because.map((r) => REMOVAL_REASONS[r] || r).join(' and ')}.`);
  box.append(list);
  return box;
}

function renderAnswer(data) {
  const area = $('answerArea'); area.replaceChildren();
  const card = el('article', 'answer-card');
  card.append(el('p', 'answer-q', `“${data.question}”`));
  const numbers = new Map(data.retrieved.map((r, i) => [r.source_ref, i + 1]));
  if (data.status === 'answered') {
    card.append(el('span', 'badge ok', 'Grounded answer'));
    const p = el('p', 'answer-text');
    for (const s of data.answer.sentences) {
      p.append(document.createTextNode(`${s.text} `));
      for (const id of s.citations) p.append(citeButton(id, numbers.get(id)));
      p.append(document.createTextNode(' '));
    }
    card.append(p);
  } else {
    card.append(el('span', 'badge warn', 'Insufficient evidence'));
    const box = el('div', 'abstain');
    box.append(el('strong', '', 'The retrieved records do not support an answer. '), document.createTextNode(data.insufficient_evidence_reason || ''));
    card.append(box);
  }
  const g = data.guardrails || {};
  const notes = [];
  if (g.invalid_citations && g.invalid_citations.length) notes.push(`${g.invalid_citations.length} citation(s) to sources that were not retrieved were removed`);
  if (g.removed_unsupported_sentences && g.removed_unsupported_sentences.length) notes.push(`${g.removed_unsupported_sentences.length} uncited sentence(s) were withheld`);
  const flagged = data.retrieved.filter((r) => r.injection_flags && r.injection_flags.length);
  if (flagged.length) notes.push(`${flagged.length} retrieved record(s) contained instruction-like text, which was filtered before generation`);
  if (notes.length) card.append(el('p', 'guard', `Guardrails: ${notes.join('; ')}.`));
  const v = data.verification;
  if (v && v.mode !== 'off') card.append(renderVerification(v));

  const meta = el('div', 'meta-grid');
  const cell = (label, value) => { const d = el('div'); d.append(el('b', '', label), document.createTextNode(value)); meta.append(d); };
  cell('Retrieval', `${data.retrieval.method} · top ${data.retrieval.k} · ${data.retrieval.embed_model}`);
  cell('Model', `${data.model.generator} · prompt ${data.model.prompt_version}`);
  cell('Latency', `${(data.latency_ms.total / 1000).toFixed(2)} s (retrieval ${data.latency_ms.retrieval} ms, generation ${data.latency_ms.generation} ms, verification ${data.latency_ms.verification || 0} ms)`);
  cell('Tokens', data.usage.prompt_tokens === null ? 'not reported' : `${data.usage.prompt_tokens} in · ${data.usage.completion_tokens} out`);
  card.append(meta);

  const sources = el('div', 'sources');
  sources.append(el('h3', '', 'Retrieved sources'));
  for (const r of data.retrieved) {
    const row = el('div', 'source-row');
    row.append(citeButton(r.source_ref, numbers.get(r.source_ref)));
    const body = el('div');
    const link = el('button', 'link', r.title); link.type = 'button'; link.addEventListener('click', () => openSource(r.source_ref));
    body.append(link, el('span', 'muted', `${r.source_ref} · ${r.section} · ${r.date} · cosine ${r.score.toFixed(3)}`));
    if (r.cited) body.append(el('span', 'badge ok', 'cited'));
    if (r.injection_flags && r.injection_flags.length) body.append(document.createTextNode(' '), el('span', 'badge flag', 'instruction-like text filtered'));
    row.append(body); sources.append(row);
  }
  card.append(sources);
  area.append(card);
  $('askMeta').textContent = `${data.model.generator} · ${(data.latency_ms.total / 1000).toFixed(2)} s`;
}

$('askForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const question = $('question').value.trim();
  if (!question) return;
  $('askError').hidden = true; $('askButton').disabled = true; $('askMeta').textContent = 'Retrieving and generating…';
  const asked = corpus;
  try {
    const response = await fetch('/api/memory-search/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, corpus }) });
    const data = await response.json();
    if (asked !== corpus) return; // dataset switched while the request was in flight
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    renderAnswer(data);
  } catch (error) {
    $('askMeta').textContent = ''; $('askError').textContent = error.message; $('askError').hidden = false;
  } finally { $('askButton').disabled = false; }
});
for (const chip of document.querySelectorAll('.chip')) chip.addEventListener('click', () => { $('question').value = chip.dataset.q; $('askForm').requestSubmit(); });
