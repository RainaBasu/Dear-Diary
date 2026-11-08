require('dotenv').config();

const fs = require('fs');
const path = require('path');
const express = require('express');
const initSqlJs = require('sql.js');

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = path.resolve(process.env.DB_FILE || path.join(__dirname, 'data', 'diary.db'));
const MAX_PHOTOS_PER_ENTRY = 12;
const MOOD_KEYS = ['', 'sun', 'cloud', 'rain', 'tempest', 'bloom'];
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const STICKER_KEYS = ['flower', 'bow', 'star', 'stamp', 'strawberry', 'daisy'];

// The sections on the "Other Pages" tab.
const PAGE_SECTIONS = ['musings', 'faith', 'detours', 'forecasts'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  thoughts    TEXT NOT NULL DEFAULT '',
  memories    TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS photos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id    INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT 'photo',
  data_url    TEXT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  section     TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS letters (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  unlock_on   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entries_created ON entries(created_at);
CREATE INDEX IF NOT EXISTS idx_photos_entry ON photos(entry_id);
CREATE INDEX IF NOT EXISTS idx_pages_section ON pages(section, created_at);
CREATE INDEX IF NOT EXISTS idx_letters_unlock ON letters(unlock_on);
`;

// Columns added after the first release. CREATE TABLE IF NOT EXISTS does not add
// them to a diary.db that already exists, so they are added here when missing.
const ADDED_COLUMNS = [
  { table: 'entries', column: 'thoughts', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'entries', column: 'memories', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'entries', column: 'mood', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'entries', column: 'place', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'entries', column: 'favorite', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'entries', column: 'stickers', definition: "TEXT NOT NULL DEFAULT '[]'" },
];

let db; // SQLite database handle, opened in start()

// ---------- Database helpers ----------
function all(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

function get(sql, params = []) {
  return all(sql, params)[0];
}

function run(sql, params = []) {
  db.run(sql, params);
}

// Writes the whole database to the .db file on disk.
function persist() {
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(db.export()));
  fs.renameSync(tmp, DB_FILE);
  db.exec('PRAGMA foreign_keys = ON'); // export() resets pragmas
}

// Runs work inside a transaction, then saves to disk. Rolls back on error.
function inTransaction(work) {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    persist();
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------- Validation / mapping helpers ----------
function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function escapeLike(text) {
  return text.replace(/[\\%_]/g, '\\$&');
}

// Local calendar date as YYYY-MM-DD (the server's own clock).
function dateKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function cleanPhotos(input) {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw badRequest('photos must be an array');
  if (input.length > MAX_PHOTOS_PER_ENTRY) {
    throw badRequest(`An entry can hold at most ${MAX_PHOTOS_PER_ENTRY} photos`);
  }
  return input.map((p) => {
    if (!p || typeof p.dataUrl !== 'string' || !p.dataUrl.startsWith('data:image/')) {
      throw badRequest('Each photo must be an image');
    }
    return { _id: p._id, name: String(p.name || 'photo').slice(0, 255), dataUrl: p.dataUrl };
  });
}

function cleanEntryFields(payload, { requireTitle }) {
  const out = {};
  if (payload.title !== undefined || requireTitle) {
    const title = String(payload.title || '').trim();
    if (!title) throw badRequest('Please give your entry a title');
    if (title.length > 200) throw badRequest('Titles can be at most 200 characters');
    out.title = title;
  }
  if (payload.body !== undefined) out.body = String(payload.body);
  if (payload.thoughts !== undefined) out.thoughts = String(payload.thoughts);
  if (payload.memories !== undefined) out.memories = String(payload.memories);
  if (payload.mood !== undefined) {
    const mood = String(payload.mood || '');
    if (!MOOD_KEYS.includes(mood)) throw badRequest('Unknown mood');
    out.mood = mood;
  }
  if (payload.place !== undefined) out.place = String(payload.place || '').trim().slice(0, 100);
  if (payload.favorite !== undefined) out.favorite = Boolean(payload.favorite);
  if (payload.stickers !== undefined) {
    if (!Array.isArray(payload.stickers) || payload.stickers.length > 30) {
      throw badRequest('stickers must be a short list');
    }
    if (!payload.stickers.every((s) => STICKER_KEYS.includes(s))) throw badRequest('Unknown sticker');
    out.stickers = payload.stickers;
  }
  const photos = cleanPhotos(payload.photos);
  if (photos !== undefined) out.photos = photos;
  return out;
}

function parseStickers(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.filter((s) => STICKER_KEYS.includes(s)) : [];
  } catch {
    return [];
  }
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function toEntry(row) {
  return {
    _id: row.id,
    title: row.title,
    body: row.body,
    thoughts: row.thoughts || '',
    memories: row.memories || '',
    mood: row.mood || '',
    place: row.place || '',
    favorite: Boolean(row.favorite),
    stickers: parseStickers(row.stickers),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Closed letters never leave the server: the body is only sent once the date has come.
function toLetter(row, today) {
  const unlocked = row.unlock_on <= today;
  return {
    _id: row.id,
    createdAt: row.created_at,
    unlockOn: row.unlock_on,
    unlocked,
    body: unlocked ? row.body : null,
  };
}

// Searches title, body, inner monologues and keepsake memories.
function listEntries(q) {
  let sql = `SELECT e.*, (SELECT COUNT(*) FROM photos p WHERE p.entry_id = e.id) AS photo_count
             FROM entries e`;
  const params = [];
  if (q) {
    sql += ` WHERE e.title LIKE ? ESCAPE '\\' OR e.body LIKE ? ESCAPE '\\'
             OR e.thoughts LIKE ? ESCAPE '\\' OR e.memories LIKE ? ESCAPE '\\'`;
    const pattern = `%${escapeLike(q)}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  sql += ' ORDER BY e.created_at DESC, e.id DESC';
  return all(sql, params).map((row) => ({ ...toEntry(row), photoCount: row.photo_count }));
}

function getEntry(id) {
  const row = get('SELECT * FROM entries WHERE id = ?', [id]);
  if (!row) return null;
  const photos = all(
    'SELECT id, name, data_url FROM photos WHERE entry_id = ? ORDER BY position, id',
    [id]
  ).map((p) => ({ _id: p.id, name: p.name, dataUrl: p.data_url }));
  return { ...toEntry(row), photos };
}

function entryExists(id) {
  return Boolean(get('SELECT id FROM entries WHERE id = ?', [id]));
}

// Makes the entry's stored photos match the list the client sent:
// removes photos the user deleted, keeps order, and inserts new ones.
function syncPhotos(entryId, photos) {
  const existingIds = all('SELECT id FROM photos WHERE entry_id = ?', [entryId]).map((r) => r.id);
  const keepIds = new Set(photos.map((p) => Number(p._id)));

  for (const id of existingIds) {
    if (!keepIds.has(id)) run('DELETE FROM photos WHERE id = ?', [id]);
  }

  photos.forEach((p, position) => {
    const id = Number(p._id);
    if (Number.isInteger(id) && existingIds.includes(id)) {
      run('UPDATE photos SET position = ? WHERE id = ?', [position, id]);
    } else {
      run(
        'INSERT INTO photos (entry_id, name, data_url, position) VALUES (?, ?, ?, ?)',
        [entryId, p.name, p.dataUrl, position]
      );
    }
  });
}

// ---------- Other Pages helpers ----------
function cleanSection(value) {
  if (!PAGE_SECTIONS.includes(value)) throw badRequest('Unknown section');
  return value;
}

function cleanPageFields(payload) {
  const title = String(payload.title || '').trim();
  if (!title) throw badRequest('Please give this page a title');
  if (title.length > 200) throw badRequest('Titles can be at most 200 characters');
  return { title, body: payload.body === undefined ? undefined : String(payload.body) };
}

function toPage(row) {
  return {
    _id: row.id,
    section: row.section,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listPages(section, q) {
  let sql = 'SELECT * FROM pages WHERE section = ?';
  const params = [section];
  if (q) {
    sql += " AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')";
    const pattern = `%${escapeLike(q)}%`;
    params.push(pattern, pattern);
  }
  sql += ' ORDER BY created_at DESC, id DESC';
  return all(sql, params).map(toPage);
}

function getPage(id) {
  const row = get('SELECT * FROM pages WHERE id = ?', [id]);
  return row ? toPage(row) : null;
}

function pageExists(id) {
  return Boolean(get('SELECT id FROM pages WHERE id = ?', [id]));
}

function sendError(res, err) {
  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Something went wrong' });
}

function notFound(res, message = 'Entry not found') {
  res.status(404).json({ error: message });
}

// ---------- App ----------
const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: 'sqlite', file: DB_FILE });
});

