import { t, uiLang } from './i18n.js';
import { listBooks, getBook, putBook, deleteBook, loadSettings, saveSettings } from './store.js';
import { importFile } from './import.js';
import { sampleBooks } from './sample.js';
import { pickSamples } from './profile.js';
import { buildContext, unitsForBlock } from './marks.js';
import { Reader, renderUnit } from './reader.js';
import { tocFor, chapterAt } from './toc.js';

const $ = (sel) => document.querySelector(sel);

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

const DEFAULTS = {
  size: 44,
  spacing: 1.25,
  theme: 'dark',
  font: 'legible',
  backSide: 'left',
  marks: { speech: true, cue: true, term: true, em: true, next: true },
};

const settings = loadSettings(DEFAULTS);
settings.marks = { ...DEFAULTS.marks, ...(settings.marks || {}) };

function applySettings() {
  const root = document.documentElement;
  root.style.setProperty('--size', settings.size + 'px');
  root.style.setProperty('--lh', String(settings.spacing));
  root.dataset.theme = settings.theme;
  root.dataset.font = settings.font;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#000000';
}

// ---------------------------------------------------------------- positions

function loadPos(id) {
  try { return JSON.parse(localStorage.getItem('sr-pos-' + id) || 'null'); } catch (e) { return null; }
}
function savePos(id, pos, fraction) {
  try { localStorage.setItem('sr-pos-' + id, JSON.stringify({ b: pos.b, o: pos.o, f: fraction, t: Date.now() })); } catch (e) { /* ignore */ }
}
// The book that was open last, so the app can return to it on the next start.
function lastBook() {
  try { return localStorage.getItem('sr-last') || ''; } catch (e) { return ''; }
}
function setLastBook(id) {
  try { if (id) localStorage.setItem('sr-last', id); else localStorage.removeItem('sr-last'); } catch (e) { /* ignore */ }
}

// Example books: real, freely available EPUB files that ship with the app.
const EXAMPLES = [
  { id: 'wind-in-the-willows', file: 'examples/the-wind-in-the-willows.epub', title: 'The Wind in the Willows', author: 'Kenneth Grahame' },
];

// ---------------------------------------------------------------- screens

const libraryEl = $('#library');
const readerEl = $('#reader');
const sheetEl = $('#sheet');
const busyEl = $('#busy');
const msgEl = $('#msg');
let current = null;
let wakeLock = null;

const reader = new Reader(readerEl, {
  onPosition: (pos, fraction) => { if (current) savePos(current.id, pos, fraction); },
  onEnd: () => showLibrary(true),
});

async function keepAwake(on) {
  try {
    if (on && navigator.wakeLock && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && current && !readerEl.hidden) keepAwake(true);
});

function say(text) {
  msgEl.textContent = text || '';
  msgEl.hidden = !text;
}

async function showLibrary(leaving) {
  if (current) reader.close();
  current = null;
  // leaving a book on purpose: the next start shows the books, not that book
  if (leaving) setLastBook('');
  keepAwake(false);
  readerEl.hidden = true;
  closeSheet();
  libraryEl.hidden = false;
  let books = await listBooks();
  const missing = sampleBooks(uiLang).filter((s) => !books.some((b) => b.id === s.id));
  if (missing.length) {
    for (const s of missing) await putBook(s);
    books = await listBooks();
  }
  // most recently read first
  const posOf = {};
  for (const b of books) posOf[b.id] = loadPos(b.id);
  const when = (b) => (posOf[b.id] && posOf[b.id].t) || 0;
  books.sort((x, y) => when(y) - when(x) || (y.added || 0) - (x.added || 0));
  const resume = $('#resume');
  const recent = books.find((b) => when(b) > 0 && posOf[b.id].f < 0.995);
  resume.hidden = !recent;
  if (recent) {
    resume.replaceChildren(
      el('span', 'book-title', '▶ ' + t('resume')),
      el('span', 'book-meta', recent.title + ' · ' + Math.round(posOf[recent.id].f * 100) + ' %'));
    resume.onclick = () => openBook(recent.id);
  }
  const list = $('#books');
  list.replaceChildren();
  for (const b of books) {
    const row = el('div', 'book-row');
    const pos = posOf[b.id];
    const open = button('book', null, () => openBook(b.id));
    open.append(el('span', 'book-title', b.title));
    const meta = [];
    if (b.sample) meta.push(t('sample'));
    else if (b.author) meta.push(b.author);
    if (pos && pos.f > 0.005) meta.push(Math.round(pos.f * 100) + ' % ' + t('progress'));
    if (meta.length) open.append(el('span', 'book-meta', meta.join(' · ')));
    row.append(open);
    if (!b.sample) {
      const rm = button('book-remove', '✕', () => {
        const ask = el('div', 'confirm');
        ask.append(el('span', 'confirm-q', t('removeAsk')),
          button('big danger', t('yes'), async () => { await deleteBook(b.id); try { localStorage.removeItem('sr-pos-' + b.id); } catch (e) { /* ignore */ } if (lastBook() === b.id) setLastBook(''); showLibrary(); }),
          button('big', t('no'), () => showLibrary()));
        row.replaceChildren(ask);
      });
      rm.setAttribute('aria-label', t('remove') + ': ' + b.title);
      row.append(rm);
    }
    list.append(row);
  }
  // example books that are not on this device yet
  const exList = $('#examples');
  exList.replaceChildren();
  const open = EXAMPLES.filter((x) => !books.some((b) => b.example === x.id));
  $('#examplesTitle').hidden = !open.length;
  for (const x of open) {
    const b = button('book', null, () => loadExample(x));
    b.append(el('span', 'book-title', x.title), el('span', 'book-meta', x.author + ' · ' + t('exampleHint')));
    const row = el('div', 'book-row');
    row.append(b);
    exList.append(row);
  }
}

