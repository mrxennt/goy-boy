/* GOY BOY offline shell. The app is static and published under a sub-path
   (GitHub Pages), so every URL is derived from the registration scope instead
   of a hardcoded "/". The cache name carries the build id from the script URL
   (`sw.js?v=<build>`), so a deploy installs a new worker with an empty cache
   and the previous shell, with its old asset names, is deleted on activate. */
const BUILD = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `goyboy-shell-${BUILD}`;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

const SCOPE = self.registration.scope;
const SHELL_URLS = SHELL.map((path) => new URL(path, SCOPE).toString());
const ROOT_URL = new URL('./', SCOPE).toString();
const ASSETS_PATH = new URL('assets/', SCOPE).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      /* One missing file must not abort the whole install. */
      await Promise.all(
        SHELL_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith('goyboy-shell-') && name !== CACHE).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

function cacheable(response) {
  return response && response.ok && response.type === 'basic';
}

async function put(request, response) {
  if (!cacheable(response)) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  } catch {
    /* quota or opaque response — caching is a bonus, never a requirement */
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    await put(request, response);
    return response;
  } catch {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request);
  const network = fetch(request)
    .then((response) => {
      void put(request, response);
      return response;
    })
    .catch(() => null);
  return cached ?? (await network) ?? new Response('', { status: 504, statusText: 'Offline' });
}

async function navigation(request) {
  try {
    /* `no-cache` skips the browser's HTTP copy. GitHub Pages caches HTML for
       ten minutes; without this a deploy could hand out the previous index
       whose hashed chunks were already deleted. */
    const response = await fetch(request, { cache: 'no-cache' });
    /* Keep the newest index for the offline start. */
    if (cacheable(response)) await put(ROOT_URL, response);
    return response;
  } catch {
    const cached = (await caches.match(ROOT_URL)) || (await caches.match(new URL('index.html', SCOPE).toString()));
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="de"><meta charset="utf-8"><title>GOY BOY – offline</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#06060c;color:#eceefb;font-family:system-ui,sans-serif;text-align:center"><div><h1>Gerade offline</h1><p>Die Seite war noch nicht geladen. Sobald du wieder Internet hast, geht es weiter.</p></div></body></html>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 200 },
    );
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, CDNs, everything else
  if (url.pathname.includes('/rest/v1/') || url.pathname.includes('/auth/v1/') || url.pathname.includes('/realtime/')) return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  if (request.mode === 'navigate') {
    event.respondWith(navigation(request));
    return;
  }
  if (url.pathname.startsWith(ASSETS_PATH)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
