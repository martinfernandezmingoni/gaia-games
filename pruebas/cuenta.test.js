// Pruebas de la sesión. Se corren con: node --test pruebas/cuenta.test.js
// Usan la librería real de Supabase con un servidor simulado: no se conectan a internet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = process.env.GAIA_APP ?? path.join(__dirname, '..');
const leerArchivo = f => fs.readFileSync(path.join(APP, f), 'utf8');
const CLAVE = 'clave-de-prueba-123';

function sesionNueva(vence) {
  const parte = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  return {
    access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: 'u1', exp: vence })}.firma`,
    refresh_token: 'renovar', token_type: 'bearer', expires_in: 3600, expires_at: vence, user: { id: 'u1', email: 'prueba@example.com' },
  };
}

// Abre la app en un celu simulado. "disco" es su localStorage: pasar el mismo equivale a cerrarla y volver a abrirla
function abrirApp(disco, responder) {
  const localStorage = new Proxy({
    getItem: k => disco.get(k) ?? null, setItem: (k, v) => { disco.set(k, String(v)); }, removeItem: k => { disco.delete(k); },
  }, { ownKeys: () => [...disco.keys()], getOwnPropertyDescriptor: (_, k) => ({ value: disco.get(k), enumerable: true, configurable: true }) });
  const pedidos = [];
  const clases = new Set();
  const ctx = {
    localStorage, sessionStorage: { getItem: () => '1' }, console: { ...console, warn() {}, error() {} }, crypto: globalThis.crypto,
    URL, URLSearchParams, Headers, Request, Response, AbortController, TextEncoder, TextDecoder, atob, btoa, structuredClone,
    setTimeout: (f, ms, ...a) => setTimeout(f, ms / 100, ...a), clearTimeout, queueMicrotask,   // las esperas entre reintentos, 100 veces más rápido
    WebSocket: class {},
    setInterval: () => 0, clearInterval() {},   // sin renovaciones de fondo, para que la prueba termine
    navigator: { onLine: true }, location: { href: 'http://localhost/', search: '', hash: '' },
    document: { body: { classList: { add: c => clases.add(c), contains: c => clases.has(c) } }, visibilityState: 'visible', addEventListener() {} },
    addEventListener() {}, removeEventListener() {},
    fetch: async (url, opciones) => {
      pedidos.push(String(url));
      const r = responder(String(url), opciones);
      if (!r) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(r.datos), { status: r.estado ?? 200, headers: { 'content-type': 'application/json' } });
    },
  };
  ctx.window = ctx.self = ctx.globalThis = ctx;
  vm.createContext(ctx);
  const correr = codigo => vm.runInContext(codigo, ctx);
  correr(leerArchivo('bienvenida.js') + ';var mostrarBienvenida = () => { document.body.classList.add("volvio"); };');
  correr(leerArchivo('vendor/supabase.js'));
  correr(leerArchivo('cuenta.js'));
  return { correr, pedidos, clases, haySesion: () => correr('haySesionGuardada()'), sesion: async () => (await correr('nube.auth.getSession()')).data.session };
}
const enUnaHora = () => Math.floor(Date.now() / 1000) + 3600;
const haceUnaHora = () => Math.floor(Date.now() / 1000) - 3600;

test('la sesión queda guardada al cerrar y volver a abrir, sin la contraseña', async () => {
  const disco = new Map();
  const app = abrirApp(disco, () => ({ datos: sesionNueva(enUnaHora()) }));
  assert.equal(app.haySesion(), false);
  const { error } = await app.correr(`nube.auth.signInWithPassword({ email: 'prueba@example.com', password: '${CLAVE}' })`);
  assert.equal(error, null);
  assert.equal(JSON.stringify([...disco]).includes(CLAVE), false, 'la contraseña no se guarda');

  const otraVez = abrirApp(disco, () => null);   // incluso sin internet
  assert.equal(otraVez.haySesion(), true);
  assert.equal((await otraVez.sesion()).user.id, 'u1');
});

test('si venció, se renueva sola al abrir con internet', async () => {
  const disco = new Map();
  const clave = 'sb-yvwvvpbonohweuceosfx-auth-token';
  disco.set(clave, JSON.stringify(sesionNueva(haceUnaHora())));
  const app = abrirApp(disco, () => ({ datos: sesionNueva(enUnaHora()) }));
  assert.equal((await app.sesion()).user.id, 'u1');
  assert.ok(JSON.parse(disco.get(clave)).expires_at > Date.now() / 1000);
});

test('si el servidor dio de baja la sesión, se borra y vuelve la bienvenida', async () => {
  const disco = new Map([['sb-yvwvvpbonohweuceosfx-auth-token', JSON.stringify(sesionNueva(haceUnaHora()))]]);
  const app = abrirApp(disco, () => ({ estado: 400, datos: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }));
  assert.equal(await app.sesion(), null);
  await new Promise(setImmediate);
  assert.equal(app.haySesion(), false);
  assert.equal(app.clases.has('volvio'), true);
});

test('vencida y sin internet: la sesión sigue guardada y no aparece la bienvenida', async () => {
  const disco = new Map([['sb-yvwvvpbonohweuceosfx-auth-token', JSON.stringify(sesionNueva(haceUnaHora()))]]);
  const app = abrirApp(disco, () => null);
  assert.equal(await app.sesion(), null, 'la librería dice que no hay sesión');
  assert.equal(app.haySesion(), true, 'pero sigue guardada');
  assert.equal(app.clases.has('volvio'), false);
});
