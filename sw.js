// Offline support. Online: always fetch the newest version and remember it.
// Offline (or a slow network): serve what was remembered.
const CACHE = 'story-reader-v2';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/i18n.js', 'js/store.js', 'js/import.js', 'js/epub.js', 'js/dom2blocks.js',
  'js/text2blocks.js', 'js/profile.js', 'js/marks.js', 'js/reader.js', 'js/sample.js', 'js/toc.js',
  'vendor/fflate/fflate.js',
  'fonts/atkinson-hyperlegible-latin-400-normal.woff2', 'fonts/atkinson-hyperlegible-latin-400-italic.woff2',
  'fonts/atkinson-hyperlegible-latin-700-normal.woff2', 'fonts/atkinson-hyperlegible-latin-700-italic.woff2',
  'fonts/atkinson-hyperlegible-latin-ext-400-normal.woff2', 'fonts/atkinson-hyperlegible-latin-ext-400-italic.woff2',
  'fonts/atkinson-hyperlegible-latin-ext-700-normal.woff2', 'fonts/atkinson-hyperlegible-latin-ext-700-italic.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    });
    if (!cached) return network;
    // fonts and icons never change: answer from the cache at once
    if (/\.(woff2|png)$/.test(new URL(req.url).pathname)) { network.catch(() => {}); return cached; }
    try {
      return await Promise.race([network, timeout(2500)]);
    } catch (e) {
      network.catch(() => {});
      return cached;
    }
  })());
});
