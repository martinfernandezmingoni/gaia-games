// Pruebas de la sincronización. Se corren con: node --test pruebas/sync.test.js
// Usan una nube y un celu simulados: no se conectan a Supabase ni tocan datos reales.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Carpeta de la app; se puede cambiar para probar otra versión del código
const APP = process.env.GAIA_APP ?? path.join(__dirname, '..');
const copiar = x => JSON.parse(JSON.stringify(x));

function nubeSimulada(uid = 'u1') {
  const n = { compartidas: { partidas_compartidas: [], participantes: [], puntos: [] }, ajustes: null, partidas: new Map(), ajenas: new Set(), reloj: 0, durante: {} };
  // Simula que el usuario toca algo mientras el pedido está en camino (una sola vez)
  const enCamino = async clave => {
    await null;
    const f = n.durante[clave];
    delete n.durante[clave];
    f?.();
  };
  n.auth = { getSession: async () => ({ data: { session: { user: { id: uid } } } }) };
  // Las tablas de partidas compartidas: solo lectura, con filtros eq
  const leerCompartidas = tabla => {
    const filtros = [];
    const c = {
      select: () => c, order: () => c, range: () => c, eq: (k, v) => { filtros.push([k, v]); return c; },
      then: (bien, mal) => Promise.resolve(n.fallaCompartidas
        ? { data: null, error: { message: 'falla' } }
        : { data: copiar(n.compartidas[tabla].filter(f => filtros.every(([k, v]) => f[k] === v))), error: null }).then(bien, mal),
    };
    return c;
  };
  n.from = tabla => n.compartidas[tabla] ? leerCompartidas(tabla) : tabla === 'ajustes' ? {
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: n.ajustes && copiar(n.ajustes), error: null }) }) }),
    upsert: fila => {
      const datos = copiar(fila.datos);
      return { select: () => ({ single: async () => {
        n.ajustes = { datos, actualizado: 't' + (++n.reloj) };
        await enCamino('ajustes');
        return { data: { actualizado: n.ajustes.actualizado }, error: null };
      } }) };
    },
  } : {
    select: () => ({ eq: async () => {
      const data = [...n.partidas].map(([id, datos]) => ({ id, datos: copiar(datos) }));
      await enCamino('leer');
      return { data, error: null };
    } }),
    delete: () => ({ in: (_, ids) => ({ eq: async () => {
      ids.forEach(id => n.partidas.delete(id));
      await enCamino('borrar');
      return { error: null };
    } }) }),
    // "ajenas" son id que ya pertenecen a otra cuenta: como en Supabase, no se ven y pisarlos se rechaza
    upsert: (filas, { ignoreDuplicates = false } = {}) => {
      const enviar = async () => {
        const recibidas = copiar(filas);
        if (!ignoreDuplicates && recibidas.some(f => n.ajenas.has(f.id))) {
          return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
        }
        const nuevas = recibidas.filter(f => !ignoreDuplicates || !(n.ajenas.has(f.id) || n.partidas.has(f.id)));
        nuevas.forEach(f => n.partidas.set(f.id, f.datos));
        await enCamino('partidas');
        return { data: nuevas.map(f => ({ id: f.id })), error: null };
      };
      return { select: enviar, then: (bien, mal) => enviar().then(bien, mal) };
    },
  };
  return n;
}

