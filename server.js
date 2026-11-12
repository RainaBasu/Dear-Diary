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
CREATE TABLE IF NOT EXISTS intentions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  day         TEXT NOT NULL UNIQUE,
  text        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS annotations (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type  TEXT NOT NULL CHECK (source_type IN ('entry', 'page')),
  source_id    INTEGER NOT NULL,
  text         TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_annotations_source ON annotations(source_type, source_id, created_at);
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
  { table: 'pages', column: 'favorite', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'intentions', column: 'favorite', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'photos', column: 'caption', definition: "TEXT NOT NULL DEFAULT ''" },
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
    return {
      _id: p._id,
      name: String(p.name || 'photo').slice(0, 255),
      dataUrl: p.dataUrl,
      caption: String(p.caption || '').slice(0, 500),
    };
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
    'SELECT id, name, data_url, caption FROM photos WHERE entry_id = ? ORDER BY position, id',
    [id]
  ).map((p) => ({ _id: p.id, name: p.name, dataUrl: p.data_url, caption: p.caption || '' }));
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
      // Captions are changed only through /api/photos/:id, so a stale editor copy cannot undo them.
      run('UPDATE photos SET position = ? WHERE id = ?', [position, id]);
    } else {
      run(
        'INSERT INTO photos (entry_id, name, data_url, caption, position) VALUES (?, ?, ?, ?, ?)',
        [entryId, p.name, p.dataUrl, p.caption || '', position]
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
  return {
    title,
    body: payload.body === undefined ? undefined : String(payload.body),
    favorite: payload.favorite === undefined ? undefined : Boolean(payload.favorite),
  };
}

function toPage(row) {
  return {
    _id: row.id,
    section: row.section,
    title: row.title,
    body: row.body,
    favorite: Boolean(row.favorite),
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
      run("DELETE FROM annotations WHERE source_type = 'entry' AND source_id = ?", [id]);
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
        'INSERT INTO pages (section, title, body, favorite, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [section, fields.title, fields.body || '', fields.favorite ? 1 : 0, now, now]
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
        'UPDATE pages SET title = ?, body = COALESCE(?, body), favorite = COALESCE(?, favorite), updated_at = ? WHERE id = ?',
        [fields.title, fields.body ?? null, fields.favorite === undefined ? null : (fields.favorite ? 1 : 0), now, id]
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
      run("DELETE FROM annotations WHERE source_type = 'page' AND source_id = ?", [id]);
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

// ----- Sankalpa: daily intentions (one per local date) -----

function toIntention(row) {
  return {
    day: row.day,
    text: row.text,
    favorite: Boolean(row.favorite),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

app.get('/api/intentions', (_req, res) => {
  try {
    res.json(all('SELECT * FROM intentions ORDER BY day DESC').map(toIntention));
  } catch (err) {
    sendError(res, err);
  }
});

// Saves the intention for a day. An empty text clears that day's intention.
app.put('/api/intentions/:day', (req, res) => {
  try {
    const day = req.params.day;
    if (!DATE_KEY.test(day) || Number.isNaN(new Date(`${day}T00:00:00`).getTime())) {
      throw badRequest('That date is not valid');
    }
    const text = String((req.body && req.body.text) || '').trim();
    if (text.length > 2000) throw badRequest('Keep the intention under 2000 characters');

    const now = new Date().toISOString();
    inTransaction(() => {
      if (!text) {
        run('DELETE FROM intentions WHERE day = ?', [day]);
      } else if (get('SELECT id FROM intentions WHERE day = ?', [day])) {
        run('UPDATE intentions SET text = ?, updated_at = ? WHERE day = ?', [text, now, day]);
      } else {
        run('INSERT INTO intentions (day, text, created_at, updated_at) VALUES (?, ?, ?, ?)', [day, text, now, now]);
      }
    });

    const row = get('SELECT * FROM intentions WHERE day = ?', [day]);
    res.json(row ? toIntention(row) : { day, text: '', createdAt: null, updatedAt: null });
  } catch (err) {
    sendError(res, err);
  }
});

// ----- Marginalia: notes beside saved entries and pages -----
// Notes live in their own table; the original entry or page is never changed.

const NOTE_SOURCES = ['entry', 'page'];
const NOTE_MAX = 5000;

function sourceExists(type, id) {
  return type === 'entry' ? entryExists(id) : pageExists(id);
}

function toNote(row) {
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    text: row.text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanNoteText(raw) {
  const text = String(raw || '').trim();
  if (!text) throw badRequest('Write something in your note first');
  if (text.length > NOTE_MAX) throw badRequest('That note is too long');
  return text;
}

app.get('/api/annotations', (req, res) => {
  try {
    const type = String(req.query.sourceType || '');
    const id = parseId(req.query.sourceId);
    if (!NOTE_SOURCES.includes(type) || !id) throw badRequest('Choose a saved entry or page');
    const rows = all(
      'SELECT * FROM annotations WHERE source_type = ? AND source_id = ? ORDER BY created_at ASC, id ASC',
      [type, id]
    );
    res.json(rows.map(toNote));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/annotations', (req, res) => {
  try {
    const type = String((req.body && req.body.sourceType) || '');
    const id = parseId(req.body && req.body.sourceId);
    if (!NOTE_SOURCES.includes(type) || !id) throw badRequest('Choose a saved entry or page');
    if (!sourceExists(type, id)) throw badRequest('Save this page first, then you can leave notes beside it');
    const text = cleanNoteText(req.body.text);

    const now = new Date().toISOString();
    const noteId = inTransaction(() => {
      run(
        'INSERT INTO annotations (source_type, source_id, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [type, id, text, now, now]
      );
      return get('SELECT last_insert_rowid() AS id').id;
    });

    res.status(201).json(toNote(get('SELECT * FROM annotations WHERE id = ?', [noteId])));
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/annotations/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !get('SELECT id FROM annotations WHERE id = ?', [id])) {
      return notFound(res, 'Note not found');
    }
    const text = cleanNoteText(req.body && req.body.text);
    inTransaction(() => {
      run('UPDATE annotations SET text = ?, updated_at = ? WHERE id = ?', [text, new Date().toISOString(), id]);
    });
    res.json(toNote(get('SELECT * FROM annotations WHERE id = ?', [id])));
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/annotations/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !get('SELECT id FROM annotations WHERE id = ?', [id])) {
      return notFound(res, 'Note not found');
    }
    inTransaction(() => {
      run('DELETE FROM annotations WHERE id = ?', [id]);
    });
    res.status(204).end();
  } catch (err) {
    sendError(res, err);
  }
});

// ----- Favourites for intentions -----
app.put('/api/intentions/:day/favorite', (req, res) => {
  try {
    const day = req.params.day;
    if (!DATE_KEY.test(day)) throw badRequest('That date is not valid');
    if (!get('SELECT id FROM intentions WHERE day = ?', [day])) {
      return notFound(res, 'Save an intention for that day first');
    }
    inTransaction(() => {
      run('UPDATE intentions SET favorite = ? WHERE day = ?', [req.body && req.body.favorite ? 1 : 0, day]);
    });
    res.json(toIntention(get('SELECT * FROM intentions WHERE day = ?', [day])));
  } catch (err) {
    sendError(res, err);
  }
});

// ----- The Polaroid Parlour: every saved photo, paged, without copying image data into the list -----
function parsePhotoPaging(query) {
  const pageSize = Math.min(Math.max(parseInt(query.pageSize, 10) || 24, 1), 60);
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  return { pageSize, page };
}

app.get('/api/photos', (req, res) => {
  try {
    const { pageSize, page } = parsePhotoPaging(req.query);
    const where = [];
    const args = [];
    if (/^\d{4}$/.test(String(req.query.year || ''))) {
      where.push('substr(e.created_at, 1, 4) = ?');
      args.push(String(req.query.year));
    }
    if (/^(0[1-9]|1[0-2])$/.test(String(req.query.month || ''))) {
      where.push('substr(e.created_at, 6, 2) = ?');
      args.push(String(req.query.month));
    }
    if (req.query.place) {
      where.push('e.place = ?');
      args.push(String(req.query.place).slice(0, 200));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order = req.query.sort === 'oldest' ? 'ASC' : 'DESC';
    const total = get(`SELECT COUNT(*) AS n FROM photos p JOIN entries e ON e.id = p.entry_id ${clause}`, args).n;
    const rows = all(
      `SELECT p.id, p.entry_id, p.name, p.caption, e.title, e.created_at, e.place, e.mood
         FROM photos p JOIN entries e ON e.id = p.entry_id ${clause}
        ORDER BY e.created_at ${order}, p.position, p.id
        LIMIT ? OFFSET ?`,
      [...args, pageSize, (page - 1) * pageSize]
    );
    const places = all("SELECT DISTINCT place FROM entries WHERE place <> '' ORDER BY place").map((r) => r.place);
    res.json({
      items: rows.map((r) => ({
        _id: r.id,
        entryId: r.entry_id,
        name: r.name,
        caption: r.caption || '',
        entryTitle: r.title,
        createdAt: r.created_at,
        place: r.place || '',
        mood: r.mood || '',
      })),
      total,
      page,
      pageSize,
      places,
      years: all('SELECT DISTINCT substr(e.created_at, 1, 4) AS y FROM photos p JOIN entries e ON e.id = p.entry_id ORDER BY y DESC').map((r) => r.y),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Serves one photo's image bytes, so the gallery list never carries image data.
app.get('/api/photos/:id/image', (req, res) => {
  try {
    const id = parseId(req.params.id);
    const row = id ? get('SELECT data_url FROM photos WHERE id = ?', [id]) : null;
    const match = row && /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/i.exec(row.data_url);
    if (!match) return notFound(res, 'Photo not found');
    res.set('Content-Type', match[1]);
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/photos/:id', (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id || !get('SELECT id FROM photos WHERE id = ?', [id])) return notFound(res, 'Photo not found');
    const caption = String((req.body && req.body.caption) || '').trim();
    if (caption.length > 500) throw badRequest('Captions can be at most 500 characters');
    inTransaction(() => {
      run('UPDATE photos SET caption = ? WHERE id = ?', [caption, id]);
    });
    const row = get('SELECT id, caption FROM photos WHERE id = ?', [id]);
    res.json({ _id: row.id, caption: row.caption || '' });
  } catch (err) {
    sendError(res, err);
  }
});

// ----- Dearly Kept: every favourited entry, page and intention in one list -----
// Letters are never included, so locked letters stay out.
function excerptOf(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

app.get('/api/collection', (req, res) => {
  try {
    const items = [];
    for (const e of all('SELECT id, title, body, created_at FROM entries WHERE favorite = 1')) {
      items.push({
        key: `entry:${e.id}`, type: 'entry', id: e.id, title: e.title || 'Untitled entry',
        section: 'daybook', date: e.created_at, excerpt: excerptOf(e.body),
      });
    }
    for (const p of all('SELECT id, section, title, body, created_at FROM pages WHERE favorite = 1')) {
      items.push({
        key: `page:${p.id}`, type: 'page', id: p.id, title: p.title || 'Untitled page',
        section: p.section, date: p.created_at, excerpt: excerptOf(p.body),
      });
    }
    for (const i of all('SELECT day, text, created_at FROM intentions WHERE favorite = 1')) {
      items.push({
        key: `intention:${i.day}`, type: 'intention', id: i.day, title: `Intention for ${i.day}`,
        section: 'sankalpa', date: i.day, excerpt: excerptOf(i.text),
      });
    }

    const sort = String(req.query.sort || 'newest');
    const dayOf = (item) => String(item.date).slice(0, 10);
    if (sort === 'oldest') items.sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
    else if (sort === 'section') {
      items.sort((a, b) => a.section.localeCompare(b.section) || dayOf(b).localeCompare(dayOf(a)));
    } else items.sort((a, b) => dayOf(b).localeCompare(dayOf(a)));

    res.json(items);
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
