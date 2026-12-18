const CACHE_NAME = 'phostrack-v3';
const ASSETS = ['/', '/index.html', '/icon.svg', '/manifest.json', '/fonts/DejaVuSans.ttf'];

function entryAssets(html) {
  const paths = new Set();
  for (const [tag, name] of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const attributes = Object.fromEntries(Array.from(
      tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      ([, key, doubleQuoted, singleQuoted]) => [key.toLowerCase(), doubleQuoted ?? singleQuoted]
    ));
    const path = name.toLowerCase() === 'script'
      ? attributes.src
      : /^(stylesheet|modulepreload)$/i.test(attributes.rel) ? attributes.href : undefined;
    if (!path) continue;
    const url = new URL(path, self.location.origin + '/index.html');
    if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) paths.add(url.href);
  }
  return [...paths];
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS);
    const index = await cache.match('/index.html');
    const assets = entryAssets(await index.text());
    if (assets.length) await cache.addAll(assets);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('phostrack-') && key !== CACHE_NAME).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request);
    } catch (error) {
      try {
        const cache = await caches.open(CACHE_NAME);
        // Public build assets are identical across Origin headers. Module/style
        // requests add Origin, unlike precache requests, and hosts can send Vary: Origin.
        const path = new URL(request.url).pathname;
        const publicAsset = path.startsWith('/assets/') || path.startsWith('/fonts/');
        const cached = await cache.match(request, { ignoreVary: publicAsset });
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallback = await cache.match('/index.html');
          if (fallback) return fallback;
        }
      } catch {
        // Preserve the original network failure if cache storage is unavailable.
      }
      throw error;
    }
    if (response.ok) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      } catch {
        // Cache storage failure must not prevent delivery of the network response.
      }
    }
    return response;
  })());
});
