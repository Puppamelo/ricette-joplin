// Service worker di "Ricette per Joplin"
// 1) riceve le foto condivise dalla galleria (share target)
// 2) tiene in memoria l'app e il lettore di testo per usarla anche senza rete
const APP = 'rj-app-v3';
const SHARED = 'shared-files';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'tess/tesseract.min.js', 'tess/worker.min.js',
  'tess/tesseract-core-simd-lstm.wasm.js', 'tess/tesseract-core-lstm.wasm.js',
  'tess/lang/ita.traineddata.gz'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('rj-app-') && k !== APP).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function receiveShare(request){
  const form = await request.formData();
  const files = form.getAll('images').filter(f => f && typeof f === 'object' && f.size);
  const cache = await caches.open(SHARED);
  for (const k of await cache.keys()) await cache.delete(k);       // svuota condivisioni vecchie
  await Promise.all(files.map((f, i) =>
    cache.put(new Request('./shared/' + i), new Response(f, {
      headers: { 'Content-Type': f.type || 'image/png', 'X-Name': encodeURIComponent(f.name || ('foto-' + (i + 1) + '.png')) }
    }))
  ));
  return Response.redirect('./?shared=' + files.length, 303);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(e.request));
    return;
  }
  if (e.request.method !== 'GET') return;

  // Libreria OCR e moduli lingua dalla CDN: prima la copia salvata, poi la rete
  if (url.hostname === 'cdn.jsdelivr.net' || url.hostname.endsWith('fonts.gstatic.com') || url.hostname.endsWith('fonts.googleapis.com') ||
      (url.origin === location.origin && url.pathname.includes('/tess/'))) {
    e.respondWith(caches.open(APP).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    }));
    return;
  }

  // Pagine dell'app: prima la rete (per avere gli aggiornamenti), poi la copia salvata
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(e.request)
        .then(res => { if (res.ok) caches.open(APP).then(c => c.put(e.request, res.clone())); return res; })
        .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./')))
    );
  }
});
