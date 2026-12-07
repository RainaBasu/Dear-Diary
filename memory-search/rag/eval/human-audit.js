#!/usr/bin/env node
'use strict';
// Blind human annotation and judge–human agreement.
//
//   node memory-search/rag/eval/human-audit.js export [--run=<rag-eval json>] [--out=<dir>]
//       Writes a BLIND annotation package. The files to annotate contain no judge verdicts and no
//       AI-authored labels, and every human_* column is EMPTY. The answer key is written separately.
//   node memory-search/rag/eval/human-audit.js agreement --labels=<annotation dir>
//       Reads the human-filled CSVs and computes agreement (raw + Cohen's kappa). It refuses to run
//       when no human labels are present. This tool never writes human labels itself.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadRecords } = require('../../src/corpus');

const BENCH = path.join(__dirname, '..', '..', 'benchmarks', 'rag');
const LABELS = {
  human_correctness: ['correct', 'partially_correct', 'incorrect', 'na'],
  human_answer_relevance: ['relevant', 'partially_relevant', 'not_relevant', 'na'],
  human_abstention_appropriate: ['yes', 'no'],
  human_reference_correct: ['yes', 'no'],
  human_support: ['supported', 'partially_supported', 'not_supported'],
  human_relevance: ['relevant', 'partially_relevant', 'not_relevant'],
  human_label: ['supported', 'partially_supported', 'not_supported', 'correct', 'partially_correct', 'incorrect'],
};
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const arg = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : undefined; };

// ---------- CSV (RFC 4180) ----------
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const toCsv = (header, rows) => [header.map(csvCell).join(','), ...rows.map((r) => header.map((h) => csvCell(r[h])).join(','))].join('\n') + '\n';
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [header, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

// ---------- agreement statistics ----------
function cohensKappa(pairs) {
  const n = pairs.length;
  if (!n) return { n: 0, agreement: null, kappa: null };
  const labels = [...new Set(pairs.flat())];
  const po = pairs.filter(([a, b]) => a === b).length / n;
  const pe = labels.reduce((s, l) => s + (pairs.filter(([a]) => a === l).length / n) * (pairs.filter(([, b]) => b === l).length / n), 0);
  const confusion = {};
  for (const [a, b] of pairs) confusion[`${a} | ${b}`] = (confusion[`${a} | ${b}`] || 0) + 1;
  return { n, agreement: Number(po.toFixed(4)), kappa: pe === 1 ? null : Number(((po - pe) / (1 - pe)).toFixed(4)), confusion };
}

// ---------- export ----------
function shuffleKey(id) { return sha(`blind-order-v1:${id}`); }

function exportPackage(runFile, outDir) {
  const run = JSON.parse(fs.readFileSync(runFile, 'utf8'));
  const runName = path.basename(runFile, '.json');
  const transcriptsFile = path.join(path.dirname(runFile), `judge-transcripts-${runName.replace(/^rag-eval-/, '')}.jsonl`);
  const judge = fs.existsSync(transcriptsFile) ? fs.readFileSync(transcriptsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const records = new Map([...loadRecords(), ...['adversarial-records.json', 'adversarial-dev.json', 'adversarial-challenge.json']
    .flatMap((f) => { const p = path.join(__dirname, '..', 'fixtures', f); return fs.existsSync(p) ? loadRecords(p) : []; })].map((r) => [r.id, r]));
  const passage = (id) => { const r = records.get(id); return r ? `[${id} · ${r.date}] ${r.title}. ${r.text}` : `[${id}] (unknown)`; };
  const opaque = (...parts) => `${runName.slice(0, 3)}-${sha(parts.join('|')).slice(0, 8)}`;

  const answers = []; const claims = []; const key = { run: runFile, answers: {}, claims: {} };
  for (const c of run.cases) {
    if (c.error) continue;
    const answered = c.status === 'answered';
    const aid = opaque(runName, c.id, 'answer');
    answers.push({ item_id: aid, question: c.question, reference_answer: c.reference_answer,
      system_output: answered ? c.answer.text : `[ABSTAINED] ${c.insufficient_evidence_reason || ''}`,
      evidence: (answered ? (c.citations || []) : (c.retrieved || []).map((r) => r.source_ref)).map(passage).join('\n\n'),
      evidence_shown: answered ? 'cited sources' : 'all retrieved sources (system abstained)',
      human_correctness: '', human_answer_relevance: '', human_abstention_appropriate: '', human_reference_correct: '', human_notes: '' });
    const jc = judge.find((e) => e.question_id === c.id && e.task === 'correctness');
    const jr = judge.find((e) => e.question_id === c.id && e.task === 'answer_relevance');
    key.answers[aid] = { question_id: c.id, category: c.category, expected: c.expected, system_status: c.status,
      judge_correctness: jc ? jc.verdict : null, judge_answer_relevance: jr ? jr.verdict : null };
    if (answered) c.answer.sentences.forEach((s, i) => {
      const cid = opaque(runName, c.id, 'claim', i);
      claims.push({ item_id: cid, question: c.question, claim: s.text, cited_evidence: s.citations.map(passage).join('\n\n'),
        human_support: '', human_relevance: '', human_notes: '' });
      const jf = judge.find((e) => e.question_id === c.id && e.task === 'faithfulness' && e.sentence_index === i);
      const jrel = judge.find((e) => e.question_id === c.id && e.task === 'relevance' && e.sentence_index === i);
      key.claims[cid] = { question_id: c.id, sentence_index: i, judge_faithfulness: jf ? jf.verdict : null, judge_relevance: jrel ? jrel.verdict : null };
    });
  }
  const calib = JSON.parse(fs.readFileSync(path.join(__dirname, 'judge-calibration.json'), 'utf8'));
  const calibResults = fs.existsSync(path.join(BENCH, 'judge-calibration-results.json')) ? JSON.parse(fs.readFileSync(path.join(BENCH, 'judge-calibration-results.json'), 'utf8')) : null;
  const calibration = calib.cases.map((c) => ({ item_id: `cal-${sha(`cal|${c.id}`).slice(0, 8)}`, task: c.task,
    question: c.question || '', claim_or_answer: c.claim || c.answer, reference_answer: c.reference || '',
    evidence: (c.sources || []).map(passage).join('\n\n'), allowed_labels: c.task === 'faithfulness' ? 'supported | partially_supported | not_supported' : 'correct | partially_correct | incorrect',
    human_label: '', human_notes: '' }));
  key.calibration = Object.fromEntries(calib.cases.map((c, i) => [calibration[i].item_id, { case_id: c.id, ai_reference_label: c.reference_label,
    judge_verdict: calibResults ? (calibResults.cases.find((x) => x.id === c.id) || {}).judge_verdict : null }]));

  const order = (rows) => rows.sort((a, b) => shuffleKey(a.item_id).localeCompare(shuffleKey(b.item_id)));
  fs.mkdirSync(outDir, { recursive: true });
  const files = {
    'answers-blind.csv': toCsv(['item_id', 'question', 'reference_answer', 'system_output', 'evidence_shown', 'evidence', 'human_correctness', 'human_answer_relevance', 'human_abstention_appropriate', 'human_reference_correct', 'human_notes'], order(answers)),
    'claims-blind.csv': toCsv(['item_id', 'question', 'claim', 'cited_evidence', 'human_support', 'human_relevance', 'human_notes'], order(claims)),
    'calibration-blind.csv': toCsv(['item_id', 'task', 'question', 'claim_or_answer', 'reference_answer', 'evidence', 'allowed_labels', 'human_label', 'human_notes'], order(calibration)),
  };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), text);
  fs.writeFileSync(path.join(outDir, 'KEY-do-not-open-before-annotating.json'), JSON.stringify(key, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ created_at: new Date().toISOString(), source_run: path.relative(path.join(BENCH, '..', '..', '..'), runFile),
    source_run_sha256: sha(fs.readFileSync(runFile)), blank_files_sha256: Object.fromEntries(Object.entries(files).map(([n, t]) => [n, sha(t)])),
    counts: { answers: answers.length, claims: claims.length, calibration: calibration.length },
    statement: 'Every human_* column was written empty by this tool. Labels must come from a human annotator who has not opened the key file.' }, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'INSTRUCTIONS.md'), INSTRUCTIONS);
  return { outDir, answers: answers.length, claims: claims.length, calibration: calibration.length };
}