// ----- The Daybook -----

// List / search entries (newest first). ?q= searches title, body, thoughts and memories.
app.get('/api/entries', (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    res.json(listEntries(q));
  } catch (err) {
    sendError(res, err);
  }
});

// One entry, including its photos (Visual Ephemera).
app.get('/api/entries/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    const entry = id && getEntry(id);
    if (!entry) return notFound(res);
    res.json(entry);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/entries', (req, res) => {
  try {
    const fields = cleanEntryFields(req.body || {}, { requireTitle: true });
    const now = new Date().toISOString();

    const id = inTransaction(() => {
      run(
        `INSERT INTO entries (title, body, thoughts, memories, mood, place, favorite, stickers, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          fields.title,
          fields.body || '',
          fields.thoughts || '',
          fields.memories || '',
          fields.mood || '',
          fields.place || '',
          fields.favorite ? 1 : 0,
          JSON.stringify(fields.stickers || []),
          now,
          now,
        ]
      );
      const newId = get('SELECT last_insert_rowid() AS id').id;
      syncPhotos(newId, fields.photos || []);
      return newId;
    });

    res.status(201).json(getEntry(id));
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/entries/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !entryExists(id)) return notFound(res);

    const fields = cleanEntryFields(req.body || {}, { requireTitle: true });
    const now = new Date().toISOString();

    inTransaction(() => {
      run(
        `UPDATE entries
           SET title = ?,
               body = COALESCE(?, body),
               thoughts = COALESCE(?, thoughts),
               memories = COALESCE(?, memories),
               mood = COALESCE(?, mood),
               place = COALESCE(?, place),
               favorite = COALESCE(?, favorite),
               stickers = COALESCE(?, stickers),
               updated_at = ?
         WHERE id = ?`,
        [
          fields.title,
          fields.body ?? null,
          fields.thoughts ?? null,
          fields.memories ?? null,
          fields.mood ?? null,
          fields.place ?? null,
          fields.favorite === undefined ? null : (fields.favorite ? 1 : 0),
          fields.stickers === undefined ? null : JSON.stringify(fields.stickers),
          now,
          id,
        ]
      );
      if (fields.photos !== undefined) syncPhotos(id, fields.photos);
    });

    res.json(getEntry(id));
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/entries/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !entryExists(id)) return notFound(res);

    inTransaction(() => {
      run('DELETE FROM photos WHERE entry_id = ?', [id]);
      run('DELETE FROM entries WHERE id = ?', [id]);
    });

    res.status(204).end();
  } catch (err) {
    sendError(res, err);
  }
});

// ----- Other Pages: Musings, The Faith, The Darling Detours, Little Emotional Forecasts -----

// List / search the pages in one section. ?section= is required, ?q= searches title and body.
app.get('/api/pages', (req, res) => {
  try {
    const section = cleanSection(String(req.query.section || ''));
    const q = String(req.query.q || '').trim();
    res.json(listPages(section, q));
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/pages/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    const page = id && getPage(id);
    if (!page) return notFound(res, 'Page not found');
    res.json(page);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/pages', (req, res) => {
  try {
    const section = cleanSection(req.body && req.body.section);
    const fields = cleanPageFields(req.body || {});
    const now = new Date().toISOString();

    const id = inTransaction(() => {
      run(
        'INSERT INTO pages (section, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [section, fields.title, fields.body || '', now, now]
      );
      return get('SELECT last_insert_rowid() AS id').id;
    });

    res.status(201).json(getPage(id));
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/pages/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !pageExists(id)) return notFound(res, 'Page not found');

    const fields = cleanPageFields(req.body || {});
    const now = new Date().toISOString();

    inTransaction(() => {
      run(
        'UPDATE pages SET title = ?, body = COALESCE(?, body), updated_at = ? WHERE id = ?',
        [fields.title, fields.body ?? null, now, id]
      );
    });

    res.json(getPage(id));
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/pages/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !pageExists(id)) return notFound(res, 'Page not found');

    inTransaction(() => {
      run('DELETE FROM pages WHERE id = ?', [id]);
    });

    res.status(204).end();
  } catch (err) {
    sendError(res, err);
  }
});

// ----- Letters to Future Me -----

app.get('/api/letters', (_req, res) => {
  try {
    const today = dateKey();
    const rows = all('SELECT * FROM letters ORDER BY created_at DESC, id DESC');
    res.json(rows.map((row) => toLetter(row, today)));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/letters', (req, res) => {
  try {
    const body = String((req.body && req.body.body) || '').trim();
    const unlockOn = String((req.body && req.body.unlockOn) || '');

    if (!body) throw badRequest('Write something in your letter first');
    if (body.length > 100000) throw badRequest('That letter is too long');
    if (!DATE_KEY.test(unlockOn) || Number.isNaN(new Date(`${unlockOn}T00:00:00`).getTime())) {
      throw badRequest('Choose a date to unlock the letter');
    }
    if (unlockOn <= dateKey()) throw badRequest('Pick a date in the future');

    const now = new Date().toISOString();
    const id = inTransaction(() => {
      run('INSERT INTO letters (body, created_at, unlock_on) VALUES (?, ?, ?)', [body, now, unlockOn]);
      return get('SELECT last_insert_rowid() AS id').id;
    });

    res.status(201).json(toLetter(get('SELECT * FROM letters WHERE id = ?', [id]), dateKey()));
  } catch (err) {
    sendError(res, err);
  }
});

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- Start ----------
async function start() {
  const SQL = await initSqlJs();
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

  db = fs.existsSync(DB_FILE) ? new SQL.Database(fs.readFileSync(DB_FILE)) : new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  for (const { table, column, definition } of ADDED_COLUMNS) {
    const columns = all(`PRAGMA table_info(${table})`).map((c) => c.name);
    if (!columns.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  persist();

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`A Soft Place to Land is running at http://localhost:${PORT}`);
    console.log(`Entries are saved in: ${DB_FILE}`);
  });
}

process.on('SIGINT', () => {
  try {
    if (db) persist();
  } finally {
    process.exit(0);
  }
});

start().catch((err) => {
  console.error('\nThe diary could not start.');
  console.error(`   Reason: ${err.message}\n`);
  process.exit(1);
});
