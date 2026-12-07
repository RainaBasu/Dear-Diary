#!/usr/bin/env node
'use strict';
// Run from inside the copied overlay: node scripts/install-memory-search.js
const fs = require('node:fs');
const path = require('node:path');
const projectRoot = path.resolve(__dirname, '..');
const serverFile = path.join(projectRoot, 'server.js');
const packageFile = path.join(projectRoot, 'package.json');
if (!fs.existsSync(serverFile) || !fs.existsSync(packageFile)) {
  console.error('Could not find server.js and package.json. Copy the overlay into the existing soft-place project folder first.');
  process.exit(1);
}
const source = fs.readFileSync(serverFile, 'utf8');
const anchor = "app.use(express.static(path.join(__dirname, 'public')));";
const route = "app.use('/api/memory-search', require('./memory-search/router'));";
if (!source.includes(anchor)) throw new Error('Could not locate Express static middleware: no files changed');
if (!source.includes(route)) fs.writeFileSync(serverFile, source.replace(anchor, `${anchor}\n${route}`));
const manifest = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
manifest.scripts = {
  ...manifest.scripts,
  'search:index': 'node memory-search/cli.js index',
  'search:keyword': 'node memory-search/cli.js search "a new place felt like home" --mode=keyword',
  'search:eval': 'node memory-search/cli.js eval --mode=keyword',
  'search:test': 'node --test memory-search/tests/*.test.js',
};
fs.writeFileSync(packageFile, JSON.stringify(manifest, null, 2) + '\n');
const ignoreFile = path.join(projectRoot, '.gitignore');
const additions = ['node_modules/', '.env', '.env.*', '!.env.example', 'data/', '*.db', '*.sqlite', '*.sqlite3', 'memory-search/.cache/', 'memory-search/reports/'];
let existing = fs.existsSync(ignoreFile) ? fs.readFileSync(ignoreFile, 'utf8') : '';
const current = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
for (const line of additions) if (!current.has(line)) existing += `${existing.endsWith('\n') || !existing ? '' : '\n'}${line}\n`;
fs.writeFileSync(ignoreFile, existing);
console.log('Installed Memory Atelier Step 1 routes and npm scripts.');
console.log('Next: npm run search:test && npm run search:eval');