async function openBook(id, skipCheck) {
  const book = await getBook(id);
  if (!book) { showLibrary(); return; }
  current = book;
  say('');
  if (!book.profile.checked && !skipCheck) { runCheck(book, () => openBook(id, true)); return; }
  libraryEl.hidden = true;
  readerEl.hidden = false;
  reader.open(book, settings, loadPos(id) || book.pos);
  setLastBook(id);
  $('#openChapters').hidden = tocFor(book, t('part')).length < 2;
  keepAwake(true);
}

// ---------------------------------------------------------------- import

const fileInput = $('#file');
$('#add').addEventListener('click', () => { say(''); fileInput.click(); });
fileInput.addEventListener('change', () => {
  const file = fileInput.files && fileInput.files[0];
  fileInput.value = '';
  if (file) addBook(file);
});

async function loadExample(x) {
  say('');
  busyEl.hidden = false;
  let file;
  try {
    const res = await fetch(x.file);
    if (!res.ok) throw new Error('http ' + res.status);
    file = new File([await res.arrayBuffer()], x.file.split('/').pop());
  } catch (e) {
    busyEl.hidden = true;
    say(t('errNet'));
    return;
  }
  addBook(file, x.id);
}

async function addBook(file, exampleId) {
  busyEl.hidden = false;
  try {
    // let the "opening" message paint before the heavy work starts
    await new Promise((r) => setTimeout(r, 30));
    const book = await importFile(file);
    if (exampleId) book.example = exampleId;
    await putBook(book);
    busyEl.hidden = true;
    if (book.fixedLayout) say(t('fixedLayout'));
    await openBook(book.id);
  } catch (e) {
    busyEl.hidden = true;
    const map = { drm: 'errDrm', pdf: 'errPdf', kindle: 'errKindle', later: 'errLater', pictures: 'errPictures', empty: 'errEmpty', badfile: 'errBad' };
    say(t(map[e && e.code] || 'errBad'));
    if (!(e && e.code)) console.error(e);
  }
}

// ---------------------------------------------------------------- sheets

function openSheet(title, build) {
  sheetEl.replaceChildren();
  const head = el('header', 'sheet-head');
  head.append(el('h2', '', title));
  const body = el('div', 'sheet-body');
  sheetEl.append(head, body);
  build(body, head);
  sheetEl.hidden = false;
  sheetEl.scrollTop = 0;
}
function closeSheet() {
  sheetEl.hidden = true;
  sheetEl.replaceChildren();
}

function sampleUnits(book, profile, b) {
  const ctx = buildContext(book, profile);
  return unitsForBlock(book, { ...profile, marks: {} }, ctx, b, 44);
}

function sampleBox(book, profile, b) {
  const box = el('div', 'sample');
  box.lang = profile.lang || '';
  for (const u of sampleUnits(book, profile, b)) box.append(renderUnit(u, { para: false }));
  return box;
}

