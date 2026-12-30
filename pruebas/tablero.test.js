// Pruebas del tablero de partidas compartidas. Se corren con: node --test pruebas/tablero.test.js
// Usan una nube simulada: no se conectan a Supabase ni tocan datos reales.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = process.env.GAIA_APP ?? path.join(__dirname, '..');
const SIN_RED = { message: 'TypeError: Failed to fetch' };

function nubeSimulada() {
  const n = {
    partidas_compartidas: [{ id: 'p1', anfitrion: 'u9', estado: 'en_curso', ronda: 2, gana: 'mas', limite: null }],
    participantes: [{ partida: 'p1', user_id: 'u1', nombre: 'Ana' }, { partida: 'p1', user_id: null, nombre: 'Leo' }],
    puntos: [],
    alInsertar: null, alLeerPuntos: null, sinRed: false,
  };
  n.auth = { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) };
  n.agregar = f => n.puntos.push({ creado: '2026-01-01T00:00:00Z', cargado_por: 'u1', ...f });
  n.from = tabla => {
    let desde = 0, hasta = 999;   // Supabase corta en 1000 filas
    const consulta = {
      select: () => consulta, eq: () => consulta, order: () => consulta,
      range: (a, b) => { desde = a; hasta = b; return consulta; },
      then: (bien, mal) => (async () => {
        if (n.sinRed) return { data: null, error: SIN_RED };
        const data = structuredClone(n[tabla].slice(desde, hasta + 1));
        if (tabla === 'puntos') await n.alLeerPuntos?.();
        return { data, error: null };
      })().then(bien, mal),
      insert: async f => {
        const error = await n.alInsertar?.(f);
        if (error) return { error };
        n.agregar(f);
        return { error: null };
      },
    };
    return consulta;
  };
  return n;
}

async function abrir(nube) {
  const ctx = vm.createContext({
    nube, crypto: globalThis.crypto, console,
    errorCompartida: e => e.message,
  });
  vm.runInContext(fs.readFileSync(path.join(APP, 'tablero.js'), 'utf8'), ctx);
  const t = { id: 'p1', anfitrionNombre: 'Marta', puntos: [], jugadores: [], cuentas: [], elegido: 0, lectura: Promise.resolve() };
  const avisos = [];
  const app = {
    t, avisos,
    leer: () => ctx.leerTablero(t),
    quien: uid => ctx.quienCargo(t, uid),
    // Carga un punto y espera a que se resuelva (la primera vez dibuja al instante; la segunda, al confirmar)
    cargar: n => {
      let veces = 0, r;
      const listo = new Promise(ok => { r = ctx.cargarPunto(t, n, () => { if (++veces === 2) ok(); }, x => avisos.push(x)); });
      return { listo, r };
    },
  };
  assert.equal(await app.leer(), null);
  return app;
}
const valores = app => [...app.t.puntos].map(p => p.n);

test('el punto se ve enseguida, pendiente, y después se confirma', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  const { listo } = app.cargar(5);
  assert.equal(app.t.puntos[0].pendiente, true);
  await listo;
  assert.equal(app.t.puntos[0].pendiente, false);
  assert.deepEqual([nube.puntos[0].jugador, nube.puntos[0].ronda, nube.puntos[0].n], [0, 2, 5]);
});

test('actualizar mientras se guarda no pierde ni duplica el punto', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  let soltar;
  nube.alInsertar = () => new Promise(ok => { soltar = ok; });
  const { listo } = app.cargar(5);
  await app.leer();
  assert.deepEqual(valores(app), [5]);
  // Se confirma justo cuando la nube ya había armado una respuesta sin el punto
  nube.alLeerPuntos = async () => { nube.alLeerPuntos = null; soltar(); await listo; };
  await app.leer();
  assert.deepEqual(valores(app), [5]);
  await app.leer();
  assert.deepEqual(valores(app), [5]);
});

test('si la base rechaza el punto, se saca y se avisa', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  nube.alInsertar = () => ({ message: 'rechazado' });
  await app.cargar(5).listo;
  assert.deepEqual(valores(app), []);
  assert.match(app.avisos.at(-1), /No se guardó \+5 a Ana/);
});

test('si se corta la respuesta pero el punto llegó, queda una sola vez y sin error', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  nube.alInsertar = f => { nube.agregar(f); return SIN_RED; };
  await app.cargar(5).listo;
  assert.deepEqual(valores(app), [5]);
  assert.equal(app.avisos.at(-1), '');
});

test('sin internet avisa que no se pudo confirmar', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  nube.alInsertar = () => { nube.sinRed = true; return SIN_RED; };
  await app.cargar(-3).listo;
  assert.deepEqual(valores(app), []);
  assert.match(app.avisos.at(-1), /No pudimos confirmar -3 a Ana/);
});

test('si el anfitrión terminó o canceló, no deja seguir cargando', async () => {
  for (const [cambio, texto, estado] of [
    [n => { n.partidas_compartidas[0].estado = 'terminada'; }, /ya terminó/, 'terminada'],
    [n => { n.partidas_compartidas = []; }, /ya no existe/, 'cancelada'],
  ]) {
    const nube = nubeSimulada();
    const app = await abrir(nube);
    nube.alInsertar = () => { cambio(nube); return { message: 'row-level security' }; };
    await app.cargar(5).listo;
    assert.match(app.avisos.at(-1), texto);
    assert.equal(app.t.estado, estado);
    app.cargar(5);
    assert.deepEqual(valores(app), []);
  }
});

test('lee todos los puntos aunque sean más de 1000', async () => {
  const nube = nubeSimulada();
  for (let i = 0; i < 2300; i++) nube.agregar({ id: 'x' + i, partida: 'p1', jugador: 0, ronda: 1, n: 1 });
  const app = await abrir(nube);
  assert.equal(app.t.puntos.length, 2300);
});

test('no acepta números fuera del límite de la base', async () => {
  const app = await abrir(nubeSimulada());
  assert.equal(app.cargar(100001).r, false);
  assert.deepEqual(valores(app), []);
});

test('dice quién cargó cada punto, también si el anfitrión no juega', async () => {
  const app = await abrir(nubeSimulada());
  assert.equal(app.quien('u1'), 'Ana');
  assert.equal(app.quien('u9'), 'Marta');
  assert.equal(app.quien(null), 'alguien que ya no tiene cuenta');
});