// Abre la app en un celu simulado. "disco" es su localStorage: pasar el mismo equivale a recargar.
function abrirApp(nube, disco = new Map()) {
  const esperas = [];
  const ctx = vm.createContext({
    nubeReal: nube, console, crypto: globalThis.crypto, TextEncoder,
    localStorage: {
      getItem: k => disco.has(k) ? disco.get(k) : null,
      setItem: (k, v) => disco.set(k, String(v)),
      removeItem: k => disco.delete(k),
    },
    navigator: { onLine: true },
    window: { addEventListener() {} },
    document: { getElementById: () => null, addEventListener() {} },
    setTimeout: f => esperas.push(f), clearTimeout() {},
  });
  const correr = codigo => vm.runInContext(codigo, ctx);
  // Lo mínimo que sync.js necesita de los otros archivos. "nube" arranca vacía para
  // que no sincronice sola al abrir: cada prueba decide cuándo.
  correr(`
    let nube = null;
    const leer = (k, inicial) => { try { return JSON.parse(localStorage.getItem(k)) ?? inicial; } catch { return inicial; } };
    const guardar = (k, v) => { localStorage.setItem(k, JSON.stringify(v)); avisarCambio(k); };
    let marcas = leer('gaia-marcas', {}), propios = leer('gaia-propios', []), amigos = leer('gaia-amigos', []);
    let notas = leer('gaia-notas', {}), yo = leer('gaia-yo', ''), historial = leer('gaia-historial', []);
  `);
  correr('const total = (p, i) => p.puntos.filter(x => x.j === i).reduce((s, x) => s + x.n, 0);');
  for (const archivo of ['respaldo.js', 'sync.js', 'compartidas.js', 'tablero.js', 'estadisticas.js']) correr(fs.readFileSync(path.join(APP, archivo), 'utf8'));
  correr('refrescarPantalla = () => {}; nube = nubeReal;');
  return {
    disco, esperas, correr,
    sincronizar: () => correr('sincronizar()'),
    marcar: juego => correr(`marcas[${JSON.stringify(juego)}] = { tengo: true }; guardar('gaia-marcas', marcas);`),
    terminarPartida: id => correr(`historial.unshift({ id: '${id}', juego: 'Uno', creada: Date.now() }); guardar('gaia-historial', historial);`),
    borrarPartida: id => correr(`registrarBorrada('${id}'); historial.splice(historial.findIndex(p => p.id === '${id}'), 1); guardar('gaia-historial', historial);`),
    partidas: () => copiar(correr('historial.map(p => p.id)')).sort(),
  };
}

test('Error 1: un juego marcado mientras se sincroniza se sube en la siguiente', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.marcar('Catan');
  nube.durante.ajustes = () => celu.marcar('Azul');

  assert.equal(await celu.sincronizar(), false, 'tiene que avisar que quedó algo sin subir');
  assert.equal(await celu.sincronizar(), true);
  assert.deepEqual(Object.keys(nube.ajustes.datos.marcas).sort(), ['Azul', 'Catan']);
});

test('Error 1: una partida terminada mientras se sincroniza no se pierde', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.terminarPartida('a');
  nube.durante.partidas = () => celu.terminarPartida('b');

  await celu.sincronizar();
  await celu.sincronizar();
  assert.deepEqual(celu.partidas(), ['a', 'b']);
  assert.deepEqual([...nube.partidas.keys()].sort(), ['a', 'b']);
});

test('Error 1: una partida borrada mientras se sincroniza no reaparece', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.terminarPartida('a');
  celu.terminarPartida('b');
  await celu.sincronizar();
  celu.borrarPartida('a');
  nube.durante.borrar = () => celu.borrarPartida('b');

  await celu.sincronizar();
  await celu.sincronizar();
  assert.deepEqual(celu.partidas(), []);
  assert.equal(nube.partidas.size, 0);
});

test('Error 1: si piden sincronizar durante otra sincronización, se repite al terminar', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.marcar('Catan');
  celu.esperas.length = 0;
  nube.durante.ajustes = () => { celu.sincronizar(); };

  await celu.sincronizar();
  assert.equal(celu.esperas.length, 1);
});

test('Error 2: restaurar recupera una partida borrada aunque el borrado no se haya sincronizado', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.terminarPartida('a');
  await celu.sincronizar();
  const respaldo = JSON.stringify(celu.correr('armarRespaldo()'));

  celu.borrarPartida('a');   // por error, y se restaura enseguida
  celu.correr(`aplicarRespaldo(${respaldo})`);
  const recargado = abrirApp(nube, celu.disco);
  await recargado.sincronizar();
  assert.deepEqual(recargado.partidas(), ['a']);
  assert.deepEqual([...nube.partidas.keys()], ['a']);
});

test('Error 2: restaurar recupera una partida borrada desde otro celu', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.terminarPartida('a');
  await celu.sincronizar();
  const respaldo = JSON.stringify(celu.correr('armarRespaldo()'));

  nube.partidas.delete('a');   // la borró el otro celu; este todavía no se enteró
  celu.correr(`aplicarRespaldo(${respaldo})`);
  const recargado = abrirApp(nube, celu.disco);
  await recargado.sincronizar();
  assert.deepEqual(recargado.partidas(), ['a']);
  assert.deepEqual([...nube.partidas.keys()], ['a']);
});

