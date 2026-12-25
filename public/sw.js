/* Network first, cached copy when offline, so Practice mode keeps working.
   Browsers only run this on https or localhost. */
const CACHE = '16patti-v1';
const FILES = ['./', 'index.html', 'css/style.css', 'css/animations.css', 'css/responsive.css',
  'js/game.js', 'js/bot.js', 'js/audio.js', 'js/multiplayer.js', 'js/app.js',
  'assets/logo/logo.svg', 'assets/cards/back.svg', 'assets/cards/spades.svg', 'assets/cards/hearts.svg',
  'assets/cards/clubs.svg', 'assets/cards/diamonds.svg',
  ...Array.from({ length: 8 }, (_, i) => `assets/avatars/avatar-${i}.svg`)];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || e.request.url.includes('/socket.io/')) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
