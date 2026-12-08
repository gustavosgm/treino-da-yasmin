// Service worker: deixa o app abrir mesmo sem internet.
// Arquivos do app: rede primeiro, cache quando estiver sem internet.
// Nuvem (Firestore) e YouTube: sempre direto na rede.
// Ao mudar arquivos do app, suba a versão do CACHE.

const CACHE = 'meu-treino-v5';
const SHELL = [
  './',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'js/ui.js',
  'js/icons.js',
  'js/timer.js',
  'js/editor.js',
  'js/plan.js',
  'js/store.js',
  'js/crypto.js',
  'js/config.js',
  'data/plan.enc',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
  'fonts/fredoka.woff2',
  'fonts/nunito.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isFont = url.pathname.endsWith('.woff2');

  // Arquivos do app: rede primeiro (atualização chega na hora), cache se estiver offline.
  // Fontes: cache primeiro (não mudam).
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (isFont) {
        const hit = await cache.match(e.request, { ignoreVary: true });
        if (hit) return hit;
      }
      try {
        const res = await fetch(e.request, { cache: 'no-cache' });
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(e.request, { ignoreSearch: true, ignoreVary: true });
        if (hit) return hit;
        throw err;
      }
    })
  );
});
