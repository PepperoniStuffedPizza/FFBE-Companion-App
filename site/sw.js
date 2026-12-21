// sw.js: lets the companion install as an app (Android, desktop) and open without a connection.
// Code, pages and data: network first, so an update shows on the next load; the last copy is used offline.
// Art and fonts: cache first (their file names change when the picture does). Nothing is precached beyond
// the engine, so the cache holds only what this device has opened.
const VERSION = 'b56';
const CODE = `companion-code-${VERSION}`, ART = `companion-art-${VERSION}`;
const ENGINE = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'app/app.css', 'app/box.js', 'app/boxunit.js', 'app/core.js', 'app/espers.js', 'app/events.js', 'app/expeditions.js', 'app/fx.js', 'app/i18n.js', 'app/itemfx.js', 'app/items.js', 'app/main.js', 'app/offline.js', 'app/partyrules.js', 'app/save.js', 'app/search-index.js', 'app/skillkey.js', 'app/skills.js', 'app/team.js', 'app/teamgear.js', 'app/teamsave.js', 'app/tiers.js', 'app/units.js', 'app/views.js', 'app/visioncards.js',
  'games/index.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CODE).then(c => c.addAll(ENGINE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('companion-') && k !== CODE && k !== ART).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const ART_RE = /\.(webp|png|jpe?g|gif|svg|woff2?)$/i;
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (ART_RE.test(url.pathname)) {
    e.respondWith(caches.open(ART).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(CODE);
    try {
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') { const shell = await c.match('index.html'); if (shell) return shell; }
      throw err;
    }
  })());
});
