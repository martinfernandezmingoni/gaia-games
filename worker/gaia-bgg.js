// Servidor intermedio entre Gaia Games y BoardGameGeek (se pega en Cloudflare Workers).
// El token de BGG NO va acá: está guardado como secreto con el nombre BGG_TOKEN.
const ORIGENES = ['https://martinfernandezmingoni.github.io', 'http://127.0.0.1:5500', 'http://localhost:5500'];

export default {
  async fetch(req, env, ctx) {
    const origen = req.headers.get('Origin');
    const cors = {
      'Access-Control-Allow-Origin': ORIGENES.includes(origen) ? origen : ORIGENES[0],
      'Vary': 'Origin',
    };
    const url = new URL(req.url);
    const pedido = url.searchParams.get('ids') || url.searchParams.get('id') || '';
    let destino, dias;
    if (url.pathname === '/buscar' && url.searchParams.get('q')) {
      destino = 'https://boardgamegeek.com/xmlapi2/search?type=boardgame&query=' + encodeURIComponent(url.searchParams.get('q'));
      dias = 30;
    } else if (url.pathname === '/juego' && /^\d+(,\d+){0,19}$/.test(pedido)) {
      // De 1 a 20 juegos por pedido, con estadísticas (nota, ranking, complejidad)
      destino = 'https://boardgamegeek.com/xmlapi2/thing?stats=1&id=' + pedido;
      dias = 7;
    } else {
      return new Response('Pedido no válido', { status: 400, headers: cors });
    }

    // Si ya lo pedimos hace poco, usamos la copia guardada y no molestamos a BGG
    const cache = caches.default;
    const clave = new Request(destino);
    let resp = await cache.match(clave);
    if (!resp) {
      const bgg = await fetch(destino, { headers: { Authorization: 'Bearer ' + env.BGG_TOKEN } });
      resp = new Response(bgg.body, bgg);
      if (bgg.status === 200) {
        resp.headers.set('Cache-Control', 'public, max-age=' + dias * 86400);
        ctx.waitUntil(cache.put(clave, resp.clone()));
      }
    }
    const salida = new Response(resp.body, resp);
    Object.entries(cors).forEach(([k, v]) => salida.headers.set(k, v));
    return salida;
  },
};
