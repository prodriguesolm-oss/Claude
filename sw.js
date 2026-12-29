// Service worker: deixa o app funcionando offline e abrindo instantaneamente.
// Estratégia: os arquivos do app vêm sempre do cache da versão instalada; versão nova = VERSION nova (instala tudo de uma vez).
const VERSION = 'agentonator-v26.1';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'css/layout2.css',
  'css/layout3.css',
  'css/layout3-today.css',
  'css/layout3-search.css',
  'css/layout3-gallery.css',
  'js/app.js',
  'js/conflicts.js',
  'js/db.js',
  'js/forms.js',
  'js/icons.js',
  'js/photo.js',
  'js/push.js',
  'js/reorg.js',
  'js/facets.js',
  'js/views/explore.js',
  'js/views/todos.js',
  'js/views/summary.js',
  'js/summary.js',
  'js/rows.js',
  'js/schedule.js',
  'js/sheets.js',
  'js/store.js',
  'js/time.js',
  'js/ui.js',
  'js/util.js',
  'js/version.js',
  'js/widgets.js',
  'js/views/agenda.js',
  'js/views/lists.js',
  'js/views/listview.js',
  'js/views/tasks.js',
  'js/views/notes.js',
  'js/places.js',
  'js/placeview.js',
  'js/regions.js',
  'js/tasks.js',
  'js/cats.js',
  'js/audio.js',
  'js/layout.js',
  'js/layout2.js',
  'js/layout3.js',
  'js/l3-gallery.js',
  'js/capture.js',
  'js/search.js',
  'js/views/today.js',
  'js/views/you.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' ignora o cache HTTP do navegador -> a nova versão é baixada inteira e consistente
  event.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Arquivos do app (ASSETS): sempre os da versão instalada (do cache desta VERSION), sem revalidar em segundo
// plano. Assim nunca se misturam arquivos de versões diferentes (um app.js novo com um módulo velho, ou um módulo
// novo que ainda não foi baixado). Uma versão nova chega inteira: o 'install' do service worker novo baixa tudo
// (cache: 'reload'), só então assume, e o app recarrega sozinho (app.js → setupUpdates).
const SCOPE = new URL('./', self.location).href;
const PRECACHE = new Set(ASSETS.map((u) => new URL(u, SCOPE).href));
const MATCH = { ignoreVary: true };
const offline = () => new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const key = url.origin + url.pathname; // sem ?parâmetros (ex.: ?layout=1)
  const nav = req.mode === 'navigate';

  if (nav || PRECACHE.has(key)) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = (await cache.match(key, MATCH)) || (nav ? (await cache.match(SCOPE, MATCH)) || (await cache.match(`${SCOPE}index.html`, MATCH)) : null);
      if (hit) return hit;
      // ainda não está no cache (1ª visita, antes de o install terminar): da rede
      try {
        const res = await fetch(nav ? new Request(req.url, { credentials: 'same-origin' }) : req);
        if (res && res.ok && PRECACHE.has(key)) await cache.put(key, res.clone());
        return res;
      } catch { return offline(); }
    })());
    return;
  }

  // qualquer outro arquivo do site (o app não usa outros hoje): rede primeiro, com cópia no cache para o offline
  event.respondWith((async () => {
    try {
      const res = await fetch(new Request(req, { cache: 'no-cache' }));
      if (res && res.ok) { const cache = await caches.open(VERSION); await cache.put(key, res.clone()); }
      return res;
    } catch {
      return (await caches.match(key, MATCH)) || offline();
    }
  })());
});

// ---------- notificações ----------
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Agentonator', {
    body: data.body || '',
    tag: data.tag || undefined,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: data.url || './' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if ('focus' in c) return c.focus();
    return self.clients.openWindow(event.notification.data?.url || './');
  })());
});
