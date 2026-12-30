// Permite usar la app sin internet. Primero busca en la red y, si no hay, usa la copia guardada.
const CACHE = 'gaia-v28';
const ARCHIVOS = ['./','index.html','estilos.css','app.js','bienvenida.js','anotador.js','reglas.js','ayuda.js','ficha.js','navegacion.js','amigos.js','perfil.js','respaldo.js','vendor/supabase.js','cuenta.js','sync.js','amistades.js','compartidas.js','tablero.js','estadisticas.js','ayudas/flip-7.jpg','manifest.json','icon-192.png','icon-512.png'];
// La versión nueva se activa enseguida, sin esperar a que cierres la app
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(claves => Promise.all(claves.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.includes('.supabase.co')) return;   // los datos de la cuenta nunca se guardan en el caché
  e.respondWith(
    // Los archivos de la app se piden siempre al servidor, sin usar la copia temporal del navegador
    fetch(e.request, new URL(e.request.url).origin === self.location.origin ? { cache: 'no-cache' } : undefined).then(r => {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request))
  );
});