// One-time check after import: up to three taps, with real samples from the book.
function runCheck(book, done) {
  const profile = book.profile;
  const steps = [];
  let candidate = 0;
  const finish = async () => {
    profile.checked = true;
    await putBook(book);
    closeSheet();
    done();
  };
  const nextStep = () => { const s = steps.shift(); if (s) s(); else finish(); };

  const speechStep = () => {
    const samples = pickSamples(book, profile);
    if (profile.quote === 'none' || samples.speech < 0) { nextStep(); return; }
    openSheet(t('checkTitle'), (body) => {
      body.append(el('p', 'q', t('checkSpeech')), sampleBox(book, profile, samples.speech));
      const row = el('div', 'choices');
      row.append(
        button('big primary', t('yes'), nextStep),
        button('big', t('no'), () => {
          candidate++;
          const list = profile.candidates || [];
          profile.quote = candidate < list.length ? list[candidate] : 'none';
          speechStep();
        }));
      body.append(row, button('big quiet', t('skip'), finish));
    });
  };
  const italicStep = () => {
    const samples = pickSamples(book, profile);
    if (samples.italic < 0) { nextStep(); return; }
    openSheet(t('checkTitle'), (body) => {
      body.append(el('p', 'q', t('checkItalic')), sampleBox(book, { ...profile, italic: 'plain' }, samples.italic));
      const row = el('div', 'choices col');
      for (const [mode, label] of [['verse', 'italicVerse'], ['thought', 'italicThought'], ['plain', 'italicPlain']]) {
        row.append(button('big', t(label), () => { profile.italic = mode; nextStep(); }));
      }
      body.append(row);
    });
  };
  const verseStep = () => {
    const samples = pickSamples(book, profile);
    if (samples.verse < 0) { nextStep(); return; }
    openSheet(t('checkTitle'), (body) => {
      body.append(el('p', 'q', t('checkVerse')), sampleBox(book, { ...profile, verse: true }, samples.verse));
      const row = el('div', 'choices');
      row.append(
        button('big primary', t('yes'), () => { profile.verse = true; nextStep(); }),
        button('big', t('no'), () => { profile.verse = false; nextStep(); }));
      body.append(row);
    });
  };
  steps.push(speechStep, italicStep, verseStep);
  nextStep();
}

function legend() {
  const box = el('div', 'legend');
  const rows = [
    [{ kind: 'speech', voice: 0, text: '„…“' }, 'legendSpeechA'],
    [{ kind: 'speech', voice: 1, text: '„…“' }, 'legendSpeechB'],
    [{ kind: 'speech', voice: 0, text: '„…“', cue: uiLang === 'de' ? 'brummte der Bär' : 'growled the bear' }, 'legendCue'],
    [{ kind: 'narr', text: '…', term: '?' }, 'legendTerm'],
    [{ kind: 'verse', text: '…' }, 'legendVerse'],
    [{ kind: 'narr', text: '…', thought: true }, 'legendThought'],
    [{ kind: 'narr', text: '…', first: true }, 'legendPara'],
  ];
  for (const [unit, label] of rows) {
    const row = el('div', 'legend-row');
    const demo = el('div', 'legend-demo');
    demo.append(renderUnit(unit));
    row.append(demo, el('div', 'legend-label', t(label)));
    box.append(row);
  }
  return box;
}

