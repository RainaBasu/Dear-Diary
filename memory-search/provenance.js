'use strict';
// Source-code provenance for benchmark artifacts. A git commit alone is not enough when the
// working tree is dirty, so every result also records a content hash of the exact files evaluated.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
// Code, datasets and fixtures that determine results. Generated outputs and caches are excluded.
const INCLUDE_DIRS = ['memory-search/src', 'memory-search/rag', 'memory-search/experiments', 'memory-search/demo'];
const INCLUDE_FILES = ['memory-search/cli.js', 'memory-search/router.js', 'memory-search/provenance.js', 'package.json', 'package-lock.json',
  'public/memory-explorer.html', 'public/memory-explorer.js', 'public/memory-explorer.css'];

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function walk(rel) {
  const abs = path.join(PROJECT_ROOT, rel);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((d) => {
    const child = path.posix.join(rel, d.name);
    if (d.isDirectory()) return walk(child);
    return /\.(js|json|md|html|css)$/.test(d.name) ? [child] : [];
  });
}

function sourceManifest() {
  const files = [...new Set([...INCLUDE_DIRS.flatMap(walk), ...INCLUDE_FILES.filter((f) => fs.existsSync(path.join(PROJECT_ROOT, f)))])].sort();
  const entries = files.map((f) => ({ path: f, sha256: sha256(fs.readFileSync(path.join(PROJECT_ROOT, f))) }));
  return { files: entries, tree_sha256: sha256(entries.map((e) => `${e.sha256}  ${e.path}`).join('\n')) };
}

function gitState() {
  const run = (cmd) => { try { return execSync(cmd, { cwd: PROJECT_ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };
  const commit = run('git rev-parse HEAD');
  const status = run('git status --porcelain -- memory-search public/memory-explorer.html public/memory-explorer.js public/memory-explorer.css package.json package-lock.json');
  return { commit, dirty: status === null ? null : status.length > 0,
    note: status ? 'Working tree differs from the recorded commit for evaluated paths; use source.tree_sha256 to identify the exact code.' : null };
}

function provenance() {
  const m = sourceManifest();
  return { git: gitState(), source: { tree_sha256: m.tree_sha256, file_count: m.files.length, files: m.files }, node: process.version };
}

module.exports = { provenance, sourceManifest, gitState, sha256, PROJECT_ROOT };

if (require.main === module) {
  const out = process.argv[2];
  const p = provenance();
  if (out) { fs.writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), ...p }, null, 2) + '\n'); console.log(`tree ${p.source.tree_sha256} (${p.source.file_count} files) -> ${out}`); }
  else console.log(JSON.stringify({ git: p.git, tree_sha256: p.source.tree_sha256, file_count: p.source.file_count }, null, 2));
}
