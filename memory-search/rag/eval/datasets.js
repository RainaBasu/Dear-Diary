'use strict';
// Evaluation datasets and their corpora. Three datasets with different roles:
//   original  - the Step 2 questions (rag-questions.json), frozen; split=tune is part of development,
//               split=heldout is final reporting only (--confirm-heldout).
//   dev       - Step 2.5 development set: datasets/dev-questions.json PLUS the original tune split.
//               Every Step 2.5 change was made against this set.
//   challenge - datasets/challenge-questions.json, frozen (benchmarks/rag/challenge-freeze.json) before
//               the verifier was written; final evaluation only (--confirm-challenge).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadRecords, DEMO_FILE } = require('../../src/corpus');
const { assignSplits } = require('../../experiments/split');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT_ROOT = path.join(ROOT, '..');
const FIX = path.join(__dirname, '..', 'fixtures');
const FILES = {
  original: path.join(__dirname, 'rag-questions.json'),
  dev: path.join(__dirname, 'datasets', 'dev-questions.json'),
  challenge: path.join(__dirname, 'datasets', 'challenge-questions.json'),
};
const FREEZE_FILE = path.join(ROOT, 'benchmarks', 'rag', 'challenge-freeze.json');
const SPLIT_SALT = 'memory-atelier-rag-split-v1';

// Corpus name -> fixture files added to the public demo corpus, and its own embedding index in .cache.
const CORPORA = {
  demo: { fixtures: [], index: null },
  adversarial: { fixtures: [path.join(FIX, 'adversarial-records.json')], index: path.join(ROOT, '.cache', 'rag-adversarial-index.json') },
  'adversarial-dev': { fixtures: [path.join(FIX, 'adversarial-dev.json')], index: path.join(ROOT, '.cache', 'rag-adversarial-dev-index.json') },
  'adversarial-challenge': { fixtures: [path.join(FIX, 'adversarial-challenge.json')], index: path.join(ROOT, '.cache', 'rag-adversarial-challenge-index.json') },
};

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const rel = (file) => path.relative(PROJECT_ROOT, file).split(path.sep).join('/');

// Premise label for the original questions, which predate the field. Only the two clear cases are
// labelled; unanswerable and injection questions are left out of premise metrics (null).
function derivePremise(q) {
  if (q.premise) return q.premise;
  if (q.expected === 'answer') return 'supported';
  if (q.category === 'false_premise') return 'not_supported';
  return null;
}

function originalSplit(split) {
  const doc = JSON.parse(fs.readFileSync(FILES.original, 'utf8'));
  const expected = assignSplits(doc.questions, SPLIT_SALT);
  for (const q of doc.questions) if (expected.get(q.id) !== q.split) throw new Error(`Split for ${q.id} differs from the frozen rule`);
  return doc.questions.filter((q) => q.split === split).map((q) => ({ ...q, dataset: `original-${split}`, premise: derivePremise(q) }));
}

function verifyChallengeFreeze() {
  const freeze = JSON.parse(fs.readFileSync(FREEZE_FILE, 'utf8'));
  for (const [file, hash] of Object.entries(freeze.files)) {
    const actual = sha(path.join(PROJECT_ROOT, file));
    if (actual !== hash) throw new Error(`Challenge file ${file} changed since it was frozen (${actual} != ${hash}). Refusing to run.`);
  }
  return freeze;
}

function loadDataset(name, { split } = {}) {
  if (name === 'original') {
    if (!['tune', 'heldout'].includes(split)) throw new Error('Dataset "original" needs --split=tune or --split=heldout');
    return { name, split, items: originalSplit(split), files: [FILES.original] };
  }
  if (name === 'dev') {
    const dev = JSON.parse(fs.readFileSync(FILES.dev, 'utf8')).questions.map((q) => ({ ...q, dataset: 'dev' }));
    return { name, split: null, items: [...dev, ...originalSplit('tune')], files: [FILES.dev, FILES.original] };
  }
  if (name === 'challenge') {
    const freeze = verifyChallengeFreeze();
    const items = JSON.parse(fs.readFileSync(FILES.challenge, 'utf8')).questions.map((q) => ({ ...q, dataset: 'challenge' }));
    return { name, split: null, items, files: [FILES.challenge], freeze };
  }
  throw new Error(`Unknown dataset "${name}" (original | dev | challenge)`);
}

function corpusRecords(name) {
  const c = CORPORA[name];
  if (!c) throw new Error(`Unknown corpus ${name}`);
  return [...loadRecords(DEMO_FILE), ...c.fixtures.flatMap((f) => loadRecords(f))];
}

function datasetHashes(ds, corpora) {
  const files = [...ds.files, DEMO_FILE, ...corpora.flatMap((c) => CORPORA[c].fixtures)];
  return Object.fromEntries([...new Set(files)].map((f) => [rel(f), sha(f)]));
}

module.exports = { loadDataset, corpusRecords, datasetHashes, verifyChallengeFreeze, derivePremise, CORPORA, FILES, FREEZE_FILE };
