/* Naruto Mythos · Guía Shinobi — trabajador de servicio (solo en la web, no en Claude).
   - La página (index.html) se pide siempre a la red; si no hay conexión, sale la última guardada.
   - Imágenes, iconos y firmas del escáner: se sirve la copia guardada y se refresca por detrás.
   - El SDK de Firebase (gstatic, direcciones con versión) se guarda la primera vez.
   - Nada más se toca: ni Firestore, ni el inicio de sesión, ni peticiones que no sean GET.
   Al cambiar firmas.bin o este archivo, subir V. */
const V = 'nm-v3';
const ORIGEN = self.location.origin;
const BASICO = ['./', 'manifest.webmanifest', 'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/icono-180.png', 'iconos/favicon.svg', 'img/firmas.bin?v=3'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(V).then(c => Promise.all(BASICO.map(u => c.add(u).catch(() => {})))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  let u; try { u = new URL(r.url); } catch (x) { return; }
  const propio = u.origin === ORIGEN;
  const sdk = u.origin === 'https://www.gstatic.com' && u.pathname.indexOf('/firebasejs/') === 0;
  if (!propio && !sdk) return;

  if (r.mode === 'navigate') {                       // la página: red primero
    e.respondWith(fetch(r).then(res => {
      if (res.ok) { const copia = res.clone(); caches.open(V).then(c => c.put(r, copia)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('./'))));
    return;
  }
  if (sdk) {                                          // SDK con versión en la dirección: no cambia nunca
    e.respondWith(caches.open(V).then(c => c.match(r).then(m => m || fetch(r).then(res => {
      if (res.ok) c.put(r, res.clone()).catch(() => {});
      return res;
    }))));
    return;
  }
  e.respondWith(caches.open(V).then(c => c.match(r).then(m => {   // lo demás: copia y refresco por detrás
    const red = fetch(r).then(res => {
      if (res.ok && res.type === 'basic') c.put(r, res.clone()).catch(() => {});
      return res;
    });
    if (m) { e.waitUntil(red.catch(() => {})); return m; }
    return red;
  })));
});
