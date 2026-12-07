const CACHE_NAME = 'pal-shell-v3';

const APP_SHELL_URLS = [
  '/',
  '/t/parco-1',
  '/index.html',
  '/manifest.webmanifest',
  '/sw-register.js',
  '/icons/icon.svg',
  '/icons/icon-maskable.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];

function isSupabaseOrApiRequest(url) {
  return (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/rest/v1/') ||
    url.pathname.includes('/rest/v1/') ||
    url.hostname.endsWith('.supabase.co')
  );
}

function extractBuiltAssetUrls(html) {
  const urls = new Set();
  const attrRegex = /(?:src|href)=["'](\/assets\/[^"']+)["']/g;
  let match;
  while ((match = attrRegex.exec(html)) !== null) {
    urls.add(match[1]);
  }
  return Array.from(urls);
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  const urlsToCache = new Set(APP_SHELL_URLS);

  try {
    const indexResponse = await fetch('/index.html', { cache: 'reload' });
    if (indexResponse.ok) {
      const html = await indexResponse.clone().text();
      await cache.put('/index.html', indexResponse);
      for (const assetUrl of extractBuiltAssetUrls(html)) {
        urlsToCache.add(assetUrl);
      }
    }
  } catch {
    // Ignore network error during install; remaining shell entries are still attempted.
  }

  urlsToCache.delete('/index.html');
  await Promise.allSettled(
    Array.from(urlsToCache).map((url) =>
      fetch(url, { cache: 'reload' }).then((response) => {
        if (response.ok) {
          return cache.put(url, response);
        }
        return undefined;
      })
    )
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Network-only for all non-GET requests (including POST RPC calls).
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // CRITICAL: Never intercept or cache Supabase /rest/v1/ or cross-origin requests.
  if (isSupabaseOrApiRequest(url) || url.pathname === '/sw.js') {
    return;
  }

  // Navigation / SPA routes: network-first with offline app-shell fallback.
  if (
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname.startsWith('/t/')
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const matchOpts = { ignoreVary: true };
          return (
            (await cache.match(request, matchOpts)) ||
            (await cache.match('/t/parco-1', matchOpts)) ||
            (await cache.match('/index.html', matchOpts)) ||
            (await cache.match('/', matchOpts))
          );
        })
    );
    return;
  }

  // Static assets (built JS/CSS chunks, icons, manifest): cache-first with network fallback.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached) {
        return cached;
      }

      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        cache.put(request, response.clone());
      }
      return response;
    })
  );
});
