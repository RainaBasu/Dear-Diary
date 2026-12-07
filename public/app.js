/* A Soft Place to Land — front end */
(() => {
  const MAX_PHOTOS = 12;
  const MAX_EDGE = 1600;      // large photos are shrunk to this size before saving
  const JPEG_QUALITY = 0.85;

  // The sections on the "life, sometimes" tab.
  const SECTIONS = {
    musings:   { label: 'Musings',                    placeholder: 'A quote or a line that stayed with you…' },
    faith:     { label: 'The Faith',                  placeholder: 'Last night I dreamt…' },
    detours:   { label: 'The Darling Detours',        placeholder: 'Where did the road take you today?' },
    forecasts: { label: 'Little Emotional Forecasts', placeholder: 'Today the weather inside feels like…' },
  };

  // Feature pages that share the full-width panel.
  const FEATURE_VIEWS = ['garden', 'jar', 'weather', 'passport', 'letters', 'sankalpa', 'polaroids', 'dearly', 'nudges', 'recipes'];
  const MOODS = {
    sun: { emoji: '☀️', label: 'Sun-Kissed' },
    cloud: { emoji: '☁️', label: 'Softly Clouded' },
    rain: { emoji: '🌧️', label: 'Rain-Kissed' },
    tempest: { emoji: '⛈️', label: 'Little Tempest' },
    bloom: { emoji: '🌸', label: 'In Bloom' },
  };
  const FLOWERS = ['🌷', '🌸', '🌼', '🌺', '💐', '🌻'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const $ = (sel) => document.querySelector(sel);
  const els = {
    tabs: document.querySelectorAll('.tab-btn[data-view]'),
    featureTabs: document.querySelectorAll('.rooms-item'),
    roomsBtn: document.getElementById('roomsBtn'),
    roomsMenu: document.getElementById('roomsMenu'),
    stageViews: document.querySelectorAll('.stage-view'),
    sidebar: $('#sidebar'),
    editor: $('#editor'),
    stage: $('#stage'),
    sectionTabs: $('#sectionTabs'),
    sectionBtns: document.querySelectorAll('.section-btn'),
    sidebarTitle: $('#sidebarTitle'),
    sidebarSub: $('#sidebarSub'),
    list: $('#entryList'),
    count: $('#count'),
    search: $('#search'),
    newBtn: $('#newBtn'),
    dateLabel: $('#dateLabel'),
    status: $('#status'),
    daybookEditor: $('#daybookEditor'),
    title: $('#title'),
    body: $('#body'),
    thoughts: $('#thoughts'),
    memories: $('#memories'),
    moodRow: $('#moodRow'),
    favBtn: $('#favBtn'),
    stickerPick: $('#stickerPick'),
    stickerRow: $('#stickerRow'),
    promptBtn: $('#promptBtn'),
    promptText: $('#promptText'),
    otd: $('#onThisDay'),
    place: $('#place'),
    photoInput: $('#photoInput'),
    photoGrid: $('#photoGrid'),
    pagesEditor: $('#pagesEditor'),
    pageHeading: $('#pageHeading'),
    pageBody: $('#pageBody'),
    saveBtn: $('#saveBtn'),
    deleteBtn: $('#deleteBtn'),
    noteBtn: $('#noteBtn'),
    marginalia: $('#marginalia'),
    marginaliaPage: $('#marginaliaPage'),
    noteList: $('#noteList'),
    noteInput: $('#noteInput'),
    noteAdd: $('#noteAdd'),
    noteBack: $('#noteBack'),
    noteHint: $('#noteHint'),
    gardenPrev: $('#gardenPrev'),
    gardenNext: $('#gardenNext'),
    gardenMonth: $('#gardenMonth'),
    gardenGrid: $('#gardenGrid'),
    gardenNote: $('#gardenNote'),
    jarBtn: $('#jarBtn'),
    jarCard: $('#jarCard'),
    weatherPrev: $('#weatherPrev'),
    weatherNext: $('#weatherNext'),
    weatherMonth: $('#weatherMonth'),
    weatherGrid: $('#weatherGrid'),
    weatherSummary: $('#weatherSummary'),
    stamps: $('#stamps'),
    stampDetail: $('#stampDetail'),
    letterBody: $('#letterBody'),
    letterDate: $('#letterDate'),
    sealBtn: $('#sealBtn'),
    letterList: $('#letterList'),
  };

  const state = {
    view: 'daybook',     // 'daybook', 'pages' or a feature view
    section: 'musings',  // the active section when view is 'pages'
    items: [],           // sidebar list for the current view
    all: [],             // every Daybook entry, used by the feature pages
    currentId: null,     // null = unsaved new item
    photos: [],          // Visual Ephemera for the open Daybook entry
    mood: '',            // weather for the open Daybook entry
    favorite: false,     // bookmark for the open Daybook entry
    stickers: [],        // stickers on the open Daybook entry
    prompt: '',          // the writing prompt currently on screen
    dirty: false,
    letters: [],
    gardenMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    weatherMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    selectedPlace: null,
    marginaliaOpen: false, // notes panel is showing in place of the editor
    noteSource: null,      // { type, id } of the item whose notes are open
  };

  // ---------- Helpers ----------
  const inDaybook = () => state.view === 'daybook';
  const itemWord = () => (inDaybook() ? 'entry' : 'page');
  const baseUrl = () => (inDaybook() ? '/api/entries' : '/api/pages');
  const activeTitleInput = () => (inDaybook() ? els.title : els.pageHeading);

  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const todayKey = () => keyOf(new Date());
  const dayKeyOfIso = (iso) => keyOf(new Date(iso));
  const startOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1);
  const shiftMonth = (date, delta) => new Date(date.getFullYear(), date.getMonth() + delta, 1);
  const monthPrefix = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-`;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Accepts a YYYY-MM-DD key or an ISO timestamp.
  function parseDate(value) {
    return value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value);
  }

  function formatDate(value) {
    if (!value) return '';
    return parseDate(value).toLocaleDateString(undefined, {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    });
  }

  function formatShortDate(value) {
    return parseDate(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function monthLabel(date) {
    return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function listUrl(q) {
    const params = new URLSearchParams();
    if (!inDaybook()) params.set('section', state.section);
    if (q) params.set('q', q);
    const qs = params.toString();
    return qs ? `${baseUrl()}?${qs}` : baseUrl();
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // Shows a message in the editor. On the feature pages it also floats up as a toast.
  function setStatus(message, kind = '') {
    els.status.textContent = message;
    els.status.className = `status ${kind}`.trim();
    if (!message) return;
    clearTimeout(setStatus._t);
    setStatus._t = setTimeout(() => { els.status.textContent = ''; }, 3500);
    if (FEATURE_VIEWS.includes(state.view)) showToast(message, kind);
  }

  function showToast(message, kind) {
    let toast = document.getElementById('toast');
    if (!toast) {
      toast = el('div');
      toast.id = 'toast';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.className = `toast show ${kind}`.trim();
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function setDirty(value) {
    state.dirty = value;
  }

  // ---------- Layout for the current view ----------
  function applyView() {
    const feature = FEATURE_VIEWS.includes(state.view);

    els.tabs.forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
    els.featureTabs.forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
    els.roomsBtn.classList.toggle('active', feature);
    if (feature) state.marginaliaOpen = false;
    els.sidebar.hidden = feature;
    els.editor.hidden = feature || state.marginaliaOpen;
    els.marginalia.hidden = feature || !state.marginaliaOpen;
    els.stage.hidden = !feature;
    els.stageViews.forEach((v) => { v.hidden = v.dataset.stage !== state.view; });
    if (feature) return;

    els.sectionBtns.forEach((b) => b.classList.toggle('active', b.dataset.section === state.section));
    els.sectionTabs.hidden = inDaybook();
    els.sidebarTitle.textContent = inDaybook() ? 'The Daybook' : SECTIONS[state.section].label;
    els.sidebarSub.hidden = !inDaybook();
    els.daybookEditor.hidden = !inDaybook();
    els.pagesEditor.hidden = inDaybook();
    els.pageBody.placeholder = SECTIONS[state.section].placeholder;
    els.newBtn.textContent = `+ New ${itemWord()}`;
    els.search.placeholder = inDaybook()
      ? 'Search The Daybook…'
      : `Search ${SECTIONS[state.section].label}…`;
  }

  // ---------- Sidebar list ----------
  function renderList() {
    els.list.innerHTML = '';
    const n = state.items.length;
    els.count.textContent = `${n} ${n === 1 ? itemWord() : `${itemWord()}s`}`;

    if (!n) {
      const li = el('li', 'entry-item empty',
        els.search.value.trim() ? 'No matches for your search' : `No ${itemWord()}s yet, write your first one`);
      els.list.appendChild(li);
      return;
    }

    for (const item of state.items) {
      const li = el('li', 'entry-item' + (item._id === state.currentId ? ' active' : ''));
      li.dataset.id = item._id;

      const meta = [formatDate(item.createdAt)];
      if (inDaybook() && item.mood && MOODS[item.mood]) meta.push(MOODS[item.mood].emoji);
      if (inDaybook() && item.place) meta.push(`📍 ${item.place}`);
      if (inDaybook() && item.favorite) meta.push('♥');
      if (inDaybook() && item.photoCount) meta.push(`📷 ${item.photoCount}`);

      li.append(
        el('div', 'e-title', item.title),
        el('div', 'e-meta', meta.join(' · ')),
        el('div', 'e-snippet', item.body || '')
      );
      li.addEventListener('click', () => openItem(item._id));
      els.list.appendChild(li);
    }
  }

  async function loadList() {
    try {
      state.items = await api(listUrl(els.search.value.trim()));
      renderList();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  // ---------- Editor ----------
  // The page-turn effect plays each time an entry is opened.
  function pageTurn() {
    els.editor.classList.remove('page-turn');
    void els.editor.offsetWidth; // restart the animation
    els.editor.classList.add('page-turn');
  }

  const STICKER_EMOJI = { flower: '🌸', bow: '🎀', star: '⭐', stamp: '📮', strawberry: '🍓', daisy: '🌼' };

  function renderFavorite() {
    els.favBtn.textContent = state.favorite ? '♥ Favorited' : '♡ Favorite';
    els.favBtn.classList.toggle('active', state.favorite);
  }

  function renderStickers() {
    els.stickerRow.innerHTML = '';
    state.stickers.forEach((key, index) => {
      const sticker = el('button', 'sticker-on', STICKER_EMOJI[key] || '✿');
      sticker.type = 'button';
      sticker.title = 'Remove sticker';
      sticker.addEventListener('click', () => {
        state.stickers.splice(index, 1);
        setDirty(true);
        renderStickers();
      });
      els.stickerRow.appendChild(sticker);
    });
  }

  // ---- On This Day (shown in the Memory Jar)
  function renderOnThisDay() {
    const now = new Date();
    const mmdd = `${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const todayYear = now.getFullYear();
    const matches = state.all.filter((e) => {
      const d = dayKeyOfIso(e.createdAt);
      return d.slice(5) === mmdd && Number(d.slice(0, 4)) < todayYear;
    });

    els.otd.innerHTML = '';
    if (!matches.length) {
      els.otd.appendChild(el('p', 'note', 'Nothing from this day in past years yet. Keep writing!'));
      return;
    }
    for (const entry of matches) {
      const row = el('button', 'detail-entry');
      row.type = 'button';
      row.append(
        el('div', 'e-title', entry.title),
        el('div', 'e-meta', `${formatDate(entry.createdAt)}${entry.mood && MOODS[entry.mood] ? ` · ${MOODS[entry.mood].emoji}` : ''}`)
      );
      row.addEventListener('click', () => openInDaybook(entry._id));
      els.otd.appendChild(row);
    }
  }

  // ---- Writing prompts
  const PROMPTS = [
    'What is one small thing you noticed today that you would have missed a year ago?',
    'Which song has been stuck in your head, and what is it reminding you of?',
    'What did you do today that future you would like to remember?',
    'Describe the light in the room you are in right now.',
    'What is something you are quietly proud of this week?',
    'If today had a colour, which one would it be, and why?',
    'Who made you feel seen recently, and how did they do it?',
    'What would you tell your younger self about this season?',
    'What is one worry you can set down for tonight?',
    'Write about a smell that takes you straight back somewhere.',
  ];

  function nextPrompt() {
    let next = PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
    if (next === state.prompt && PROMPTS.length > 1) next = PROMPTS[(PROMPTS.indexOf(next) + 1) % PROMPTS.length];
    state.prompt = next;
    els.promptText.hidden = false;
    els.promptText.textContent = `${next} (click to add it to your thoughts)`;
  }

  // Shows the first photo of a passport memory as a small thumbnail.
  async function loadThumbs(row, id) {
    try {
      const entry = await api(`/api/entries/${id}`);
      const first = entry.photos && entry.photos[0];
      if (!first) return;
      const img = el('img', 'stamp-thumb');
      img.src = first.dataUrl;
      img.alt = 'Photo from this memory';
      row.prepend(img);
    } catch (err) {
      // thumbnails are a nice extra; skip silently
    }
  }

  function renderMood() {
    els.moodRow.querySelectorAll('.mood-chip').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.mood === state.mood);
    });
  }

  function renderPhotos() {
    els.photoGrid.innerHTML = '';
    state.photos.forEach((photo, index) => {
      const tile = el('div', 'photo-tile');

      const img = el('img');
      img.src = photo.dataUrl;
      img.alt = photo.name || 'Visual Ephemera';

      const remove = el('button', 'photo-remove', '×');
      remove.type = 'button';
      remove.title = 'Remove photo';
      remove.addEventListener('click', () => {
        state.photos.splice(index, 1);
        setDirty(true);
        renderPhotos();
      });

      tile.append(img, remove);
      els.photoGrid.appendChild(tile);
    });
  }

  function fillEditor(item) {
    state.currentId = item ? item._id : null;
    stashComposerDraft();
    state.marginaliaOpen = false;
    state.noteSource = null;
    els.noteInput.value = '';
    applyView();
    syncNoteButton();
    els.deleteBtn.hidden = !item;
    els.dateLabel.textContent = item ? `Written ${formatDate(item.createdAt)}` : `New ${itemWord()}`;

    if (inDaybook()) {
      state.photos = item && item.photos ? item.photos : [];
      state.mood = item ? item.mood || '' : '';
      state.favorite = item ? Boolean(item.favorite) : false;
      state.stickers = item && Array.isArray(item.stickers) ? item.stickers.slice() : [];
      state.prompt = '';
      els.promptText.hidden = true;
      renderFavorite();
      renderStickers();
      els.title.value = item ? item.title : '';
      els.body.value = item ? item.body : '';
      els.thoughts.value = item ? (item.thoughts || '') : '';
      els.memories.value = item ? (item.memories || '') : '';
      els.place.value = item ? (item.place || '') : '';
      renderMood();
      renderPhotos();
    } else {
      state.photos = [];
      els.pageHeading.value = item ? item.title : '';
      els.pageBody.value = item ? item.body : '';
      state.favorite = item ? Boolean(item.favorite) : false;
      renderFavorite();
    }

    setDirty(false);
    renderList();
  }

  async function openItem(id) {
    if (!canLeaveView()) return;
    try {
      const item = await api(`${baseUrl()}/${id}`);
      fillEditor(item);
      pageTurn();
      activeTitleInput().focus();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  function newItem() {
    if (state.dirty && !confirm(`You have unsaved changes. Start a new ${itemWord()} anyway?`)) return;
    fillEditor(null);
    activeTitleInput().focus();
  }

  // Moves between The Daybook and the Other Pages sections.
  async function switchView(view, section = state.section) {
    if (view === state.view && section === state.section) return;
    if (!canLeaveView()) return;
    state.view = view;
    state.section = section;
    els.search.value = '';
    fillEditor(null);
    await loadList();
  }

  // Opens one of the feature pages in the full-width panel.
  async function showFeature(view) {
    if (view === state.view) return;
    if (!canLeaveView()) return;
    setDirty(false);
    state.view = view;
    applyView();
    await loadAll();
  }

  // Jumps from a feature page to one entry in The Daybook.
  async function openInDaybook(id) {
    setDirty(false);
    state.view = 'daybook';
    els.search.value = '';
    applyView();
    await loadList();
    await openItem(id);
  }

  // Shrinks a photo in the browser before it is stored.
  function readPhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error(`${file.name} is not a supported image`));
        img.onload = () => {
          const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve({ name: file.name, dataUrl: canvas.toDataURL('image/jpeg', JPEG_QUALITY) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function handlePhotoFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    const room = MAX_PHOTOS - state.photos.length;
    if (room <= 0) {
      setStatus(`An entry can hold up to ${MAX_PHOTOS} photos`, 'error');
      return;
    }
    if (files.length > room) setStatus(`Only ${room} more photo(s) fit in this entry`, 'error');

    for (const file of files.slice(0, room)) {
      try {
        state.photos.push(await readPhoto(file));
        setDirty(true);
      } catch (err) {
        setStatus(err.message, 'error');
      }
    }
    renderPhotos();
  }

  // ---------- Save / delete ----------
  function collectPayload() {
    if (inDaybook()) {
      return {
        title: els.title.value.trim(),
        body: els.body.value,
        thoughts: els.thoughts.value,
        memories: els.memories.value,
        mood: state.mood,
        place: els.place.value.trim(),
        favorite: state.favorite,
        stickers: state.stickers,
        photos: state.photos,
      };
    }
    return {
      section: state.section,
      title: els.pageHeading.value.trim(),
      body: els.pageBody.value,
      favorite: state.favorite,
    };
  }

  async function saveItem() {
    const payload = collectPayload();
    if (!payload.title) {
      setStatus(`Give your ${itemWord()} a title first`, 'error');
      activeTitleInput().focus();
      return;
    }

    els.saveBtn.disabled = true;
    try {
      const url = state.currentId ? `${baseUrl()}/${state.currentId}` : baseUrl();
      const saved = await api(url, {
        method: state.currentId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });

      state.currentId = saved._id;
      syncNoteButton();
      if (inDaybook()) state.photos = saved.photos || [];
      els.dateLabel.textContent = `Written ${formatDate(saved.createdAt)}`;
      els.deleteBtn.hidden = false;
      setDirty(false);
      setStatus('Saved', 'ok');
      renderPhotos();
      await loadList();
      await loadAll();
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      els.saveBtn.disabled = false;
    }
  }

  async function deleteItem() {
    if (!state.currentId) return;
    if (!confirm(`Delete this ${itemWord()} for good? This cannot be undone.`)) return;
    try {
      await api(`${baseUrl()}/${state.currentId}`, { method: 'DELETE' });
      setStatus('Deleted', 'ok');
      els.noteInput.value = '';
      noteDrafts.delete(sourceKey(noteSourceType(), state.currentId));
      fillEditor(null);
      await loadList();
      await loadAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  // ---------- Marginalia: notes beside a saved entry or page ----------
  // Notes live in their own table, so the original text is never changed.
  // The editor is only hidden while notes are open, so unsaved edits are kept.
  const noteSourceType = () => (inDaybook() ? 'entry' : 'page');

  // Unfinished notes are kept per entry or page, so they never carry over to another one.
  // Inline note edits are kept per note. Nothing is discarded silently.
  const noteDrafts = new Map();
  const sourceKey = (type, id) => `${type}:${id}`;

  function stashComposerDraft() {
    if (!state.noteSource) return;
    const key = sourceKey(state.noteSource.type, state.noteSource.id);
    const text = els.noteInput.value;
    if (text.trim()) noteDrafts.set(key, text);
    else noteDrafts.delete(key);
  }

  function hasUnfinishedNotes() {
    stashComposerDraft();
    return [...noteDrafts.values()].some((text) => text.trim());
  }

  function syncNoteButton() {
    const saved = Boolean(state.currentId);
    els.noteBtn.disabled = !saved;
    els.noteBtn.title = saved ? '' : `Save this ${itemWord()} first, then you can leave notes beside it`;
  }

  function noteMessage(message, kind = '') {
    els.noteHint.textContent = message;
    els.noteHint.className = `hint ${kind}`.trim();
  }

  // Shows the saved original on the left and its notes on the right.
  async function openMarginalia() {
    if (!state.currentId) return;
    const source = { type: noteSourceType(), id: state.currentId };
    let saved;
    try {
      saved = await api(`${baseUrl()}/${source.id}`);
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    state.noteSource = source;
    state.marginaliaOpen = true;
    els.noteInput.value = noteDrafts.get(sourceKey(source.type, source.id)) || '';
    renderMarginaliaPage(saved);
    applyView();
    els.noteBtn.setAttribute('aria-expanded', 'true');
    noteMessage('');
    await loadNotes();
    els.noteInput.focus();
  }

  function closeMarginalia() {
    if (!state.marginaliaOpen) return;
    stashComposerDraft();
    state.marginaliaOpen = false;
    state.noteSource = null;
    els.noteInput.value = '';
    applyView();
    els.noteBtn.setAttribute('aria-expanded', 'false');
    els.noteBtn.focus();
  }

  function renderMarginaliaPage(item) {
    const page = els.marginaliaPage;
    page.innerHTML = '';
    page.append(
      el('p', 'marginalia-kicker', `Saved ${formatDate(item.createdAt)}`),
      el('h3', 'marginalia-title', item.title || `Untitled ${itemWord()}`)
    );
    const parts = inDaybook()
      ? [['', item.body], ['Thoughts', item.thoughts], ['Memories', item.memories]]
      : [['', item.body]];
    for (const [label, text] of parts) {
      if (!text) continue;
      if (label) page.append(el('h4', 'marginalia-label', label));
      page.append(el('div', 'marginalia-text', text));
    }
  }

  async function loadNotes() {
    if (!state.noteSource) return;
    const { type, id } = state.noteSource;
    try {
      const notes = await api(`/api/annotations?sourceType=${type}&sourceId=${id}`);
      // Ignore the answer if the reader has moved on to another item.
      if (!state.noteSource || state.noteSource.type !== type || state.noteSource.id !== id) return;
      renderNotes(notes);
    } catch (err) {
      noteMessage(err.message, 'error');
    }
  }

  function renderNotes(notes) {
    els.noteList.innerHTML = '';
    if (!notes.length) {
      els.noteList.appendChild(el('li', 'note-empty', 'No notes yet. Write what you notice in the margin.'));
      return;
    }
    for (const note of notes) {
      const li = el('li', 'note-card');
      const edited = note.updatedAt !== note.createdAt ? ' · edited' : '';
      const meta = el('div', 'note-meta', `${formatDate(note.createdAt)}${edited}`);
      const text = el('div', 'note-text', note.text);
      const actions = el('div', 'note-actions');
      const editBtn = el('button', 'btn btn-small btn-ghost', 'Edit');
      const deleteBtn = el('button', 'btn btn-small btn-ghost', 'Delete');
      editBtn.type = 'button';
      deleteBtn.type = 'button';
      actions.append(editBtn, deleteBtn);
      li.append(meta, text, actions);
      editBtn.addEventListener('click', () => startNoteEdit(note, text, actions));
      deleteBtn.addEventListener('click', () => deleteNote(note));
      els.noteList.appendChild(li);
    }
  }

  function startNoteEdit(note, textEl, actions) {
    const box = el('textarea', 'body-input note-input');
    const editKey = `note:${note.id}`;
    box.value = noteDrafts.has(editKey) ? noteDrafts.get(editKey) : note.text;
    box.maxLength = 5000;
    box.addEventListener('input', () => noteDrafts.set(editKey, box.value));
    const bar = el('div', 'note-form-actions');
    const saveBtn = el('button', 'btn btn-small btn-red', 'Save');
    const cancelBtn = el('button', 'btn btn-small btn-ghost', 'Cancel');
    saveBtn.type = 'button';
    cancelBtn.type = 'button';
    bar.append(saveBtn, cancelBtn);
    textEl.replaceWith(box);
    actions.replaceWith(bar);
    box.focus();

    cancelBtn.addEventListener('click', () => {
      if (box.value !== note.text && !confirm('Discard the changes to this note?')) return;
      noteDrafts.delete(editKey);
      loadNotes();
    });
    saveBtn.addEventListener('click', async () => {
      const text = box.value.trim();
      if (!text) {
        noteMessage('Write something in your note first, or cancel', 'error');
        return;
      }
      saveBtn.disabled = true;
      try {
        await api(`/api/annotations/${note.id}`, { method: 'PUT', body: JSON.stringify({ text }) });
        noteDrafts.delete(editKey);
        noteMessage('Note updated', 'ok');
        await loadNotes();
      } catch (err) {
        noteMessage(err.message, 'error');
        saveBtn.disabled = false;
      }
    });
  }

  async function deleteNote(note) {
    if (!confirm('Delete this note for good?')) return;
    try {
      await api(`/api/annotations/${note.id}`, { method: 'DELETE' });
      noteMessage('Note deleted', 'ok');
      await loadNotes();
    } catch (err) {
      noteMessage(err.message, 'error');
    }
  }

  async function addNote() {
    if (!state.noteSource) return;
    const text = els.noteInput.value.trim();
    if (!text) {
      noteMessage('Write something in your note first', 'error');
      els.noteInput.focus();
      return;
    }
    els.noteAdd.disabled = true;
    try {
      await api('/api/annotations', {
        method: 'POST',
        body: JSON.stringify({ sourceType: state.noteSource.type, sourceId: state.noteSource.id, text }),
      });
      els.noteInput.value = '';
      noteMessage('Note added', 'ok');
      await loadNotes();
    } catch (err) {
      noteMessage(err.message, 'error');
    } finally {
      els.noteAdd.disabled = false;
    }
  }

  // ---------- Feature pages: shared data ----------
  // Loads every Daybook entry, then redraws the feature page on screen.
  async function loadAll() {
    try {
      state.all = await api('/api/entries');
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    if (FEATURE_VIEWS.includes(state.view)) renderStage();
  }

  // ---------- Little Nudges: in-app reminders ----------
  // Shown inside the app only. Nothing appears while the site is closed.
  // Times are worked out here in this device's timezone and sent with their UTC equivalent.
  const nudgeEls = {
    bell: document.getElementById('nudgeBell'),
    count: document.getElementById('nudgeCount'),
    panel: document.getElementById('nudgePanel'),
    panelList: document.getElementById('nudgePanelList'),
    stack: document.getElementById('nudgeStack'),
    live: document.getElementById('nudgeLive'),
    form: document.getElementById('nudgeForm'),
    heading: document.getElementById('nudgeFormHeading'),
    title: document.getElementById('nudgeTitle'),
    note: document.getElementById('nudgeNote'),
    date: document.getElementById('nudgeDate'),
    time: document.getElementById('nudgeTime'),
    repeat: document.getElementById('nudgeRepeat'),
    submit: document.getElementById('nudgeSubmit'),
    cancel: document.getElementById('nudgeCancel'),
    msg: document.getElementById('nudgeFormMsg'),
    list: document.getElementById('nudgeList'),
  };
  const nudgeState = { reminders: [], completed: [], editingId: null, shown: new Set() };
  const NUDGE_REPEAT_LABEL = { none: 'Once', daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };
  const MAX_TOASTS = 3;

  const nudgePad = (n) => String(n).padStart(2, '0');
  const localKeyOf = (date) => `${date.getFullYear()}-${nudgePad(date.getMonth() + 1)}-${nudgePad(date.getDate())} ${nudgePad(date.getHours())}:${nudgePad(date.getMinutes())}`;
  // A snoozed nudge is due at its snooze time; otherwise at its scheduled time.
  const dueKeyOf = (r) => r.snoozedUntil || r.dueAt;
  const isDueNow = (r) => r.status === 'pending' && Date.parse(dueKeyOf(r)) <= Date.now();
  const byDueKey = (a, b) => Date.parse(dueKeyOf(a)) - Date.parse(dueKeyOf(b));

  function formatNudgeWhen(iso) {
    return new Date(Date.parse(iso)).toLocaleString(undefined, {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  }

  // The next time a repeating nudge falls due after `afterMs`, keeping the same wall-clock time.
  // Monthly nudges set for the 29th to 31st fall on the last day of shorter months.
  function nextOccurrence(dueLocal, recurrence, afterMs) {
    const [datePart, timePart] = dueLocal.split(' ');
    const [y, m, d] = datePart.split('-').map(Number);
    const [hh, mm] = timePart.split(':').map(Number);
    const at = (k) => {
      if (recurrence === 'daily') return new Date(y, m - 1, d + k, hh, mm);
      if (recurrence === 'weekly') return new Date(y, m - 1, d + 7 * k, hh, mm);
      const first = new Date(y, m - 1 + k, 1);
      const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      return new Date(first.getFullYear(), first.getMonth(), Math.min(d, lastDay), hh, mm);
    };
    let k = 1;
    let candidate = at(k);
    while (candidate.getTime() <= afterMs && k < 100000) {
      k += 1;
      candidate = at(k);
    }
    return candidate;
  }

  function announceNudge(text) {
    nudgeEls.live.textContent = '';
    window.setTimeout(() => { nudgeEls.live.textContent = text; }, 60);
  }

  async function loadNudges() {
    try {
      const data = await api('/api/reminders');
      nudgeState.reminders = data.reminders;
      nudgeState.completed = data.completed;
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    renderNudgeBell();
    renderNudgeList();
    if (!nudgeEls.panel.hidden) renderNudgePanel();
    checkDueNudges();
  }

  function replaceNudge(updated) {
    const index = nudgeState.reminders.findIndex((r) => r.id === updated.id);
    if (index >= 0) nudgeState.reminders[index] = updated;
    else nudgeState.reminders.push(updated);
  }

  function renderNudgeBell() {
    const pending = nudgeState.reminders.filter((r) => r.status === 'pending');
    const dueCount = pending.filter(isDueNow).length;
    nudgeEls.count.hidden = pending.length === 0;
    nudgeEls.count.textContent = pending.length > 99 ? '99+' : String(pending.length);
    nudgeEls.bell.setAttribute('aria-label',
      `Little Nudges, ${pending.length} pending${dueCount ? `, ${dueCount} due now` : ''}`);
  }

  function setNudgePanel(open) {
    nudgeEls.panel.hidden = !open;
    nudgeEls.bell.setAttribute('aria-expanded', String(open));
    if (open) renderNudgePanel();
  }

  function nudgeRowElement(r, actions) {
    const cls = r.status === 'done' ? 'nudge-item is-done' : (isDueNow(r) ? 'nudge-item is-due' : 'nudge-item');
    const row = el('li', cls);
    const text = el('div', 'nudge-item-text');
    let when;
    if (r.status === 'done') when = `Done ${formatNudgeWhen(r.completedAt)}`;
    else when = `${isDueNow(r) ? 'Due now · ' : ''}${formatNudgeWhen(dueKeyOf(r))}${r.snoozedUntil ? ' (snoozed)' : ''}`;
    text.append(el('p', 'nudge-item-title', r.title), el('p', 'nudge-item-when', when));
    if (r.note) text.append(el('p', 'nudge-item-note', r.note));
    if (r.status === 'pending' && r.recurrence !== 'none') {
      text.append(el('p', 'nudge-item-repeat', NUDGE_REPEAT_LABEL[r.recurrence]));
    }
    row.append(text, actions);
    return row;
  }

  function renderNudgeList() {
    nudgeEls.list.replaceChildren();
    const sorted = [...nudgeState.reminders].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return byDueKey(a, b);
    });
    if (!sorted.length) {
      nudgeEls.list.append(el('li', 'note', 'No nudges yet. Set one with the form, and it will appear here.'));
      return;
    }
    for (const r of sorted) {
      const actions = el('div', 'nudge-actions');
      if (r.status === 'pending') {
        const edit = el('button', 'btn btn-small btn-ghost', 'Edit');
        const done = el('button', 'btn btn-small btn-red', 'Done');
        edit.type = 'button';
        done.type = 'button';
        edit.addEventListener('click', () => startNudgeEdit(r));
        done.addEventListener('click', () => completeNudge(r, null));
        actions.append(edit, done);
      }
      const del = el('button', 'btn btn-small btn-ghost', 'Delete');
      del.type = 'button';
      del.addEventListener('click', () => deleteNudge(r));
      actions.append(del);
      nudgeEls.list.append(nudgeRowElement(r, actions));
    }
  }

  function renderNudgePanel() {
    nudgeEls.panelList.replaceChildren();
    const waiting = nudgeState.reminders.filter((r) => r.status === 'pending').sort(byDueKey);
    nudgeEls.panelList.append(el('p', 'nudge-panel-heading', 'Waiting'));
    if (!waiting.length) nudgeEls.panelList.append(el('p', 'nudge-empty', 'Nothing is waiting. Enjoy the quiet.'));
    const waitingList = el('ul', 'nudge-rows');
    for (const r of waiting) {
      const done = el('button', 'btn btn-small btn-red', 'Done');
      done.type = 'button';
      done.addEventListener('click', () => completeNudge(r, null));
      waitingList.append(nudgeRowElement(r, done));
    }
    nudgeEls.panelList.append(waitingList);

    nudgeEls.panelList.append(el('p', 'nudge-panel-heading', 'Recently done'));
    if (!nudgeState.completed.length) {
      nudgeEls.panelList.append(el('p', 'nudge-empty', 'Nudges you finish will gather here.'));
    }
    const doneList = el('ul', 'nudge-rows');
    for (const c of nudgeState.completed) {
      const text = el('div', 'nudge-item-text');
      text.append(el('p', 'nudge-item-title', c.title), el('p', 'nudge-item-when', `Done ${formatNudgeWhen(c.completedAt)}`));
      const row = el('li', 'nudge-item is-done');
      row.append(text);
      doneList.append(row);
    }
    nudgeEls.panelList.append(doneList);
  }

  // Shows due nudges as small cards, at most MAX_TOASTS at a time. The rest wait quietly in the bell.
  function checkDueNudges() {
    const due = nudgeState.reminders
      .filter((r) => isDueNow(r) && r.notifiedFor !== dueKeyOf(r) && !nudgeState.shown.has(`${r.id}|${dueKeyOf(r)}`))
      .sort(byDueKey);
    const room = Math.max(0, MAX_TOASTS - nudgeEls.stack.children.length);
    // Nudges beyond the room left wait in the bell and show once a card is closed.
    due.slice(0, room).forEach(showNudgeToast);
    renderNudgeBell();
  }

  // Records on the server that this due time has been shown, so a reload does not show it again.
  async function markNotified(r) {
    const key = dueKeyOf(r);
    nudgeState.shown.add(`${r.id}|${key}`);
    r.notifiedFor = key;
    try {
      await api(`/api/reminders/${r.id}/notified`, { method: 'POST', body: JSON.stringify({ key }) });
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  function showNudgeToast(r) {
    const card = el('section', 'nudge-toast');
    card.dataset.id = String(r.id);
    card.setAttribute('aria-label', `Nudge: ${r.title}`);
    const head = el('div', 'nudge-toast-head');
    head.append(el('span', 'nudge-toast-kicker', 'A little nudge'), el('span', 'nudge-toast-when', formatNudgeWhen(dueKeyOf(r))));
    card.append(head, el('p', 'nudge-toast-title', r.title));
    if (r.note) card.append(el('p', 'nudge-toast-note', r.note));

    const actions = el('div', 'nudge-toast-actions');
    const done = el('button', 'btn btn-small btn-red', 'Done');
    const snooze = el('button', 'btn btn-small btn-ghost', 'Snooze');
    const dismiss = el('button', 'btn btn-small btn-ghost', 'Dismiss');
    done.type = 'button';
    snooze.type = 'button';
    dismiss.type = 'button';
    snooze.setAttribute('aria-expanded', 'false');

    const options = el('div', 'nudge-snooze');
    options.hidden = true;
    const choices = [
      ['10 minutes', () => Date.now() + 10 * 60 * 1000],
      ['1 hour', () => Date.now() + 60 * 60 * 1000],
      ['Tomorrow, 9am', () => {
        const t = new Date();
        t.setDate(t.getDate() + 1);
        t.setHours(9, 0, 0, 0);
        return t.getTime();
      }],
    ];
    for (const [label, untilFn] of choices) {
      const choice = el('button', 'btn btn-small btn-ghost', label);
      choice.type = 'button';
      choice.addEventListener('click', () => snoozeNudge(r, untilFn(), card));
      options.append(choice);
    }

    done.addEventListener('click', () => completeNudge(r, card));
    snooze.addEventListener('click', () => {
      options.hidden = !options.hidden;
      snooze.setAttribute('aria-expanded', String(!options.hidden));
    });
    dismiss.addEventListener('click', () => card.remove());
    actions.append(done, snooze, dismiss);
    card.append(actions, options);
    nudgeEls.stack.append(card);

    nudgeEls.bell.classList.remove('is-ringing');
    void nudgeEls.bell.offsetWidth; // restart the gentle ring if it is already playing
    nudgeEls.bell.classList.add('is-ringing');
    markNotified(r);
  }

  async function snoozeNudge(r, untilMs, card) {
    try {
      const updated = await api(`/api/reminders/${r.id}/snooze`, {
        method: 'POST',
        body: JSON.stringify({ until: new Date(untilMs).toISOString() }),
      });
      replaceNudge(updated);
      card.remove();
      announceNudge(`Snoozed until ${formatNudgeWhen(updated.snoozedUntil)}`);
      renderNudgeBell();
      renderNudgeList();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  async function completeNudge(r, card) {
    const body = {};
    if (r.recurrence !== 'none') {
      // Moves a repeating nudge on to its next time, skipping any occurrences that have already passed.
      const next = nextOccurrence(r.dueLocal, r.recurrence, Date.now());
      body.nextLocal = localKeyOf(next);
      body.nextAt = next.toISOString();
    }
    try {
      const updated = await api(`/api/reminders/${r.id}/done`, { method: 'POST', body: JSON.stringify(body) });
      replaceNudge(updated);
      if (card) card.remove();
      announceNudge(updated.status === 'done'
        ? `${r.title} is done`
        : `${r.title} is set for ${formatNudgeWhen(updated.dueAt)}`);
      await loadNudges();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  async function deleteNudge(r) {
    if (!confirm(`Delete "${r.title}"? Anything you finished stays in Recently done.`)) return;
    try {
      await api(`/api/reminders/${r.id}`, { method: 'DELETE' });
      nudgeState.reminders = nudgeState.reminders.filter((x) => x.id !== r.id);
      nudgeEls.stack.querySelectorAll(`[data-id="${r.id}"]`).forEach((n) => n.remove());
      if (nudgeState.editingId === r.id) resetNudgeForm();
      renderNudgeBell();
      renderNudgeList();
      if (!nudgeEls.panel.hidden) renderNudgePanel();
      announceNudge('Nudge deleted');
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  function fillDefaultWhen() {
    const t = new Date();
    t.setMinutes(0, 0, 0);
    t.setHours(t.getHours() + 1);
    nudgeEls.date.value = `${t.getFullYear()}-${nudgePad(t.getMonth() + 1)}-${nudgePad(t.getDate())}`;
    nudgeEls.time.value = `${nudgePad(t.getHours())}:${nudgePad(t.getMinutes())}`;
  }

  function resetNudgeForm() {
    nudgeState.editingId = null;
    nudgeEls.form.reset();
    nudgeEls.heading.textContent = 'Set a nudge';
    nudgeEls.submit.textContent = 'Set nudge';
    nudgeEls.cancel.hidden = true;
    nudgeEls.msg.textContent = '';
    fillDefaultWhen();
  }

  function startNudgeEdit(r) {
    nudgeState.editingId = r.id;
    nudgeEls.title.value = r.title;
    nudgeEls.note.value = r.note;
    nudgeEls.date.value = r.dueLocal.slice(0, 10);
    nudgeEls.time.value = r.dueLocal.slice(11, 16);
    nudgeEls.repeat.value = r.recurrence;
    nudgeEls.heading.textContent = 'Edit this nudge';
    nudgeEls.submit.textContent = 'Save changes';
    nudgeEls.cancel.hidden = false;
    nudgeEls.msg.textContent = '';
    nudgeEls.title.focus();
    nudgeEls.form.scrollIntoView({ block: 'nearest' });
  }

  nudgeEls.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = nudgeEls.title.value.trim();
    const date = nudgeEls.date.value;
    const time = nudgeEls.time.value;
    if (!title) {
      nudgeEls.msg.textContent = 'Give your nudge a title';
      nudgeEls.title.focus();
      return;
    }
    if (!date || !time) {
      nudgeEls.msg.textContent = 'Choose a date and time';
      return;
    }
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    const when = new Date(y, m - 1, d, hh, mm);
    if (Number.isNaN(when.getTime())) {
      nudgeEls.msg.textContent = 'Choose a date and time';
      return;
    }
    const body = {
      title,
      note: nudgeEls.note.value.trim(),
      dueLocal: `${date} ${time}`,
      dueAt: when.toISOString(),
      recurrence: nudgeEls.repeat.value,
    };
    const editing = nudgeState.editingId;
    nudgeEls.submit.disabled = true;
    try {
      if (editing) await api(`/api/reminders/${editing}`, { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/reminders', { method: 'POST', body: JSON.stringify(body) });
      resetNudgeForm();
      announceNudge(editing ? 'Nudge updated' : 'Nudge set');
      await loadNudges();
    } catch (err) {
      nudgeEls.msg.textContent = err.message;
    } finally {
      nudgeEls.submit.disabled = false;
    }
  });
  nudgeEls.cancel.addEventListener('click', resetNudgeForm);

  nudgeEls.bell.addEventListener('click', (e) => {
    e.stopPropagation();
    setNudgePanel(nudgeEls.panel.hidden);
  });
  document.addEventListener('click', (e) => {
    if (!nudgeEls.panel.hidden && !nudgeEls.panel.contains(e.target) && !nudgeEls.bell.contains(e.target)) {
      setNudgePanel(false);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !nudgeEls.panel.hidden) {
      setNudgePanel(false);
      nudgeEls.bell.focus();
    }
  });
  nudgeEls.bell.addEventListener('animationend', () => nudgeEls.bell.classList.remove('is-ringing'));
  resetNudgeForm();

  // ---------- Recipes to Love: a personal cookbook ----------
  // Recipes live in their own tables. Amounts are stored as numbers where they can be scaled,
  // and as typed, so "a pinch" or "to taste" is never changed by the serving switch.
  const RECIPE_CATEGORIES = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Desserts', 'Drinks', 'Other'];
  const RECIPE_SORTS = { recent: 'Most recently added', alpha: 'Alphabetical', favorites: 'Favourites first' };
  const recipeState = {
    mode: 'list', // 'list' | 'detail' | 'edit'
    recipes: [],
    filters: { q: '', category: 'All', sort: 'recent' },
    loadToken: 0,
    current: null, // full recipe shown in the detail page
    target: null, // servings the detail page is scaled to
    ingList: null,
    editId: null,
    editDirty: false,
    photo: undefined, // undefined: unchanged, '': removed, data URL: new photograph
    cookChecked: new Set(),
    cookReturnFocus: null,
  };
  const rEl = (id) => document.getElementById(id);
  const UNICODE_FRACTIONS = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
  const FRACTION_STEPS = [[1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '1/2'], [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'], [7 / 8, '7/8']];

  function recipeEditorDirty() {
    return recipeState.mode === 'edit' && recipeState.editDirty;
  }

  // Shared by every "leave this page" action: unsaved diary text or an unsaved recipe both stop it.
  function canLeaveView() {
    if (!state.dirty && !recipeEditorDirty()) return true;
    return confirm('You have unsaved changes. Leave without saving?');
  }

  // Reads what was typed for an amount. Numbers, fractions and decimals can be scaled; anything else cannot.
  function parseAmount(raw) {
    const text = String(raw || '').trim();
    if (!text) return { quantity: null, quantityText: '' };
    const norm = text.replace(/[½⅓⅔¼¾⅛⅜⅝⅞]/g, (c) => ` ${UNICODE_FRACTIONS[c]}`).replace(/\s+/g, ' ').trim();
    const frac = (a, b) => (Number(b) ? Number(a) / Number(b) : NaN);
    let m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(norm);
    if (m) return numericAmount(Number(m[1]) + frac(m[2], m[3]), text);
    m = /^(\d+)\s*\/\s*(\d+)$/.exec(norm);
    if (m) return numericAmount(frac(m[1], m[2]), text);
    m = /^(\d*\.?\d+)$/.exec(norm);
    if (m) return numericAmount(Number(m[1]), text);
    return { quantity: null, quantityText: text };
  }

  function numericAmount(value, text) {
    return Number.isFinite(value) && value >= 0 ? { quantity: value, quantityText: text } : { quantity: null, quantityText: text };
  }

  // Shows a scaled amount as a tidy fraction (1 1/2, 2/3) and falls back to a decimal for odd values.
  function formatAmount(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '';
    if (Math.abs(n - Math.round(n)) < 0.02) return String(Math.round(n));
    const whole = Math.floor(n);
    const rem = n - whole;
    let best = null;
    let bestDiff = Infinity;
    for (const step of FRACTION_STEPS) {
      const diff = Math.abs(rem - step[0]);
      if (diff < bestDiff) { best = step; bestDiff = diff; }
    }
    if (!best || bestDiff > 0.02) return String(Number(n.toFixed(2)));
    return whole === 0 ? best[1] : `${whole} ${best[1]}`;
  }

  function scaledAmount(ingredient) {
    if (ingredient.quantity === null || ingredient.quantity === undefined) return null;
    return ingredient.quantity * (recipeState.target / recipeState.current.servings);
  }

  function ingredientText(ingredient) {
    const amount = scaledAmount(ingredient);
    const quantity = amount === null ? ingredient.quantityText : formatAmount(amount);
    return [quantity, ingredient.unit, ingredient.name].filter(Boolean).join(' ');
  }

  function recipeImageUrl(recipe) {
    return `/api/recipes/${recipe.id}/image?v=${encodeURIComponent(recipe.updatedAt)}`;
  }

  function recipeMetaText(recipe) {
    const parts = [];
    if (recipe.prepMinutes !== null) parts.push(`Prep ${recipe.prepMinutes} min`);
    if (recipe.cookMinutes !== null) parts.push(`Cook ${recipe.cookMinutes} min`);
    parts.push(`Serves ${formatAmount(recipe.servings)}`);
    return parts.join(' · ');
  }

  function formatCookDate(day) {
    return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function showRecipePane(mode) {
    recipeState.mode = mode;
    rEl('recipeListView').hidden = mode !== 'list';
    rEl('recipeDetailView').hidden = mode !== 'detail';
    rEl('recipeEditView').hidden = mode !== 'edit';
    const shown = { list: 'recipeListView', detail: 'recipeDetailView', edit: 'recipeEditView' }[mode];
    rEl(shown).scrollIntoView({ block: 'start' });
  }

  function renderRecipesStage() {
    if (recipeState.mode !== 'list' && !recipeEditorDirty()) showRecipePane('list');
    loadRecipes();
  }

  async function loadRecipes() {
    const token = ++recipeState.loadToken;
    const f = recipeState.filters;
    const params = new URLSearchParams({ q: f.q, category: f.category, sort: f.sort });
    let list;
    try {
      list = await api(`/api/recipes?${params}`);
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    if (token !== recipeState.loadToken) return;
    recipeState.recipes = list;
    renderRecipeGrid();
  }

  function renderRecipeFilters() {
    const box = rEl('recipeFilters');
    box.replaceChildren();
    for (const cat of ['All', ...RECIPE_CATEGORIES]) {
      const chip = el('button', 'recipe-chip', cat);
      chip.type = 'button';
      chip.dataset.category = cat;
      chip.setAttribute('aria-pressed', String(recipeState.filters.category === cat));
      chip.classList.toggle('is-active', recipeState.filters.category === cat);
      chip.addEventListener('click', () => {
        recipeState.filters.category = cat;
        renderRecipeFilters();
        loadRecipes();
      });
      box.append(chip);
    }
  }

  function renderRecipeGrid() {
    const grid = rEl('recipeGrid');
    const list = recipeState.recipes;
    const f = recipeState.filters;
    const filtered = f.q || f.category !== 'All';
    grid.replaceChildren();
    rEl('recipeCount').textContent = `${list.length} ${list.length === 1 ? 'recipe' : 'recipes'}`;
    if (!list.length) {
      grid.append(el('p', 'recipes-empty', filtered
        ? 'No recipes match those filters yet.'
        : 'No recipes yet. Add the first one you love.'));
      return;
    }
    for (const recipe of list) grid.append(buildRecipeCard(recipe));
  }

  function buildRecipeCard(recipe) {
    const card = el('article', 'recipe-card');
    card.dataset.id = String(recipe.id);

    const media = el('button', 'recipe-card-media');
    media.type = 'button';
    media.setAttribute('aria-label', `Open ${recipe.title}`);
    if (recipe.hasPhoto) {
      const img = document.createElement('img');
      img.src = recipeImageUrl(recipe);
      img.alt = '';
      img.loading = 'lazy';
      media.append(img);
    } else {
      media.append(el('span', 'recipe-card-blank', 'No photograph yet'));
    }
    media.addEventListener('click', () => openRecipe(recipe.id));

    const body = el('div', 'recipe-card-body');
    const top = el('div', 'recipe-card-top');
    top.append(el('p', 'recipe-card-cat', recipe.cuisine ? `${recipe.category} · ${recipe.cuisine}` : recipe.category));
    const fav = favoriteButton(recipe, () => toggleRecipeFavorite(recipe.id));
    top.append(fav);

    const title = el('button', 'recipe-card-title', recipe.title);
    title.type = 'button';
    title.addEventListener('click', () => openRecipe(recipe.id));

    body.append(top, title);
    if (recipe.description) body.append(el('p', 'recipe-card-desc', recipe.description));
    body.append(el('p', 'recipe-card-meta', recipeMetaText(recipe)));
    card.append(media, body);
    return card;
  }

  function favoriteButton(recipe, onClick) {
    const btn = el('button', `recipe-fav${recipe.favorite ? ' is-on' : ''}`, recipe.favorite ? '♥' : '♡');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(recipe.favorite));
    btn.setAttribute('aria-label', `${recipe.favorite ? 'Remove from' : 'Add to'} favourites: ${recipe.title}`);
    btn.title = recipe.favorite ? 'A personal favourite' : 'Mark as a favourite';
    btn.addEventListener('click', onClick);
    return btn;
  }

  async function toggleRecipeFavorite(id) {
    const known = recipeState.recipes.find((r) => r.id === id)
      || (recipeState.current && recipeState.current.id === id ? recipeState.current : null);
    if (!known) return;
    try {
      const updated = await api(`/api/recipes/${id}/favorite`, {
        method: 'PUT',
        body: JSON.stringify({ favorite: !known.favorite }),
      });
      const row = recipeState.recipes.find((r) => r.id === id);
      if (row) row.favorite = updated.favorite;
      if (recipeState.mode === 'list') renderRecipeGrid();
      if (recipeState.current && recipeState.current.id === id) {
        recipeState.current.favorite = updated.favorite;
        renderRecipeDetail({ animate: false });
      }
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  async function openRecipe(id) {
    if (!canLeaveView()) return;
    let recipe;
    try {
      recipe = await api(`/api/recipes/${id}`);
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    recipeState.editDirty = false;
    recipeState.current = recipe;
    recipeState.target = recipe.servings;
    renderRecipeDetail({ animate: true });
    showRecipePane('detail');
  }

  function showRecipeList() {
    if (!canLeaveView()) return;
    recipeState.editDirty = false;
    showRecipePane('list');
    loadRecipes();
  }

  function renderRecipeDetail({ animate = true } = {}) {
    const r = recipeState.current;
    const box = rEl('recipeDetailView');
    box.replaceChildren();

    const back = el('button', 'btn btn-ghost btn-small recipe-back', '← Back to the recipe book');
    back.type = 'button';
    back.addEventListener('click', showRecipeList);

    const sheet = el('article', 'recipe-sheet');
    const head = el('header', 'recipe-sheet-head');
    const figure = el('div', 'recipe-sheet-photo');
    if (r.hasPhoto) {
      const img = document.createElement('img');
      img.src = recipeImageUrl(r);
      img.alt = `Photograph of ${r.title}`;
      figure.append(img);
    } else {
      figure.append(el('span', 'recipe-card-blank', 'No photograph yet'));
    }

    const info = el('div', 'recipe-sheet-info');
    info.append(el('p', 'recipe-sheet-cat', r.cuisine ? `${r.category} · ${r.cuisine}` : r.category));
    info.append(el('h3', 'recipe-sheet-title', r.title));
    if (r.description) info.append(el('p', 'recipe-sheet-desc', r.description));
    info.append(el('p', 'recipe-sheet-meta', recipeMetaText(r)));
    if (r.source) {
      const src = el('p', 'recipe-sheet-source', 'From ');
      if (/^https?:\/\//i.test(r.source)) {
        const a = document.createElement('a');
        a.href = r.source;
        a.textContent = r.source;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        src.append(a);
      } else {
        src.append(document.createTextNode(r.source));
      }
      info.append(src);
    }

    const actions = el('div', 'recipe-sheet-actions');
    const cook = el('button', 'btn btn-red', "Let's Make This");
    cook.type = 'button';
    cook.addEventListener('click', openCookMode);
    const fav = el('button', `btn btn-ghost${r.favorite ? ' is-on' : ''}`, r.favorite ? '♥ A favourite' : '♡ Mark as favourite');
    fav.type = 'button';
    fav.setAttribute('aria-pressed', String(r.favorite));
    fav.addEventListener('click', () => toggleRecipeFavorite(r.id));
    const edit = el('button', 'btn btn-ghost', 'Edit recipe');
    edit.type = 'button';
    edit.addEventListener('click', () => openRecipeEditor(r));
    const del = el('button', 'btn btn-ghost rf-danger', 'Delete recipe');
    del.type = 'button';
    del.addEventListener('click', () => deleteRecipe(r));
    actions.append(cook, fav, edit, del);
    info.append(actions);

    head.append(figure, info);
    sheet.append(head);

    const body = el('div', 'recipe-sheet-body');
    body.append(buildIngredientsPanel(), buildStepsPanel(r));
    sheet.append(body, buildAdjustmentsPanel(r), buildCookHistoryPanel(r));
    if (r.notes) {
      const notes = el('section', 'recipe-panel recipe-notes');
      notes.append(el('h4', 'recipe-panel-title', 'Personal notes and substitutions'));
      notes.append(el('p', 'recipe-notes-text', r.notes));
      sheet.append(notes);
    }

    box.append(back, sheet);
    if (animate) {
      box.classList.add('is-opening');
      box.addEventListener('animationend', () => box.classList.remove('is-opening'), { once: true });
    }
  }

  function buildIngredientsPanel() {
    const r = recipeState.current;
    const panel = el('section', 'recipe-panel recipe-ingredients');
    panel.append(el('h4', 'recipe-panel-title', 'Ingredients'));

    const serve = el('div', 'serve-switch');
    serve.append(el('span', 'serve-label', 'Serves'));
    const fewer = el('button', 'serve-step', '−');
    fewer.type = 'button';
    fewer.setAttribute('aria-label', 'Serve fewer');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0.25';
    input.max = '1000';
    input.step = 'any';
    input.inputMode = 'decimal';
    input.className = 'serve-input';
    input.setAttribute('aria-label', 'Number of servings');
    input.value = String(recipeState.target);
    const more = el('button', 'serve-step', '+');
    more.type = 'button';
    more.setAttribute('aria-label', 'Serve more');
    const reset = el('button', 'serve-reset', `Original (${formatAmount(r.servings)})`);
    reset.type = 'button';

    const setTarget = (value) => {
      if (!Number.isFinite(value) || value <= 0 || value > 1000) return;
      recipeState.target = value;
      input.value = String(Number(value.toFixed(2)));
      renderIngredientList();
    };
    fewer.addEventListener('click', () => setTarget(Math.max(0.25, recipeState.target - 1)));
    more.addEventListener('click', () => setTarget(recipeState.target + 1));
    reset.addEventListener('click', () => setTarget(r.servings));
    input.addEventListener('change', () => setTarget(Number(input.value)));
    serve.append(fewer, input, more, reset);
    panel.append(serve);

    recipeState.ingList = el('ul', 'ing-list');
    panel.append(recipeState.ingList);
    renderIngredientList();
    panel.append(el('p', 'recipe-panel-note', 'Amounts without a number, such as "a pinch", stay as written.'));
    return panel;
  }

  function renderIngredientList() {
    const list = recipeState.ingList;
    if (!list) return;
    list.replaceChildren();
    if (!recipeState.current.ingredients.length) {
      list.append(el('li', 'recipe-panel-note', 'No ingredients listed yet.'));
      return;
    }
    for (const ing of recipeState.current.ingredients) {
      list.append(el('li', 'ing-item', ingredientText(ing)));
    }
  }

  function buildStepsPanel(r) {
    const panel = el('section', 'recipe-panel recipe-steps');
    panel.append(el('h4', 'recipe-panel-title', 'Instructions'));
    if (!r.steps.length) {
      panel.append(el('p', 'recipe-panel-note', 'No steps written yet.'));
      return panel;
    }
    const ol = el('ol', 'steps-list');
    for (const step of r.steps) ol.append(el('li', 'step-item', step.body));
    panel.append(ol);
    return panel;
  }

  function buildAdjustmentsPanel(r) {
    const panel = el('section', 'recipe-panel adjust-panel');
    const heading = el('h4', 'recipe-panel-title');
    heading.append(document.createTextNode('Little Adjustments '));
    heading.append(el('span', 'handwritten', 'my own hand'));
    panel.append(heading);
    panel.append(el('p', 'recipe-panel-note', 'Your changes, substitutions and tips. The instructions above stay as they were written.'));
    const text = document.createElement('textarea');
    text.rows = 4;
    text.maxLength = 4000;
    text.value = r.adjustments;
    text.setAttribute('aria-label', 'Little Adjustments');
    panel.append(text);
    const save = el('button', 'btn btn-ghost btn-small', 'Save adjustments');
    save.type = 'button';
    save.addEventListener('click', async () => {
      try {
        const updated = await api(`/api/recipes/${r.id}/adjustments`, {
          method: 'PUT',
          body: JSON.stringify({ adjustments: text.value }),
        });
        recipeState.current = updated;
        setStatus('Adjustments saved');
      } catch (err) {
        setStatus(err.message, 'error');
      }
    });
    panel.append(save);
    return panel;
  }

  function buildCookHistoryPanel(r) {
    const panel = el('section', 'recipe-panel cook-history');
    panel.append(el('h4', 'recipe-panel-title', 'Made with Love'));
    panel.append(el('p', 'recipe-panel-note', 'A simple record of when you cooked it, how it turned out and what to change next time.'));

    const list = el('ul', 'cook-list');
    if (!r.cooks.length) list.append(el('li', 'recipe-panel-note', 'Not cooked yet. Add the first time below.'));
    for (const cook of r.cooks) {
      const item = el('li', 'cook-item');
      const top = el('div', 'cook-item-top');
      top.append(el('span', 'cook-date', formatCookDate(cook.cookedOn)));
      top.append(el('span', 'cook-rating', cook.rating ? `${'★'.repeat(cook.rating)}${'☆'.repeat(5 - cook.rating)}` : 'No rating'));
      const rating = top.querySelector('.cook-rating');
      if (cook.rating) rating.setAttribute('aria-label', `${cook.rating} out of 5`);
      item.append(top);
      if (cook.nextTime) item.append(el('p', 'cook-next', `Next time: ${cook.nextTime}`));
      const remove = el('button', 'btn btn-ghost btn-small', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove the record from ${formatCookDate(cook.cookedOn)}`);
      remove.addEventListener('click', () => deleteCookRecord(r, cook));
      item.append(remove);
      list.append(item);
    }
    panel.append(list);

    const form = el('form', 'cook-form');
    const dateLabel = el('label', 'rf-field', 'Day cooked');
    const date = document.createElement('input');
    date.type = 'date';
    const now = new Date();
    date.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    dateLabel.append(date);
    const ratingLabel = el('label', 'rf-field', 'How it turned out');
    const rating = document.createElement('select');
    rating.append(new Option('No rating', ''));
    for (let i = 5; i >= 1; i -= 1) rating.append(new Option(`${i} of 5`, String(i)));
    ratingLabel.append(rating);
    const nextLabel = el('label', 'rf-field rf-wide', 'What I would change next time');
    const next = document.createElement('textarea');
    next.rows = 2;
    next.maxLength = 1000;
    nextLabel.append(next);
    const add = el('button', 'btn btn-red btn-small', 'Add to history');
    add.type = 'submit';
    form.append(dateLabel, ratingLabel, nextLabel, add);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const updated = await api(`/api/recipes/${r.id}/cooks`, {
          method: 'POST',
          body: JSON.stringify({ cookedOn: date.value, rating: rating.value ? Number(rating.value) : null, nextTime: next.value }),
        });
        recipeState.current = updated;
        renderRecipeDetail({ animate: false });
        setStatus('Added to your cooking history');
      } catch (err) {
        setStatus(err.message, 'error');
      }
    });
    panel.append(form);
    return panel;
  }

  async function deleteCookRecord(r, cook) {
    if (!confirm(`Remove the cooking record from ${formatCookDate(cook.cookedOn)}?`)) return;
    try {
      const updated = await api(`/api/recipes/${r.id}/cooks/${cook.id}`, { method: 'DELETE' });
      if (updated === null) {
        recipeState.current.cooks = recipeState.current.cooks.filter((c) => c.id !== cook.id);
      } else {
        recipeState.current = updated;
      }
      renderRecipeDetail({ animate: false });
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  async function deleteRecipe(recipe) {
    if (!confirm(`Delete "${recipe.title}"? Its ingredients, steps, adjustments and cooking history will go too.`)) return;
    try {
      await api(`/api/recipes/${recipe.id}`, { method: 'DELETE' });
      recipeState.editDirty = false;
      recipeState.current = null;
      setStatus('Recipe deleted');
      showRecipePane('list');
      loadRecipes();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  // ----- Cooking mode: a quiet view of one recipe. Ticking steps is not saved and never changes the recipe.
  function openCookMode() {
    const r = recipeState.current;
    const overlay = rEl('cookMode');
    recipeState.cookChecked = new Set();
    recipeState.cookReturnFocus = document.activeElement;
    overlay.replaceChildren();

    const head = el('header', 'cook-head');
    const titles = el('div', 'cook-head-text');
    titles.append(el('p', 'cook-kicker', "Let's make this"));
    const title = el('h2', 'cook-title', r.title);
    title.id = 'cookTitle';
    titles.append(title);
    const leave = el('button', 'btn btn-ghost', 'Leave cooking mode');
    leave.type = 'button';
    leave.addEventListener('click', closeCookMode);
    head.append(titles, leave);

    const body = el('div', 'cook-body');
    const ingredients = el('aside', 'cook-ingredients');
    ingredients.append(el('h3', 'cook-section-title', 'Ingredients'));
    ingredients.append(el('p', 'cook-serves', `For ${formatAmount(recipeState.target)} ${recipeState.target === 1 ? 'serving' : 'servings'}`));
    const ul = el('ul', 'cook-ing-list');
    for (const ing of r.ingredients) ul.append(el('li', 'cook-ing', ingredientText(ing)));
    if (!r.ingredients.length) ul.append(el('li', 'cook-ing', 'No ingredients listed yet.'));
    ingredients.append(ul);

    const steps = el('section', 'cook-steps');
    steps.append(el('h3', 'cook-section-title', 'Instructions'));
    const ol = el('ol', 'cook-step-list');
    r.steps.forEach((step) => {
      const li = el('li', 'cook-step');
      const label = el('label', 'cook-step-label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => {
        if (box.checked) recipeState.cookChecked.add(step.id); else recipeState.cookChecked.delete(step.id);
        li.classList.toggle('is-done', box.checked);
      });
      label.append(box, el('span', 'cook-step-text', step.body));
      li.append(label);
      ol.append(li);
    });
    if (!r.steps.length) ol.append(el('li', 'cook-step', 'No steps written yet.'));
    steps.append(ol);

    body.append(ingredients, steps);
    overlay.append(head, body);
    overlay.hidden = false;
    overlay.classList.add('is-open');
    leave.focus();
  }

  function closeCookMode() {
    const overlay = rEl('cookMode');
    overlay.hidden = true;
    overlay.replaceChildren();
    overlay.classList.remove('is-open');
    recipeState.cookChecked = new Set();
    const back = recipeState.cookReturnFocus;
    if (back && typeof back.focus === 'function' && document.contains(back)) back.focus();
  }

  // ----- Editor
  function clearRecipeRows() {
    rEl('rfIngredients').replaceChildren();
    rEl('rfSteps').replaceChildren();
  }

  function addIngredientRow(ing = {}) {
    const row = el('div', 'rf-row rf-ingredient');
    const amount = document.createElement('input');
    amount.type = 'text';
    amount.placeholder = '1 1/2';
    amount.maxLength = 40;
    amount.setAttribute('aria-label', 'Amount');
    amount.value = ing.quantityText || (ing.quantity !== null && ing.quantity !== undefined ? String(ing.quantity) : '');
    const unit = document.createElement('input');
    unit.type = 'text';
    unit.placeholder = 'cups';
    unit.maxLength = 30;
    unit.setAttribute('aria-label', 'Unit');
    unit.value = ing.unit || '';
    const name = document.createElement('input');
    name.type = 'text';
    name.placeholder = 'plain flour';
    name.maxLength = 200;
    name.setAttribute('aria-label', 'Ingredient');
    name.value = ing.name || '';
    const remove = el('button', 'btn btn-ghost btn-small', 'Remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove this ingredient');
    remove.addEventListener('click', () => { row.remove(); markRecipeDirty(); });
    row.append(amount, unit, name, remove);
    rEl('rfIngredients').append(row);
  }

  function renumberSteps() {
    [...rEl('rfSteps').children].forEach((row, i) => {
      row.querySelector('.rf-step-no').textContent = `${i + 1}.`;
      row.querySelector('textarea').setAttribute('aria-label', `Step ${i + 1}`);
    });
  }

  function addStepRow(text = '') {
    const row = el('div', 'rf-row rf-step');
    row.append(el('span', 'rf-step-no', ''));
    const body = document.createElement('textarea');
    body.rows = 2;
    body.maxLength = 2000;
    body.value = text;
    const remove = el('button', 'btn btn-ghost btn-small', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', () => { row.remove(); renumberSteps(); markRecipeDirty(); });
    row.append(body, remove);
    rEl('rfSteps').append(row);
    renumberSteps();
  }

  function setPhotoPreview(src) {
    const box = rEl('rfPhotoPreview');
    box.replaceChildren();
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = 'Photograph of this recipe';
      box.append(img);
    } else {
      box.append(el('span', 'recipe-card-blank', 'No photograph yet'));
    }
  }

  function markRecipeDirty() {
    if (recipeState.mode === 'edit') recipeState.editDirty = true;
  }

  function openRecipeEditor(recipe) {
    recipeState.editId = recipe ? recipe.id : null;
    recipeState.photo = undefined;
    fillRecipeFields(recipe);
    clearRecipeRows();
    const ingredients = recipe ? recipe.ingredients : [];
    if (ingredients.length) ingredients.forEach((ing) => addIngredientRow(ing));
    else addIngredientRow();
    const steps = recipe ? recipe.steps : [];
    if (steps.length) steps.forEach((s) => addStepRow(s.body));
    else addStepRow();
    setPhotoPreview(recipe && recipe.hasPhoto ? recipeImageUrl(recipe) : '');
    rEl('recipeFormHeading').textContent = recipe ? 'Edit recipe' : 'New recipe';
    rEl('rfDelete').hidden = !recipe;
    rEl('rfMsg').textContent = '';
    recipeState.editDirty = false;
    showRecipePane('edit');
    rEl('rfTitle').focus();
  }

  function fillRecipeFields(recipe) {
    rEl('rfTitle').value = recipe ? recipe.title : '';
    rEl('rfDescription').value = recipe ? recipe.description : '';
    rEl('rfCategory').value = recipe ? recipe.category : 'Other';
    rEl('rfCuisine').value = recipe ? recipe.cuisine : '';
    rEl('rfPrep').value = recipe && recipe.prepMinutes !== null ? recipe.prepMinutes : '';
    rEl('rfCook').value = recipe && recipe.cookMinutes !== null ? recipe.cookMinutes : '';
    rEl('rfServings').value = recipe ? recipe.servings : 4;
    rEl('rfFavorite').checked = recipe ? recipe.favorite : false;
    rEl('rfSource').value = recipe ? recipe.source : '';
    rEl('rfNotes').value = recipe ? recipe.notes : '';
  }

  function collectRecipeForm() {
    const ingredients = [...rEl('rfIngredients').children].map((row) => {
      const [amount, unit, name] = row.querySelectorAll('input');
      const parsed = parseAmount(amount.value);
      return { quantity: parsed.quantity, quantityText: parsed.quantityText, unit: unit.value.trim(), name: name.value.trim() };
    }).filter((i) => i.name || i.quantityText);
    const steps = [...rEl('rfSteps').querySelectorAll('textarea')].map((t) => t.value.trim()).filter(Boolean);
    const body = {
      title: rEl('rfTitle').value.trim(),
      description: rEl('rfDescription').value.trim(),
      category: rEl('rfCategory').value,
      cuisine: rEl('rfCuisine').value.trim(),
      prepMinutes: rEl('rfPrep').value,
      cookMinutes: rEl('rfCook').value,
      servings: rEl('rfServings').value,
      favorite: rEl('rfFavorite').checked,
      source: rEl('rfSource').value.trim(),
      notes: rEl('rfNotes').value.trim(),
      ingredients,
      steps,
    };
    if (recipeState.photo !== undefined) body.photo = recipeState.photo;
    return body;
  }

  async function saveRecipe(e) {
    e.preventDefault();
    const msg = rEl('rfMsg');
    const body = collectRecipeForm();
    if (!body.title) {
      msg.textContent = 'Give your recipe a title';
      rEl('rfTitle').focus();
      return;
    }
    const editing = recipeState.editId;
    rEl('rfSave').disabled = true;
    try {
      const saved = await api(editing ? `/api/recipes/${editing}` : '/api/recipes', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      recipeState.editDirty = false;
      recipeState.current = saved;
      recipeState.target = saved.servings;
      recipeState.editId = saved.id;
      renderRecipeDetail({ animate: true });
      showRecipePane('detail');
      setStatus('Recipe saved');
      loadRecipes();
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      rEl('rfSave').disabled = false;
    }
  }

  async function readRecipePhoto(file) {
    const msg = rEl('rfMsg');
    try {
      const { dataUrl } = await readPhoto(file);
      recipeState.photo = dataUrl;
      setPhotoPreview(dataUrl);
      markRecipeDirty();
      msg.textContent = '';
    } catch (err) {
      msg.textContent = err.message;
    }
  }

  function initRecipes() {
    renderRecipeFilters();
    const search = rEl('recipeSearch');
    let timer = null;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        recipeState.filters.q = search.value.trim();
        loadRecipes();
      }, 250);
    });
    const sort = rEl('recipeSort');
    sort.addEventListener('change', () => {
      recipeState.filters.sort = sort.value;
      loadRecipes();
    });
    rEl('recipeNew').addEventListener('click', () => {
      if (!canLeaveView()) return;
      openRecipeEditor(null);
    });
    rEl('rfAddIngredient').addEventListener('click', () => { addIngredientRow(); markRecipeDirty(); });
    rEl('rfAddStep').addEventListener('click', () => { addStepRow(); markRecipeDirty(); });
    rEl('rfPhoto').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) readRecipePhoto(file);
      e.target.value = '';
    });
    rEl('rfRemovePhoto').addEventListener('click', () => {
      recipeState.photo = '';
      setPhotoPreview('');
      markRecipeDirty();
    });
    rEl('recipeForm').addEventListener('input', markRecipeDirty);
    rEl('recipeForm').addEventListener('change', markRecipeDirty);
    rEl('recipeForm').addEventListener('submit', saveRecipe);
    rEl('rfCancel').addEventListener('click', () => {
      if (recipeState.editDirty && !confirm('Discard your unsaved changes to this recipe?')) return;
      recipeState.editDirty = false;
      if (recipeState.editId) openRecipe(recipeState.editId);
      else showRecipePane('list');
    });
    rEl('rfDelete').addEventListener('click', () => {
      const r = recipeState.current;
      if (r) deleteRecipe(r);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !rEl('cookMode').hidden) closeCookMode();
    });
    window.addEventListener('beforeunload', (e) => {
      if (recipeEditorDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  // ---------- The Polaroid Parlour: every kept photo, with captions ----------
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  const parlour = { page: 1, pageSize: 24, sort: 'newest', year: '', month: '', place: '', flippedId: null };
  const parlourEls = {
    sort: document.getElementById('parlourSort'),
    year: document.getElementById('parlourYear'),
    month: document.getElementById('parlourMonth'),
    place: document.getElementById('parlourPlace'),
    grid: document.getElementById('parlourGrid'),
    count: document.getElementById('parlourCount'),
    empty: document.getElementById('parlourEmpty'),
    prev: document.getElementById('parlourPrev'),
    next: document.getElementById('parlourNext'),
    pageLabel: document.getElementById('parlourPage'),
  };

  parlourEls.month.append(new Option('All months', ''));
  MONTH_NAMES.forEach((name, i) => parlourEls.month.append(new Option(name, String(i + 1).padStart(2, '0'))));

  function fillParlourFilters(years, places) {
    if (!years.includes(parlour.year)) parlour.year = '';
    if (!places.includes(parlour.place)) parlour.place = '';
    parlourEls.year.replaceChildren(new Option('All years', ''), ...years.map((y) => new Option(y, y)));
    parlourEls.place.replaceChildren(new Option('All places', ''), ...places.map((p) => new Option(p, p)));
    parlourEls.year.value = parlour.year;
    parlourEls.place.value = parlour.place;
    parlourEls.month.value = parlour.month;
  }

  async function loadParlour() {
    const params = new URLSearchParams({ page: parlour.page, pageSize: parlour.pageSize, sort: parlour.sort });
    if (parlour.year) params.set('year', parlour.year);
    if (parlour.month) params.set('month', parlour.month);
    if (parlour.place) params.set('place', parlour.place);

    let data;
    try {
      data = await api(`/api/photos?${params}`);
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    if (state.view !== 'polaroids') return; // the reader has moved on

    fillParlourFilters(data.years, data.places);
    const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (parlour.page > totalPages) {
      parlour.page = totalPages;
      return loadParlour();
    }

    parlourEls.grid.replaceChildren(...data.items.map(polaroidCard));
    const filtered = Boolean(parlour.year || parlour.month || parlour.place);
    parlourEls.count.textContent = `${data.total} ${data.total === 1 ? 'photo' : 'photos'} kept${filtered ? ', filtered' : ''}`;
    parlourEls.empty.hidden = data.total > 0;
    parlourEls.empty.textContent = filtered
      ? 'No photos match these filters. Try another month, year or place.'
      : 'No photos yet. Add some to an entry in The Daybook and they will appear here.';
    parlourEls.prev.disabled = parlour.page <= 1;
    parlourEls.next.disabled = parlour.page >= totalPages;
    parlourEls.pageLabel.textContent = `Page ${parlour.page} of ${totalPages}`;
  }

  function polaroidCard(photo) {
    const li = el('li', 'polaroid');
    const inner = el('div', 'polaroid-inner');

    const front = el('div', 'polaroid-face polaroid-front');
    const img = el('img', 'polaroid-photo');
    img.src = `/api/photos/${photo._id}/image`;
    img.alt = photo.caption || photo.name || 'Kept photo';
    img.loading = 'lazy';
    const turnOver = el('button', 'btn btn-small btn-ghost polaroid-turn', 'Turn over');
    turnOver.type = 'button';
    front.append(img, turnOver);

    const back = el('div', 'polaroid-face polaroid-back');
    const caption = el('p', 'polaroid-caption', photo.caption || 'No caption yet');
    const when = el('p', 'polaroid-meta', [formatShortDate(photo.createdAt), photo.place].filter(Boolean).join(' · '));
    const readBtn = el('button', 'btn btn-small btn-ghost', 'Read this memory');
    const editBtn = el('button', 'btn btn-small btn-ghost', 'Edit caption');
    const backBtn = el('button', 'btn btn-small btn-ghost', 'Turn back');
    readBtn.type = 'button';
    editBtn.type = 'button';
    backBtn.type = 'button';
    const actions = el('div', 'polaroid-actions');
    actions.append(readBtn, editBtn, backBtn);
    back.append(caption, when, actions);
    inner.append(front, back);
    li.append(inner);

    // Hidden faces are made inert so their buttons are skipped by keyboard and screen readers.
    // The flipped card is remembered, so it stays turned over after a caption save reloads the list.
    const setFace = (showBack) => {
      li.classList.toggle('is-flipped', showBack);
      front.inert = showBack;
      back.inert = !showBack;
    };
    const flip = (showBack) => {
      parlour.flippedId = showBack ? photo._id : null;
      setFace(showBack);
      (showBack ? readBtn : turnOver).focus({ preventScroll: true });
    };
    setFace(parlour.flippedId === photo._id);
    turnOver.addEventListener('click', () => flip(true));
    backBtn.addEventListener('click', () => flip(false));
    readBtn.addEventListener('click', () => openInDaybook(photo.entryId));

    editBtn.addEventListener('click', () => {
      const box = el('textarea', 'body-input polaroid-caption-input');
      box.value = photo.caption || '';
      box.maxLength = 500;
      box.rows = 2;
      const save = el('button', 'btn btn-small btn-red', 'Save');
      const cancel = el('button', 'btn btn-small btn-ghost', 'Cancel');
      save.type = 'button';
      cancel.type = 'button';
      const bar = el('div', 'polaroid-actions');
      bar.append(save, cancel);
      caption.replaceWith(box);
      actions.replaceWith(bar);
      box.focus();
      cancel.addEventListener('click', () => loadParlour());
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await api(`/api/photos/${photo._id}`, { method: 'PUT', body: JSON.stringify({ caption: box.value.trim() }) });
          setStatus('Caption saved', 'ok');
          await loadParlour();
        } catch (err) {
          setStatus(err.message, 'error');
          save.disabled = false;
        }
      });
    });

    return li;
  }

  const resetAndLoadParlour = () => {
    parlour.page = 1;
    loadParlour();
  };
  parlourEls.sort.addEventListener('change', () => { parlour.sort = parlourEls.sort.value; resetAndLoadParlour(); });
  parlourEls.year.addEventListener('change', () => { parlour.year = parlourEls.year.value; resetAndLoadParlour(); });
  parlourEls.month.addEventListener('change', () => { parlour.month = parlourEls.month.value; resetAndLoadParlour(); });
  parlourEls.place.addEventListener('change', () => { parlour.place = parlourEls.place.value; resetAndLoadParlour(); });
  parlourEls.prev.addEventListener('click', () => { parlour.page -= 1; loadParlour(); });
  parlourEls.next.addEventListener('click', () => { parlour.page += 1; loadParlour(); });

  // ---------- Dearly Kept: favourites from every room in one list ----------
  const KEPT_KIND = { entry: 'Daybook entry', page: 'Page', intention: 'Sankalpa' };
  const keptSort = document.getElementById('keptSort');
  const keptList = document.getElementById('keptList');
  const keptCount = document.getElementById('keptCount');
  keptSort.addEventListener('change', loadKept);

  function sectionLabelOf(section) {
    if (section === 'daybook') return 'The Daybook';
    if (section === 'sankalpa') return 'Sankalpa';
    return SECTIONS[section] ? SECTIONS[section].label : section;
  }

  async function loadKept() {
    let items;
    try {
      items = await api(`/api/collection?sort=${encodeURIComponent(keptSort.value)}`);
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    if (state.view !== 'dearly') return;

    keptList.replaceChildren();
    keptCount.textContent = `${items.length} ${items.length === 1 ? 'keepsake' : 'keepsakes'}`;
    if (!items.length) {
      keptList.append(el('li', 'note', 'Nothing is kept yet. Press Favorite on an entry, a page or an intention, and it will gather here.'));
      return;
    }
    for (const item of items) {
      const li = el('li', `kept-item kept-${item.type}`);
      const card = el('button', 'kept-card');
      card.type = 'button';
      const top = el('div', 'kept-top');
      top.append(
        el('span', 'kept-kind', KEPT_KIND[item.type] || item.type),
        el('span', 'kept-stamp', '♥ Kept')
      );
      card.append(top);
      if (item.thumbId) {
        const frame = el('span', 'kept-photo');
        const img = el('img');
        img.src = `/api/photos/${item.thumbId}/image`;
        img.alt = '';
        img.loading = 'lazy';
        frame.append(img);
        card.append(frame);
      }
      card.append(
        el('h3', 'kept-title', item.title),
        el('p', 'kept-meta', `${sectionLabelOf(item.section)} · ${formatShortDate(item.date)}`),
        el('p', 'kept-excerpt', item.excerpt || 'No text yet.')
      );
      card.addEventListener('click', () => openKept(item));
      li.append(card);
      keptList.append(li);
    }
  }

  // Opens a kept item in the room where it lives.
  async function openKept(item) {
    if (!canLeaveView()) return;
    if (item.type === 'entry') {
      await openInDaybook(item.id);
    } else if (item.type === 'page') {
      setDirty(false);
      state.view = 'pages';
      state.section = item.section;
      els.search.value = '';
      applyView();
      await loadList();
      await openItem(item.id);
    } else {
      setDirty(false);
      state.view = 'sankalpa';
      state.highlightDay = item.id;
      applyView();
      await loadAll();
    }
  }

  async function toggleIntentionFavorite(row) {
    try {
      await api(`/api/intentions/${row.day}/favorite`, {
        method: 'PUT',
        body: JSON.stringify({ favorite: !row.favorite }),
      });
      await loadIntentions();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  // ---------- Sankalpa: daily intentions ----------
  const intentionInput = document.getElementById('intentionInput');
  const intentionList = document.getElementById('intentionList');
  const intentionDate = document.getElementById('intentionDate');

  function formatDayKey(key) {
    return parseDate(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  }

  // Scrolls to a saved intention and briefly highlights it (used when opened from Dearly Kept).
  function highlightIntention(day) {
    if (!day) return;
    const target = intentionList.querySelector(`.intention-item[data-day="${day}"]`);
    if (!target) {
      setStatus('That intention is no longer saved', 'error');
      return;
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      target.classList.remove('is-highlighted');
      void target.offsetWidth; // restart the highlight if it is already showing
      target.classList.add('is-highlighted');
      setTimeout(() => target.classList.remove('is-highlighted'), 2600);
    });
  }

  async function loadIntentions() {
    const today = todayKey();
    intentionDate.textContent = formatDayKey(today);
    let rows;
    try {
      rows = await api('/api/intentions');
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    // Don't overwrite a draft the person is still typing.
    if (!state.dirty) {
      const todays = rows.find((r) => r.day === today);
      intentionInput.value = todays ? todays.text : '';
    }
    intentionList.replaceChildren();
    if (!rows.length) {
      intentionList.append(el('li', 'note', 'Your intentions will gather here, one for each day.'));
      state.highlightDay = null;
      return;
    }
    for (const row of rows) {
      const isToday = row.day === today;
      const item = el('li', isToday ? 'intention-item is-today' : 'intention-item');
      item.dataset.day = row.day;
      const head = el('div', 'intention-head');
      const actions = el('div', 'intention-actions');
      const editBtn = el('button', 'btn btn-small btn-lime', 'Edit');
      const deleteBtn = el('button', 'btn btn-small btn-ghost', 'Delete');
      editBtn.type = 'button';
      deleteBtn.type = 'button';
      const favBtn = el('button', 'btn btn-small btn-ghost', row.favorite ? '♥ Favorited' : '♡ Favorite');
      favBtn.type = 'button';
      favBtn.setAttribute('aria-pressed', row.favorite ? 'true' : 'false');
      favBtn.addEventListener('click', () => toggleIntentionFavorite(row));
      actions.append(favBtn, editBtn, deleteBtn);
      head.append(el('span', 'intention-day', isToday ? 'Today' : formatDayKey(row.day)), actions);
      const text = el('p', 'intention-text', row.text);
      editBtn.addEventListener('click', () => startIntentionEdit(row, text));
      deleteBtn.addEventListener('click', () => deleteIntention(row));
      item.append(head, text);
      intentionList.append(item);
    }
    highlightIntention(state.highlightDay);
    state.highlightDay = null;
  }

  // Writes the intention for one day. An empty text clears that day.
  async function changeIntention(day, text) {
    try {
      await api(`/api/intentions/${day}`, { method: 'PUT', body: JSON.stringify({ text }) });
    } catch (err) {
      setStatus(err.message, 'error');
      return false;
    }
    return true;
  }

  // Turns one listed intention into a text box with Save and Cancel.
  function startIntentionEdit(row, textEl) {
    const area = el('textarea', 'body-input intention-input');
    area.value = row.text;
    area.maxLength = 2000;
    const bar = el('div', 'intention-actions');
    const saveBtn = el('button', 'btn btn-small btn-red', 'Save');
    const cancelBtn = el('button', 'btn btn-small btn-ghost', 'Cancel');
    saveBtn.type = 'button';
    cancelBtn.type = 'button';
    bar.append(saveBtn, cancelBtn);
    textEl.replaceWith(area, bar);
    area.focus();

    cancelBtn.addEventListener('click', () => loadIntentions());
    saveBtn.addEventListener('click', async () => {
      const text = area.value.trim();
      if (!text && !confirm('Saving an empty intention deletes it. Continue?')) return;
      if (!(await changeIntention(row.day, text))) return;
      setStatus(text ? 'Intention updated' : 'Intention deleted');
      await loadIntentions();
    });
  }

  async function deleteIntention(row) {
    if (!confirm('Delete this intention? This cannot be undone.')) return;
    if (!(await changeIntention(row.day, ''))) return;
    if (row.day === todayKey()) {
      intentionInput.value = '';
      setDirty(false);
    }
    setStatus('Intention deleted');
    await loadIntentions();
  }

  async function saveIntention() {
    const text = intentionInput.value.trim();
    try {
      await api(`/api/intentions/${todayKey()}`, { method: 'PUT', body: JSON.stringify({ text }) });
    } catch (err) {
      setStatus(err.message, 'error');
      return;
    }
    setDirty(false);
    setStatus(text ? 'Intention saved' : 'Intention cleared');
    await loadIntentions();
  }

  function renderStage() {
    if (state.view === 'garden') renderGarden();
    else if (state.view === 'weather') renderWeather();
    else if (state.view === 'passport') renderPassport();
    else if (state.view === 'letters') loadLetters();
    else if (state.view === 'sankalpa') loadIntentions();
    else if (state.view === 'polaroids') loadParlour();
    else if (state.view === 'dearly') loadKept();
    else if (state.view === 'nudges') loadNudges();
    else if (state.view === 'recipes') renderRecipesStage();
    else if (state.view === 'jar') renderOnThisDay();
    // The Memory Jar's card is drawn when its button is pressed.
  }

  function entriesByDay(entries) {
    const map = {};
    for (const entry of entries) {
      const key = dayKeyOfIso(entry.createdAt);
      if (!map[key]) map[key] = [];
      map[key].push(entry); // entries arrive newest first
    }
    return map;
  }

  // Shared month calendar. makeCell(dayKey, dayNumber) returns the element for that day.
  function renderCalendar(container, monthDate, makeCell) {
    container.innerHTML = '';
    WEEKDAYS.forEach((w) => container.appendChild(el('div', 'cal-head', w)));

    const year = monthDate.getFullYear();
    const month = monthDate.getMonth();
    const offset = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();

    for (let i = 0; i < offset; i++) container.appendChild(el('div', 'cal-blank'));
    for (let d = 1; d <= days; d++) {
      const key = keyOf(new Date(year, month, d));
      const cell = makeCell(key, d);
      if (key === todayKey()) cell.classList.add('today');
      container.appendChild(cell);
    }
  }

  // ---- Garden of Days
  function renderGarden() {
    const month = state.gardenMonth;
    els.gardenMonth.textContent = monthLabel(month);
    const byDay = entriesByDay(state.all);

    renderCalendar(els.gardenGrid, month, (key, d) => {
      const cell = el('button', 'cal-cell');
      cell.type = 'button';
      const dayEntries = byDay[key];
      if (dayEntries) {
        cell.classList.add('bloom');
        cell.textContent = FLOWERS[d % FLOWERS.length];
        cell.title = dayEntries[0].title;
        cell.addEventListener('click', () => openInDaybook(dayEntries[0]._id));
      } else {
        cell.classList.add('bud');
        cell.textContent = String(d);
        cell.disabled = true;
      }
      return cell;
    });

    const prefix = monthPrefix(month);
    const blooms = Object.keys(byDay).filter((k) => k.startsWith(prefix)).length;
    els.gardenNote.textContent = blooms
      ? `${blooms} ${blooms === 1 ? 'bloom' : 'blooms'} this month`
      : 'No blooms yet this month. Write an entry to plant one!';
  }

  // ---- Weather Within
  function renderWeather() {
    const month = state.weatherMonth;
    els.weatherMonth.textContent = monthLabel(month);
    const byDay = entriesByDay(state.all);
    const counts = {};

    renderCalendar(els.weatherGrid, month, (key, d) => {
      const cell = el('button', 'cal-cell weather-cell');
      cell.type = 'button';
      const dayEntries = byDay[key] || [];
      cell.appendChild(el('span', 'cal-day', String(d)));

      const withMood = dayEntries.find((e) => e.mood && MOODS[e.mood]);
      if (withMood) {
        cell.appendChild(el('span', 'cal-mood', MOODS[withMood.mood].emoji));
        cell.title = MOODS[withMood.mood].label;
        counts[withMood.mood] = (counts[withMood.mood] || 0) + 1;
      }

      if (dayEntries.length) {
        cell.addEventListener('click', () => openInDaybook(dayEntries[0]._id));
      } else {
        cell.disabled = true;
      }
      return cell;
    });

    els.weatherSummary.innerHTML = '';
    const keys = Object.keys(MOODS).filter((k) => counts[k]);
    if (!keys.length) {
      els.weatherSummary.appendChild(el('p', 'note', 'No weather picked this month yet'));
      return;
    }
    for (const k of keys) {
      els.weatherSummary.appendChild(el('span', 'mood-pill', `${MOODS[k].emoji} ${MOODS[k].label} × ${counts[k]}`));
    }
  }

  // ---- Memory Jar
  function pullMemory() {
    const today = todayKey();
    const past = state.all.filter((e) => dayKeyOfIso(e.createdAt) < today);
    els.jarCard.hidden = false;
    els.jarCard.innerHTML = '';

    if (!past.length) {
      els.jarCard.appendChild(el('p', 'note', 'Your jar is still empty. Come back after a few days of writing.'));
      return;
    }

    const memory = past[Math.floor(Math.random() * past.length)];
    const text = memory.body || '';

    const open = el('button', 'btn btn-red btn-small', 'Open this memory');
    open.type = 'button';
    open.addEventListener('click', () => openInDaybook(memory._id));

    const again = el('button', 'btn btn-lime btn-small', 'Pull another');
    again.type = 'button';
    again.addEventListener('click', pullMemory);

    els.jarCard.append(
      el('div', 'letter-kicker', `A note from ${formatDate(memory.createdAt)}`),
      el('h3', 'letter-title', memory.title),
      el('p', 'letter-snippet', text.length > 280 ? `${text.slice(0, 280)}…` : text),
      el('div', 'letter-actions'),
    );
    els.jarCard.lastChild.append(open, again);
  }

  // ---- Passport of Elsewheres
  function renderPassport() {
    const places = new Map();
    for (const entry of state.all) {
      const place = (entry.place || '').trim();
      if (!place) continue;
      if (!places.has(place)) places.set(place, []);
      places.get(place).push(entry);
    }

    els.stamps.innerHTML = '';
    if (!places.size) {
      els.stamps.appendChild(el('p', 'note', 'No stamps yet. Add a place to an entry and it will earn one.'));
      els.stampDetail.innerHTML = '';
      return;
    }

    for (const name of [...places.keys()].sort((a, b) => a.localeCompare(b))) {
      const memories = places.get(name);
      const stamp = el('button', 'stamp' + (name === state.selectedPlace ? ' selected' : ''));
      stamp.type = 'button';
      stamp.append(
        el('span', 'stamp-place', name),
        el('span', 'stamp-count', `${memories.length} ${memories.length === 1 ? 'memory' : 'memories'}`),
        el('span', 'stamp-date', formatShortDate(memories[memories.length - 1].createdAt)) // first visit
      );
      stamp.addEventListener('click', () => {
        state.selectedPlace = name;
        renderPassport();
      });
      els.stamps.appendChild(stamp);
    }

    renderStampDetail(places);
  }

  function renderStampDetail(places) {
    els.stampDetail.innerHTML = '';
    const name = state.selectedPlace;
    if (!name || !places.has(name)) return;

    els.stampDetail.appendChild(el('h3', 'detail-title', name));
    for (const entry of places.get(name)) {
      const row = el('button', 'detail-entry');
      row.type = 'button';
      const photos = entry.photoCount ? ` · 📷 ${entry.photoCount}` : '';
      row.append(el('div', 'e-title', entry.title), el('div', 'e-meta', formatDate(entry.createdAt) + photos));
      row.addEventListener('click', () => openInDaybook(entry._id));
      els.stampDetail.appendChild(row);
      if (entry.photoCount) loadThumbs(row, entry._id);
    }
  }

  // ---- Letters to Future Me
  async function loadLetters() {
    try {
      state.letters = await api('/api/letters');
      renderLetters();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  function renderLetters() {
    els.letterList.innerHTML = '';
    if (!state.letters.length) {
      els.letterList.appendChild(el('p', 'note', 'No letters yet. Write one to your future self.'));
      return;
    }

    for (const letter of state.letters) {
      const card = el('article', `letter-card ${letter.unlocked ? 'opened' : 'sealed'}`);
      const seal = el('button', `wax${letter.unlocked ? '' : ' locked'}`, letter.unlocked ? '🌸' : '🔒');
      seal.type = 'button';
      seal.title = letter.unlocked ? 'Opened' : 'Still sealed';
      seal.addEventListener('click', () => {
        if (letter.unlocked) return;
        seal.classList.remove('wiggle');
        void seal.offsetWidth; // restart the animation
        seal.classList.add('wiggle');
      });

      card.appendChild(seal);
      card.appendChild(el('div', 'letter-kicker', letter.unlocked
        ? `Written ${formatDate(letter.createdAt)} · opened`
        : `Opens on ${formatShortDate(letter.unlockOn)}`));

      if (letter.unlocked) {
        card.appendChild(el('p', 'letter-snippet letter-full', letter.body));
      } else {
        card.appendChild(el('p', 'note', 'Still sealed. Patience, little one.'));
      }
      els.letterList.appendChild(card);
    }
  }

  async function sealLetter() {
    const body = els.letterBody.value.trim();
    const unlockOn = els.letterDate.value;
    if (!body) return setStatus('Write your letter first', 'error');
    if (!unlockOn) return setStatus('Choose the day it should open', 'error');

    els.sealBtn.disabled = true;
    try {
      await api('/api/letters', { method: 'POST', body: JSON.stringify({ body, unlockOn }) });
      els.letterBody.value = '';
      els.letterDate.value = '';
      els.sealBtn.classList.add('sealing');
      setTimeout(() => els.sealBtn.classList.remove('sealing'), 900);
      setStatus('Sealed with a kiss', 'ok');
      await loadLetters();
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      els.sealBtn.disabled = false;
    }
  }

  function renderMoodChoice(event) {
    const btn = event.target.closest('.mood-chip');
    if (!btn) return;
    state.mood = state.mood === btn.dataset.mood ? '' : btn.dataset.mood; // tap again to clear
    renderMood();
    setDirty(true);
  }

  // ---------- Wiring ----------
  els.tabs.forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  // ---------- Little Rooms dropdown ----------
  function setRoomsOpen(open, returnFocus = false) {
    els.roomsMenu.hidden = !open;
    els.roomsBtn.setAttribute('aria-expanded', String(open));
    if (returnFocus) els.roomsBtn.focus();
  }

  els.roomsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = els.roomsMenu.hidden;
    setRoomsOpen(open);
    if (open) els.featureTabs[0].focus();
  });

  els.roomsBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.roomsMenu.hidden) {
      e.preventDefault();
      setRoomsOpen(false);
    }
  });

  document.addEventListener('click', (e) => {
    if (!els.roomsMenu.hidden && !els.roomsMenu.contains(e.target) && e.target !== els.roomsBtn) {
      setRoomsOpen(false);
    }
  });

  els.roomsMenu.addEventListener('keydown', (e) => {
    const items = Array.from(els.featureTabs);
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[(i + step + items.length) % items.length].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setRoomsOpen(false, true);
    } else if (e.key === 'Tab') {
      setRoomsOpen(false);
    }
  });

  document.getElementById('intentionSave').addEventListener('click', saveIntention);
  intentionInput.addEventListener('input', () => setDirty(true));

  els.featureTabs.forEach((b) => b.addEventListener('click', () => {
    setRoomsOpen(false, true);
    showFeature(b.dataset.view);
  }));
  els.sectionBtns.forEach((b) => b.addEventListener('click', () => switchView('pages', b.dataset.section)));

  let searchTimer;
  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadList, 250);
  });

  [els.title, els.body, els.thoughts, els.memories, els.place, els.pageHeading, els.pageBody].forEach((node) =>
    node.addEventListener('input', () => setDirty(true))
  );
  els.moodRow.addEventListener('click', renderMoodChoice);

  // Saved items: the favourite is written straight away and the editor's unsaved text is left alone.
  // New items: the change waits for Save, like any other edit.
  els.favBtn.addEventListener('click', async () => {
    const next = !state.favorite;
    if (!state.currentId) {
      state.favorite = next;
      renderFavorite();
      setDirty(true);
      return;
    }
    els.favBtn.disabled = true;
    try {
      await api(`${baseUrl()}/${state.currentId}/favorite`, {
        method: 'PUT',
        body: JSON.stringify({ favorite: next }),
      });
      state.favorite = next;
      renderFavorite();
      setStatus(next ? 'Added to Dearly Kept' : 'Removed from Dearly Kept', 'ok');
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      els.favBtn.disabled = false;
    }
  });

  els.stickerPick.addEventListener('click', (e) => {
    const btn = e.target.closest('.sticker-btn');
    if (!btn) return;
    if (state.stickers.length >= 30) return setStatus('That page is full of stickers already', 'error');
    state.stickers.push(btn.dataset.sticker);
    setDirty(true);
    renderStickers();
  });

  els.promptBtn.addEventListener('click', nextPrompt);
  els.promptText.addEventListener('click', () => {
    if (!state.prompt) return;
    const sep = els.thoughts.value && !els.thoughts.value.endsWith('\n') ? '\n\n' : '';
    els.thoughts.value += `${sep}${state.prompt}\n`;
    setDirty(true);
    els.thoughts.focus();
  });

  els.newBtn.addEventListener('click', newItem);
  els.saveBtn.addEventListener('click', saveItem);
  els.deleteBtn.addEventListener('click', deleteItem);
  els.noteBtn.addEventListener('click', openMarginalia);
  els.noteBack.addEventListener('click', closeMarginalia);
  els.noteAdd.addEventListener('click', addNote);
  els.photoInput.addEventListener('change', async (e) => {
    await handlePhotoFiles(e.target.files);
    e.target.value = ''; // allow choosing the same file again
  });

  els.gardenPrev.addEventListener('click', () => { state.gardenMonth = shiftMonth(state.gardenMonth, -1); renderGarden(); });
  els.gardenNext.addEventListener('click', () => { state.gardenMonth = shiftMonth(state.gardenMonth, 1); renderGarden(); });
  els.weatherPrev.addEventListener('click', () => { state.weatherMonth = shiftMonth(state.weatherMonth, -1); renderWeather(); });
  els.weatherNext.addEventListener('click', () => { state.weatherMonth = shiftMonth(state.weatherMonth, 1); renderWeather(); });
  els.jarBtn.addEventListener('click', pullMemory);
  els.sealBtn.addEventListener('click', sealLetter);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      // Save whichever page is open; the feature pages have their own save.
      if (state.view === 'sankalpa') saveIntention();
      else if (!FEATURE_VIEWS.includes(state.view)) saveItem();
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (state.dirty || hasUnfinishedNotes() || recipeEditorDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Boot
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  els.letterDate.min = keyOf(tomorrow);
  fillEditor(null);
  loadList();
  loadAll();
  loadNudges(); // overdue nudges appear straight away when the diary is reopened
  initRecipes();
  // Due nudges are checked while the app is open, and refreshed when it comes back into view.
  window.setInterval(checkDueNudges, 30 * 1000);
  window.setInterval(loadNudges, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadNudges(); });

  // ---------- Butterfly visitor ----------
  // Settles in after a while of writing, rests, then flies off.
  const butterfly = document.getElementById('butterflyVisitor');
  const butterflyMessage = document.getElementById('butterflyMessage');
  const ARRIVE_AFTER_MS = 25000;
  const STAY_MS = 30000;
  const MESSAGE_MS = 7000;

  const littleWhispers = [
    'faith and patience.',
    'bloom at your own pace.',
    'Somewhere, a beautiful memory is waiting to be made.',
    'Even ordinary days deserve to be remembered.',
    'How lovely it is to have a life worth documenting.',
    'A little reminder: you have grown so much.',
    'god loves you',
  ];

  let butterflyTimer;

  function butterflyLeave() {
    clearTimeout(butterflyTimer);
    butterflyMessage.hidden = true;
    butterfly.classList.remove('is-present');
    butterfly.classList.add('is-leaving');
  }

  butterflyTimer = setTimeout(() => {
    butterfly.classList.add('is-present');
    butterflyTimer = setTimeout(butterflyLeave, STAY_MS);
  }, ARRIVE_AFTER_MS);

  butterfly.addEventListener('click', () => {
    const pastEntries = state.all.filter((entry) => {
      return (
        entry.createdAt &&
        dayKeyOfIso(entry.createdAt) < todayKey() &&
        (entry.memories || entry.body)
      );
    });

    let message;

    if (pastEntries.length && Math.random() < 0.5) {
      const entry = pastEntries[Math.floor(Math.random() * pastEntries.length)];
      const memory = (entry.memories || entry.body || '').trim();
      const excerpt = memory.length > 150 ? memory.slice(0, 150) + '…' : memory;

      message =
        `A little memory from ${formatShortDate(entry.createdAt)}:\n\n` + excerpt;
    } else {
      message = littleWhispers[Math.floor(Math.random() * littleWhispers.length)];
    }

    butterflyMessage.textContent = message;
    butterflyMessage.hidden = false;

    clearTimeout(butterflyTimer);
    butterflyTimer = setTimeout(butterflyLeave, MESSAGE_MS);
  });
})();