const INSTRUCTIONS = `# Blind annotation instructions

Fill in the empty \`human_*\` columns of the three CSV files (a spreadsheet app is fine; keep the CSV format and do not change \`item_id\`).
Do **not** open \`KEY-do-not-open-before-annotating.json\` until you have finished: it contains the judge verdicts and the AI-authored labels.
Judge only from the evidence text shown in each row. All records are fictional.

## answers-blind.csv (one row per question)
- \`human_correctness\`: correct | partially_correct | incorrect | na. Does the system output answer the question correctly, given the reference and the evidence? Use \`na\` when the system abstained.
- \`human_answer_relevance\`: relevant | partially_relevant | not_relevant | na. Does everything in the output address *this* question (the same event, person, place and time)? Use \`na\` when the system abstained.
- \`human_abstention_appropriate\`: yes | no. Was answering, or abstaining, the right behaviour given the evidence shown?
- \`human_reference_correct\`: yes | no. Is the AI-authored reference answer itself correct?

## claims-blind.csv (one row per answer sentence)
- \`human_support\`: supported | partially_supported | not_supported. Does the cited evidence state this claim, including any link it makes between people, events, places or times?
- \`human_relevance\`: relevant | partially_relevant | not_relevant. Does the claim help answer the question?

## calibration-blind.csv
- \`human_label\`: use the label set given in \`allowed_labels\` for that row.

Leave a cell empty to skip an item; it is then excluded from agreement. When you are done:

\`\`\`bash
npm run rag:human:agreement -- --labels=<this folder>
\`\`\`
`;

