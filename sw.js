const version = "2f8fc31ae854525a";
const files = ["assets/index-FIFV5Spu.css","assets/index.source-DvEI_vSn.js","assets/inter-latin-wght-normal-Dx4kXJAl.woff2","assets/jetbrains-mono-latin-wght-normal-B9CIFXIH.woff2","index.html","pwa/icon-192.png","pwa/icon-512.png","pwa/manifest.webmanifest","soundfonts/demo-lite/manifest.json","soundfonts/gen-ambient/manifest.json","soundfonts/gen-bass-guitar/manifest.json","soundfonts/gen-drums-fx/manifest.json","soundfonts/gen-experimental/manifest.json","soundfonts/gen-keys/manifest.json","soundfonts/gen-orchestral/manifest.json","soundfonts/gen-pluck-bell/manifest.json","soundfonts/gen-sequence/manifest.json"];
const scope = new URL(self.registration.scope);
const cachePrefix = `vector-synth:${scope.pathname}:`;
const cacheName = cachePrefix + version;
const entryUrl = new URL('index.html', scope).href;
const sourceUrl = new URL('index.source.html', scope).href;
const precache = new Set(files.map((file) => new URL(file, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName)
    .then((cache) => cache.addAll([...precache]))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  url.search = '';
  const resource = url.href;

  if (request.mode === 'navigate' && [scope.href, entryUrl, sourceUrl].includes(resource)) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(entryUrl)) ?? Response.error();
    }));
  } else if (precache.has(resource)) {
    event.respondWith(caches.open(cacheName)
      .then((cache) => cache.match(resource))
      .then((response) => response ?? fetch(request)));
  }
});