function openSettings() {
  openSheet(t('settings'), (body, head) => {
    head.append(button('big primary', t('done'), closeSheet));
    const change = () => { applySettings(); saveSettings(settings); reader.refresh(); };

    // text size
    const size = el('section', 'set');
    size.append(el('h3', '', t('size')));
    const sizeRow = el('div', 'stepper');
    const value = el('output', 'stepper-value', String(settings.size));
    const step = (d) => () => {
      settings.size = Math.max(18, Math.min(160, settings.size + d));
      value.textContent = String(settings.size);
      preview.style.fontSize = settings.size + 'px';
      change();
    };
    const minus = button('big step', '−', step(-4));
    minus.setAttribute('aria-label', t('smaller'));
    const plus = button('big step', '+', step(4));
    plus.setAttribute('aria-label', t('larger'));
    sizeRow.append(minus, value, plus);
    const preview = el('div', 'size-preview', 'Aa Bb');
    preview.style.fontSize = settings.size + 'px';
    size.append(sizeRow, preview);

    const choice = (title, key, options) => {
      const sec = el('section', 'set');
      sec.append(el('h3', '', title));
      const row = el('div', 'choices col');
      for (const [val, label] of options) {
        const b = button('big option', label, () => {
          settings[key] = val;
          for (const x of row.children) x.setAttribute('aria-pressed', 'false');
          b.setAttribute('aria-pressed', 'true');
          change();
        });
        b.setAttribute('aria-pressed', String(settings[key] === val));
        row.append(b);
      }
      sec.append(row);
      return sec;
    };

    const toggles = el('section', 'set');
    toggles.append(el('h3', '', t('marks')));
    for (const [key, label] of [['speech', 'markSpeech'], ['cue', 'markCue'], ['term', 'markTerm'], ['em', 'markEm'], ['next', 'markNext']]) {
      const b = button('big option toggle', t(label), () => {
        settings.marks[key] = !settings.marks[key];
        b.setAttribute('aria-pressed', String(settings.marks[key]));
        change();
      });
      b.setAttribute('aria-pressed', String(settings.marks[key]));
      toggles.append(b);
    }

    body.append(
      size,
      choice(t('theme'), 'theme', [['dark', t('themeDark')], ['light', t('themeLight')], ['yellow', t('themeYellow')], ['cream', t('themeCream')]]),
      choice(t('spacing'), 'spacing', [[1.1, '1.1'], [1.25, '1.25'], [1.45, '1.45'], [1.7, '1.7']]),
      choice(t('font'), 'font', [['legible', t('fontLegible')], ['system', t('fontSystem')]]),
      toggles,
      choice(t('backSide'), 'backSide', [['left', t('left')], ['right', t('right')]]));

    if (current) {
      const book = current;
      if (!book.sample) {
        body.append(button('big', t('recheck'), () => {
          book.profile.checked = false;
          runCheck(book, () => { reader.refresh(); });
        }));
      }
    }
    const leg = el('section', 'set');
    leg.append(el('h3', '', t('legend')), legend());
    body.append(leg, button('big primary', t('done'), closeSheet));
  });
}

// Chapters: previous / next and the full list, with the current one marked.
function openChapters() {
  const book = current;
  if (!book) return;
  const toc = tocFor(book, t('part'));
  const at = chapterAt(toc, reader.pos.b);
  const go = (i) => () => { closeSheet(); reader.goTo({ b: toc[i].b, o: 0 }); };
  openSheet(t('chapters'), (body, head) => {
    head.append(button('big primary', t('done'), closeSheet));
    const row = el('div', 'choices');
    // "previous" first returns to the start of this chapter when you are inside it
    const inside = at >= 0 && (reader.pos.b > toc[at].b || reader.pos.o > 0);
    const prevTarget = inside ? at : at - 1;
    const prev = button('big', '‹ ' + t('prevChapter'), go(Math.max(0, prevTarget)));
    const next = button('big', t('nextChapter') + ' ›', go(Math.min(toc.length - 1, at + 1)));
    prev.disabled = prevTarget < 0;
    next.disabled = at >= toc.length - 1;
    row.append(prev, next);
    body.append(row);
    let marked = null;
    toc.forEach((entry, i) => {
      const b = button('big option left', entry.title, go(i));
      if (i === at) { b.setAttribute('aria-current', 'true'); marked = b; }
      body.append(b);
    });
    if (marked) setTimeout(() => marked.scrollIntoView({ block: 'center' }), 0);
  });
}

// ---------------------------------------------------------------- start

$('#toLibrary').addEventListener('click', () => showLibrary(true));
$('#openChapters').addEventListener('click', openChapters);
$('#openChapters').setAttribute('aria-label', t('chapters'));
$('#examplesTitle').textContent = t('examples');
$('#openSettings').addEventListener('click', openSettings);
$('#libSettings').addEventListener('click', openSettings);
$('#toLibrary').setAttribute('aria-label', t('library'));
$('#openSettings').setAttribute('aria-label', t('settings'));
$('#libSettings').setAttribute('aria-label', t('settings'));
$('#add').textContent = '+ ' + t('addBook');
$('#libTitle').textContent = t('appName');
$('#busyText').textContent = t('importing');
$('#foot').textContent = t('privacy');
document.documentElement.lang = uiLang;

applySettings();

// Start where the reader left off: straight back into the last book.
(async () => {
  const last = lastBook();
  const book = last && await getBook(last);
  if (book && book.profile.checked) openBook(last);
  else showLibrary();
})();

// Ask the browser not to clear books and settings when space runs low.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
