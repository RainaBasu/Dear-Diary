'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEMO_FILE = path.join(__dirname, '..', 'demo', 'memories.json');
const INDEX_VERSION = 1;
const MAX_CHUNK_WORDS = 100;
const OVERLAP_WORDS = 20;

function loadRecords(file = DEMO_FILE) {
  const records = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(records)) throw new Error('Demo corpus must be an array');
  const ids = new Set();
  for (const record of records) {
    for (const key of ['id', 'type', 'section', 'date', 'title', 'text']) {
      if (typeof record[key] !== 'string' || !record[key].trim()) throw new Error(`Invalid corpus: missing ${key}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.date)) throw new Error(`Invalid corpus date: ${record.id}`);
    if (ids.has(record.id)) throw new Error(`Duplicate corpus ID: ${record.id}`);
    if (record.type === 'letter') throw new Error('Letters are deliberately excluded from the demo corpus');
    ids.add(record.id);
  }
  return records;
}

function chunkText(text, maxWords = MAX_CHUNK_WORDS, overlapWords = OVERLAP_WORDS) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (maxWords <= overlapWords) throw new Error('Chunk size must be greater than overlap');
  const chunks = [];
  for (let start = 0; start < words.length; start += maxWords - overlapWords) {
    chunks.push(words.slice(start, start + maxWords).join(' '));
    if (start + maxWords >= words.length) break;
  }
  return chunks;
}

function makeChunks(records) {
  return records.flatMap((r) => chunkText(`${r.title}. ${r.text}`).map((text, n) => ({
    id: `${r.id}#${n}`,
    sourceRef: r.id,
    sourceType: r.type,
    sourceId: r.source_id,
    section: r.section,
    date: r.date,
    title: r.title,
    text,
  })));
}

function fingerprint(chunks) {
  return crypto.createHash('sha256').update(JSON.stringify({
    version: INDEX_VERSION, chunkWords: MAX_CHUNK_WORDS, overlapWords: OVERLAP_WORDS,
    chunks: chunks.map(({ id, text, section, date }) => ({ id, text, section, date })),
  })).digest('hex');
}

module.exports = { DEMO_FILE, INDEX_VERSION, loadRecords, chunkText, makeChunks, fingerprint };