test('Error 3: un respaldo de otra cuenta no frena la subida de partidas', async () => {
  const nube = nubeSimulada();
  nube.ajenas.add('x');
  const respaldo = JSON.stringify({ datos: { 'gaia-historial': [{ id: 'x', juego: 'Catan', creada: 1 }] } });
  const viejo = abrirApp(nube);
  viejo.correr(`aplicarRespaldo(${respaldo})`);
  const celu = abrirApp(nube, viejo.disco);
  celu.terminarPartida('nueva');

  assert.equal(await celu.sincronizar(), true);
  assert.equal(nube.partidas.size, 2);
  assert.ok(nube.partidas.has('nueva'));
  assert.ok(!nube.partidas.has('x'), 'la de la otra cuenta no se toca');
  assert.deepEqual([...nube.partidas.values()].map(p => p.juego).sort(), ['Catan', 'Uno']);
  assert.deepEqual(celu.partidas(), [...nube.partidas.keys()].sort());

  // Sincronizar de nuevo, o restaurar otra vez el mismo respaldo, no las duplica ni las borra
  assert.equal(await celu.sincronizar(), true);
  celu.correr(`aplicarRespaldo(${respaldo})`);
  const recargado = abrirApp(nube, celu.disco);
  assert.equal(await recargado.sincronizar(), true);
  assert.equal(nube.partidas.size, 2);
  assert.deepEqual(recargado.partidas(), [...nube.partidas.keys()].sort());
  assert.deepEqual(JSON.parse(recargado.disco.get('gaia-historial')).map(p => p.id).sort(), recargado.partidas());
});

test('Control: una partida que otro celu mío subió recién no se duplica', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.terminarPartida('a');
  nube.durante.leer = () => nube.partidas.set('a', { id: 'a', juego: 'Uno', creada: 1 });

  assert.equal(await celu.sincronizar(), true);
  assert.deepEqual([...nube.partidas.keys()], ['a']);
  assert.deepEqual(celu.partidas(), ['a']);
});

test('Control: restaurar con el borrado ya sincronizado suma las partidas de la cuenta', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube);
  celu.terminarPartida('vieja');
  await celu.sincronizar();
  const respaldo = JSON.stringify(celu.correr('armarRespaldo()'));

  celu.borrarPartida('vieja');
  celu.terminarPartida('nueva');
  await celu.sincronizar();
  assert.deepEqual([...nube.partidas.keys()], ['nueva']);

  celu.correr(`aplicarRespaldo(${respaldo})`);
  const recargado = abrirApp(nube, celu.disco);
  await recargado.sincronizar();
  assert.deepEqual(recargado.partidas(), ['nueva', 'vieja']);
  assert.deepEqual([...nube.partidas.keys()].sort(), ['nueva', 'vieja']);
});

test('Control: una partida borrada desde otro celu se sigue quitando de este', async () => {
  const nube = nubeSimulada();
  const celu = abrirApp(nube), otro = abrirApp(nube);
  celu.terminarPartida('a');
  await celu.sincronizar();
  await otro.sincronizar();
  otro.borrarPartida('a');
  await otro.sincronizar();
  await celu.sincronizar();
  assert.deepEqual(celu.partidas(), []);
});

// ---- Partidas compartidas que pasan al Historial ----
const COMPARTIDA = {
  partidas_compartidas: [
    { id: 'c1', juego: 'Catan', gana: 'mas', limite: null, ronda: 2, estado: 'terminada', terminada: '2026-12-30T15:00:00Z' },
    { id: 'c2', juego: 'Azul', gana: 'mas', limite: null, ronda: 1, estado: 'en_curso', terminada: null },
  ],
  participantes: ['c1', 'c2'].flatMap(partida => [
    { partida, user_id: 'u1', nombre: 'Ana' }, { partida, user_id: 'u2', nombre: 'Beto' }, { partida, user_id: null, nombre: 'Leo' }]),
  puntos: [
    { id: 'x', partida: 'c1', jugador: 0, ronda: 1, n: 5, cargado_por: 'u2' },
    { id: 'y', partida: 'c1', jugador: 2, ronda: 2, n: 9, cargado_por: 'u1' },
  ],
};
const conCompartida = uid => Object.assign(nubeSimulada(uid), { compartidas: copiar(COMPARTIDA) });

