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
  const FEATURE_VIEWS = ['garden', 'jar', 'weather', 'passport', 'letters', 'sankalpa', 'polaroids', 'dearly'];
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
    state.marginaliaOpen = false;
    state.noteSource = null;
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
    if (state.dirty && !confirm('You have unsaved changes. Leave without saving?')) return;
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
    if (state.dirty && !confirm('You have unsaved changes. Leave without saving?')) return;
    state.view = view;
    state.section = section;
    els.search.value = '';
    fillEditor(null);
    await loadList();
  }

  // Opens one of the feature pages in the full-width panel.
  async function showFeature(view) {
    if (view === state.view) return;
    if (state.dirty && !confirm('You have unsaved changes. Leave without saving?')) return;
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
    renderMarginaliaPage(saved);
    applyView();
    els.noteBtn.setAttribute('aria-expanded', 'true');
    noteMessage('');
    await loadNotes();
    els.noteInput.focus();
  }

  function closeMarginalia() {
    if (!state.marginaliaOpen) return;
    state.marginaliaOpen = false;
    state.noteSource = null;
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
    box.value = note.text;
    box.maxLength = 5000;
    const bar = el('div', 'note-form-actions');
    const saveBtn = el('button', 'btn btn-small btn-red', 'Save');
    const cancelBtn = el('button', 'btn btn-small btn-ghost', 'Cancel');
    saveBtn.type = 'button';
    cancelBtn.type = 'button';
    bar.append(saveBtn, cancelBtn);
    textEl.replaceWith(box);
    actions.replaceWith(bar);
    box.focus();

    cancelBtn.addEventListener('click', () => loadNotes());
    saveBtn.addEventListener('click', async () => {
      const text = box.value.trim();
      if (!text) {
        noteMessage('Write something in your note first, or cancel', 'error');
        return;
      }
      saveBtn.disabled = true;
      try {
        await api(`/api/annotations/${note.id}`, { method: 'PUT', body: JSON.stringify({ text }) });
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
      const li = el('li', 'kept-item');
      const card = el('button', 'kept-card');
      card.type = 'button';
      card.append(
        el('span', 'kept-kind', KEPT_KIND[item.type] || item.type),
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
    if (state.dirty && !confirm('You have unsaved changes. Leave without saving?')) return;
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
      return;
    }
    for (const row of rows) {
      const isToday = row.day === today;
      const item = el('li', isToday ? 'intention-item is-today' : 'intention-item');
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

  els.favBtn.addEventListener('click', () => {
    state.favorite = !state.favorite;
    renderFavorite();
    setDirty(true);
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
    if (state.dirty) {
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
