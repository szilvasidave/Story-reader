// Books live in IndexedDB on the device. Nothing is uploaded anywhere.

const DB = 'story-reader';
const STORE = 'books';
let dbPromise = null;
const memory = new Map(); // fallback when IndexedDB is unavailable (private mode)

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
  return dbPromise;
}

function tx(mode, fn) {
  return open().then((db) => {
    if (!db) return fn(null);
    return new Promise((resolve) => {
      let result;
      try {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        if (req) req.onsuccess = () => { result = req.result; };
        t.oncomplete = () => resolve(result);
        t.onerror = () => resolve(undefined);
        t.onabort = () => resolve(undefined);
      } catch (e) {
        resolve(undefined);
      }
    });
  });
}

export async function listBooks() {
  const all = await tx('readonly', (s) => (s ? s.getAll() : null));
  const books = all || [...memory.values()];
  return books
    .map((b) => ({ id: b.id, title: b.title, author: b.author, added: b.added, sample: !!b.sample, example: b.example || '', pos: b.pos, total: b.blocks.length }))
    .sort((a, b) => (b.added || 0) - (a.added || 0));
}

export async function getBook(id) {
  const book = await tx('readonly', (s) => (s ? s.get(id) : null));
  return book || memory.get(id) || null;
}

export async function putBook(book) {
  memory.set(book.id, book);
  await tx('readwrite', (s) => (s ? s.put(book) : null));
}

export async function deleteBook(id) {
  memory.delete(id);
  await tx('readwrite', (s) => (s ? s.delete(id) : null));
}

const KEY = 'story-reader-settings';

export function loadSettings(defaults) {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch (e) {
    return { ...defaults };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch (e) { /* private mode: settings last for this visit only */ }
}
