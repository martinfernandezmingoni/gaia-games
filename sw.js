// Permite usar la app sin internet. Primero busca en la red y, si no hay, usa la copia guardada.
const CACHE = 'gaia-v17';
const ARCHIVOS = ['./','index.html','estilos.css','app.js','anotador.js','reglas.js','ayuda.js','ficha.js','navegacion.js','amigos.js','respaldo.js','vendor/supabase.js','cuenta.js','sync.js','amistades.js','estadisticas.js','ayudas/flip-7.jpg','manifest.json','icon-192.png','icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.includes('.supabase.co')) return;   // los datos de la cuenta nunca se guardan en el caché
  e.respondWith(
    fetch(e.request).then(r => {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request))
  );
});