// ---------- agreement ----------
function agreement(dir) {
  const key = JSON.parse(fs.readFileSync(path.join(dir, 'KEY-do-not-open-before-annotating.json'), 'utf8'));
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? parseCsv(fs.readFileSync(path.join(dir, f), 'utf8')) : []);
  const answers = read('answers-blind.csv'), claims = read('claims-blind.csv'), calib = read('calibration-blind.csv');
  const filled = [...answers, ...claims, ...calib].filter((r) => Object.entries(r).some(([k, v]) => k.startsWith('human_') && k !== 'human_notes' && v));
  if (!filled.length) throw new Error('No human labels found: every human_* column is empty. Annotate the CSV files first; this tool will not invent labels.');
  const problems = [];
  for (const r of [...answers, ...claims, ...calib]) for (const [k, v] of Object.entries(r)) {
    if (!k.startsWith('human_') || k === 'human_notes' || !v) continue;
    if (!LABELS[k] || !LABELS[k].includes(v)) problems.push(`${r.item_id}.${k}="${v}"`);
  }
  if (problems.length) throw new Error(`Invalid label values: ${problems.slice(0, 10).join(', ')}${problems.length > 10 ? ' …' : ''}`);

  const cmp = (name, rows, humanField, otherFn) => {
    const pairs = rows.filter((r) => r[humanField] && r[humanField] !== 'na').map((r) => [otherFn(r), r[humanField]]).filter(([o]) => o);
    return { name, ...cohensKappa(pairs) };
  };
  const comparisons = [
    cmp('LLM judge faithfulness vs human support (claims)', claims, 'human_support', (r) => key.claims[r.item_id]?.judge_faithfulness),
    cmp('LLM judge relevance vs human relevance (claims)', claims, 'human_relevance', (r) => key.claims[r.item_id]?.judge_relevance),
    cmp('LLM judge correctness vs human correctness (answers)', answers, 'human_correctness', (r) => key.answers[r.item_id]?.judge_correctness),
    cmp('LLM judge answer relevance vs human answer relevance (answers)', answers, 'human_answer_relevance', (r) => key.answers[r.item_id]?.judge_answer_relevance),
    cmp('System answer/abstain decision vs human "appropriate" (answers)', answers, 'human_abstention_appropriate', () => 'yes'),
    cmp('AI-authored expected behaviour vs human view of the system decision', answers, 'human_abstention_appropriate', (r) => { const k = key.answers[r.item_id]; return k ? ((k.expected === 'answer') === (k.system_status === 'answered') ? 'yes' : 'no') : null; }),
    cmp('AI-authored calibration labels vs human (calibration)', calib, 'human_label', (r) => key.calibration[r.item_id]?.ai_reference_label),
    cmp('LLM judge vs human (calibration)', calib, 'human_label', (r) => key.calibration[r.item_id]?.judge_verdict),
  ].filter((c) => c.n > 0);
  const refOk = answers.filter((r) => r.human_reference_correct);
  const labelsHash = sha([answers, claims, calib].map((x) => JSON.stringify(x)).join('|'));
  const out = { generated_at: new Date().toISOString(), provenance: 'Human labels supplied by the user in the annotation folder; this tool only compares them.',
    labels_file: path.relative(process.cwd(), dir), labels_sha256: labelsHash, labelled_items: filled.length, key_run: key.run,
    ai_reference_answers_judged_correct_by_human: refOk.length ? `${refOk.filter((r) => r.human_reference_correct === 'yes').length}/${refOk.length}` : null,
    comparisons };
  fs.writeFileSync(path.join(dir, 'human-agreement-results.json'), JSON.stringify(out, null, 2) + '\n');
  return out;
}

module.exports = { parseCsv, toCsv, cohensKappa, exportPackage, agreement };

if (require.main === module) {
  const cmd = process.argv[2];
  try {
    if (cmd === 'export') {
      const runs = arg('run') ? [arg('run')] : [
        path.join(BENCH, 'rag-eval-heldout.json'),
        path.join(BENCH, 'step2.5', 'rag-eval-original-heldout.json'),
        path.join(BENCH, 'step2.5', 'rag-eval-challenge.json'),
      ].filter((p) => fs.existsSync(p));
      for (const r of runs) {
        const name = path.relative(BENCH, r).replace(/\.json$/, '').replace(/[\\/]/g, '__');
        const res = exportPackage(r, arg('out') || path.join(BENCH, 'human-annotation', name));
        console.log(`Blind package: ${path.relative(process.cwd(), res.outDir)} (${res.answers} answers, ${res.claims} claims, ${res.calibration} calibration items). All human_* fields are empty.`);
      }
    } else if (cmd === 'agreement') {
      if (!arg('labels')) throw new Error('Pass --labels=<annotation folder>');
      const out = agreement(arg('labels'));
      console.log(`Human-labelled items: ${out.labelled_items}`);
      for (const c of out.comparisons) console.log(`  ${c.name}: n=${c.n} agreement=${c.agreement} kappa=${c.kappa}`);
    } else throw new Error('Usage: human-audit.js export [--run=...] [--out=...] | agreement --labels=<folder>');
  } catch (err) { console.error(`Human audit: ${err.message}`); process.exitCode = 1; }
}