test('Compartidas: la terminada pasa al Historial y a la nube, con el formato de siempre', async () => {
  const nube = conCompartida();
  const celu = abrirApp(nube);
  assert.equal(await celu.sincronizar(), true);
  const [p, ...otras] = copiar(celu.correr('historial'));
  assert.equal(otras.length, 0, 'la que sigue en curso no se copia');
  const { id, fecha, ...resto } = p;
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(fecha, /30\/12\/2026/);
  assert.deepEqual(resto, {
    juego: 'Catan', jugadores: ['Ana', 'Beto', 'Leo'], gana: 'mas', limite: 0, ronda: 2,
    puntos: [{ j: 0, r: 1, n: 5 }, { j: 2, r: 2, n: 9 }], creada: Date.parse('2026-12-30T15:00:00Z'), compartida: 'c1', ganador: 'Leo',
  });
  assert.deepEqual([...nube.partidas.keys()], [id]);
  assert.deepEqual(nube.ajustes.datos.copiadas, ['c1']);
  await celu.sincronizar();
  assert.equal(celu.partidas().length, 1);
});

test('Compartidas: cada cuenta tiene su propio id, y es el mismo en todos sus celus', async () => {
  const ana = conCompartida('u1'), beto = conCompartida('u2'), anaOtro = conCompartida('u1');
  const celus = [ana, beto, anaOtro].map(n => abrirApp(n));
  for (const c of celus) await c.sincronizar();
  const [a, b, a2] = celus.map(c => c.partidas()[0]);
  assert.notEqual(a, b);
  assert.equal(a, a2);
});

test('Compartidas: con dos celus de la misma cuenta no se duplica', async () => {
  const nube = conCompartida();
  const uno = abrirApp(nube), dos = abrirApp(nube);
  await Promise.all([uno.sincronizar(), dos.sincronizar()]);
  await uno.sincronizar();
  await dos.sincronizar();
  assert.equal(nube.partidas.size, 1);
  assert.equal(uno.partidas().length, 1);
  assert.deepEqual(uno.partidas(), dos.partidas());
});

test('Compartidas: si la borro del Historial no reaparece, tampoco en otro celu', async () => {
  const nube = conCompartida();
  const celu = abrirApp(nube);
  await celu.sincronizar();
  celu.borrarPartida(celu.partidas()[0]);
  await celu.sincronizar();
  await celu.sincronizar();
  const nuevo = abrirApp(nube);
  await nuevo.sincronizar();
  assert.deepEqual([celu.partidas(), nuevo.partidas(), nube.partidas.size], [[], [], 0]);
});

test('Compartidas: el anfitrión que no jugó no la recibe', async () => {
  const celu = abrirApp(conCompartida('u9'));
  await celu.sincronizar();
  assert.deepEqual(celu.partidas(), []);
});

test('Compartidas: si fallan, lo demás se sincroniza igual y después se reintenta', async () => {
  const nube = conCompartida();
  nube.fallaCompartidas = true;
  const celu = abrirApp(nube);
  celu.terminarPartida('a');
  assert.equal(await celu.sincronizar(), true);
  assert.deepEqual([...nube.partidas.keys()], ['a']);
  nube.fallaCompartidas = false;
  await celu.sincronizar();
  assert.equal(celu.partidas().length, 2);
});

test('Compartidas: un celu con versión vieja que sube ajustes sin la lista no hace que se pierda', async () => {
  const nube = conCompartida();
  const celu = abrirApp(nube);
  await celu.sincronizar();
  celu.borrarPartida(celu.partidas()[0]);
  const { copiadas, ...viejos } = nube.ajustes.datos;
  nube.ajustes = { datos: viejos, actualizado: 'viejo' };
  await celu.sincronizar();
  await celu.sincronizar();
  assert.deepEqual(celu.partidas(), []);
});
