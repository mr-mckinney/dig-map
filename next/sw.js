// Offline: keeps the app files, plus map pictures that were looked at or saved.
// On every release set V to the same number as the ?v= in index.html.
const V = 31;
const APP = 'digmap-app-v' + V;
const SAVED = 'digmap-tiles-v1';   // "Save this area for no signal" writes here. Never cleared.
const SEEN = 'digmap-seen-v1';     // map pictures looked at while there was signal (the newest few thousand)
const SEEN_MAX = 4000;
const SHELL = ['./', './index.html', './manifest.json', './icon.svg', './leads.json', './route-data.json',
  ...['style.css', 'finds.css', 'sites.css', 'config.js', 'app.js', 'finds.js', 'coords.js', 'routes.js', 'sites.js'].map(f => `./${f}?v=${V}`)];
const LIBS = ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdn.jsdelivr.net/npm/@tmcw/togeojson@5.8.1/dist/togeojson.umd.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(APP);
  await c.addAll(SHELL.map(u => new Request(u, { cache: 'no-cache' })));
  await Promise.all(LIBS.map(u => c.add(new Request(u, { mode: 'cors' })).catch(() => {}))); // nice to have; the page also fills these in
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('digmap-app-') && k !== APP) await caches.delete(k);
  await self.clients.claim();
})()));

let puts = 0;
async function trimSeen(c) { if (++puts % 200) return; const k = await c.keys(); for (const r of k.slice(0, Math.max(0, k.length - SEEN_MAX))) await c.delete(r); }

// Map pictures: a kept copy first, then the network. Asked for with CORS so the copy can be kept (a plain <img> request can't be).
async function tile(e) {
  const url = e.request.url, hit = await caches.match(url, { cacheName: SAVED, ignoreVary: true }) || await caches.match(url, { cacheName: SEEN, ignoreVary: true });
  if (hit) return hit;
  try {
    const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (r.ok) { const cl = r.clone(); e.waitUntil(caches.open(SEEN).then(async c => { await c.put(url, cl); await trimSeen(c); }).catch(() => {})); }
    return r;
  } catch { return fetch(e.request).catch(() => Response.error()); }
}

// App files: the network first so updates arrive, but with a weak signal use the kept copy after 4 seconds.
async function appFile(e, own) {
  const kept = () => caches.match(e.request, { ignoreVary: true }).then(m => m || (e.request.mode === 'navigate' ? caches.match('./index.html') : undefined));
  const net = fetch(e.request, own ? { cache: 'no-cache' } : {}).then(r => {
    if (r.ok) { const cl = r.clone(); e.waitUntil(caches.open(APP).then(c => c.put(e.request, cl)).catch(() => {})); }
    return r;
  });
  e.waitUntil(net.catch(() => {}));
  const slow = new Promise(res => setTimeout(res, 4000, 'slow'));
  try {
    const first = await Promise.race([net, slow]);
    if (first !== 'slow') return first.ok || first.type === 'opaque' ? first : (await kept()) || first;
    return (await kept()) || await net;
  } catch { return (await kept()) || Response.error(); }
}

// Libraries with a version in their address never change, so the kept copy is always right.
async function lib(e) { return (await caches.match(e.request, { ignoreVary: true })) || appFile(e, false); }

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (/nationalmap\.gov$|arcgisonline\.com$/.test(u.hostname) || u.href.startsWith('https://s3.amazonaws.com/elevation-tiles-prod/')) // the last is the shape of the ground, for route guesses
    e.respondWith(tile(e));
  else if (u.origin === location.origin) e.respondWith(appFile(e, true));
  else if (/^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|www\.gstatic\.com|fonts\.gstatic\.com)$/.test(u.hostname)) e.respondWith(lib(e));
  else if (u.hostname === 'fonts.googleapis.com') e.respondWith(appFile(e, false));
});
