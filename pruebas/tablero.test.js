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
    alInsertar: null, alBorrar: null, alLlamar: null, alLeerPuntos: null, sinRed: false, canales: [],
  };
  n.auth = { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) };
  n.realtime = { setAuth: async () => {} };
  n.channel = nombre => {
    const c = { nombre, escuchas: [], on: (tipo, filtro, fn) => { c.escuchas.push({ tipo, filtro, fn }); return c; }, subscribe: fn => { c.estado = fn; return c; } };
    n.canales.push(c);
    return c;
  };
  n.removeChannel = c => { c.cerrado = true; };
  // Manda un aviso como Supabase: el DELETE trae solo el id
  n.avisar = (event, table, fila) => n.canales.filter(c => !c.cerrado).forEach(c => c.escuchas
    .filter(x => x.filtro.event === event && x.filtro.table === table)
    .forEach(x => x.fn(event === 'DELETE' ? { old: { id: fila.id }, new: {} } : { old: {}, new: fila })));
  n.agregar = f => n.puntos.push({ creado: '2026-01-01T00:00:00Z', cargado_por: 'u1', ...f });
  n.from = tabla => {
    let desde = 0, hasta = 999;   // Supabase corta en 1000 filas
    const consulta = {
      // Como en Supabase: si no hay permiso no da error, devuelve cero filas
      delete: () => ({ eq: (_, id) => ({ select: async () => {
        const r = await n.alBorrar?.(id);
        if (r) return r;
        const habia = n.puntos.some(f => f.id === id);
        n.puntos = n.puntos.filter(f => f.id !== id);
        return { data: habia ? [{ id }] : [], error: null };
      } }) }),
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
    rpc: async (funcion, args) => nube.alLlamar(funcion, args),
    navigator: { onLine: true },
    document: { addEventListener() {} }, window: { addEventListener() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(APP, 'tablero.js'), 'utf8'), ctx);
  const t = { id: 'p1', anfitrionNombre: 'Marta', puntos: [], jugadores: [], cuentas: [], elegido: 0, ronda: 1, estado: null, borrados: new Set(), deshaciendo: new Set(), dudosos: [], lectura: Promise.resolve(), proxima: null };
  const avisos = [];
  const app = {
    t, avisos,
    conInternet: si => { ctx.navigator.onLine = si; },
    leer: () => ctx.leerTablero(t),
    aplicar: (tipo, tabla, fila) => ctx.aplicarCambio(t, { tipo, tabla, fila }),
    escuchar: f => ctx.escucharTablero('p1', f),
    puede: x => ctx.puedeDeshacer(t, x),
    deshacer: x => ctx.deshacerPunto(t, x, () => {}, a => avisos.push(a)),
    dudas: () => ctx.resolverDudosos(t),
    accion: f => ctx.accionAnfitrion(t, f),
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

const fila = (id, n, extra) => ({ id, partida: 'p1', jugador: 1, ronda: 2, n, cargado_por: 'u9', creado: '2026-01-01T00:00:00Z', ...extra });

test('tiempo real: un punto ajeno aparece una sola vez y se puede deshacer', async () => {
  const app = await abrir(nubeSimulada());
  app.aplicar('INSERT', 'puntos', fila('a', 4));
  app.aplicar('INSERT', 'puntos', fila('a', 4));
  assert.deepEqual(valores(app), [4]);
  app.aplicar('DELETE', 'puntos', { id: 'de-otra-partida' });
  assert.deepEqual(valores(app), [4]);
  app.aplicar('DELETE', 'puntos', { id: 'a' });
  assert.deepEqual(valores(app), []);
});

test('tiempo real: el aviso del punto propio antes de la confirmación no lo duplica', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  // Llega el aviso y después se corta la respuesta: ya se sabe que está guardado
  nube.alInsertar = f => { app.aplicar('INSERT', 'puntos', fila(f.id, 5)); nube.sinRed = true; return SIN_RED; };
  await app.cargar(5).listo;
  assert.deepEqual(valores(app), [5]);
  assert.equal(app.t.puntos[0].pendiente, false);
  assert.equal(app.avisos.at(-1), '');
});

test('tiempo real: una lectura vieja no revive un punto deshecho ni pierde uno nuevo', async () => {
  const nube = nubeSimulada();
  nube.agregar(fila('viejo', 1));
  const app = await abrir(nube);
  nube.alLeerPuntos = async () => {
    app.aplicar('DELETE', 'puntos', { id: 'viejo' });
    app.aplicar('INSERT', 'puntos', fila('nuevo', 7));
  };
  await app.leer();
  assert.deepEqual(valores(app), [7]);
});

test('tiempo real: la ronda y el estado no retroceden', async () => {
  const app = await abrir(nubeSimulada());
  app.aplicar('UPDATE', 'partidas_compartidas', { id: 'p1', ronda: 3, estado: 'en_curso' });
  await app.leer();   // la nube simulada todavía responde ronda 2
  assert.equal(app.t.ronda, 3);
  app.aplicar('UPDATE', 'partidas_compartidas', { id: 'p1', ronda: 3, estado: 'terminada' });
  await app.leer();
  assert.equal(app.t.estado, 'terminada');
});

test('tiempo real: solo se cancela con el aviso de esta partida', async () => {
  const app = await abrir(nubeSimulada());
  app.aplicar('DELETE', 'partidas_compartidas', { id: 'p2' });
  assert.equal(app.t.estado, 'en_curso');
  app.aplicar('DELETE', 'partidas_compartidas', { id: 'p1' });
  assert.equal(app.t.estado, 'cancelada');
});

test('tiempo real: escucha con filtro y al cerrar no avisa más', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  const visto = [];
  const cortar = app.escuchar({ cambio: e => visto.push(e.tipo), conectado: () => visto.push('si'), desconectado: () => visto.push('no') });
  await new Promise(setImmediate);
  const canal = nube.canales[0];
  assert.deepEqual(canal.escuchas.filter(x => x.filtro.filter).map(x => x.filtro.filter), ['partida=eq.p1', 'id=eq.p1']);
  canal.estado('SUBSCRIBED');
  nube.avisar('INSERT', 'puntos', fila('a', 1));
  canal.estado('CHANNEL_ERROR');
  cortar();
  canal.estado('CLOSED');
  assert.deepEqual(visto, ['si', 'INSERT', 'no']);
  assert.equal(canal.cerrado, true);
  // Si se cierra antes de terminar de conectarse, no queda un canal abierto
  app.escuchar({ cambio() {}, conectado() {}, desconectado() {} })();
  await new Promise(setImmediate);
  assert.equal(nube.canales.length, 1);
});

test('deshacer: cada uno los suyos, el anfitrión todos, y nada si terminó', async () => {
  const app = await abrir(nubeSimulada());   // soy u1; el anfitrión es u9
  assert.equal(app.puede({ por: 'u1' }), true);
  assert.equal(app.puede({ por: 'u2' }), false);
  assert.equal(app.puede({ por: 'u1', pendiente: true }), false);
  app.t.anfitrion = 'u1';
  assert.equal(app.puede({ por: 'u2' }), true);
  assert.equal(app.puede({ por: null }), true);
  app.t.estado = 'terminada';
  assert.equal(app.puede({ por: 'u1' }), false);
});

test('deshacer borra el punto y no vuelve', async () => {
  const nube = nubeSimulada();
  nube.agregar(fila('a', 4));
  nube.agregar(fila('b', 6));
  const app = await abrir(nube);
  await app.deshacer(app.t.puntos[0]);
  assert.deepEqual(valores(app), [6]);
  assert.deepEqual(nube.puntos.map(f => f.id), ['b']);
  assert.equal(app.t.deshaciendo.size, 0);
});

test('deshacer: si no se pudo, el punto queda y se avisa', async () => {
  for (const [respuesta, texto] of [
    [() => ({ data: [], error: null }), /Solo puede hacerlo/],
    [n => { n.sinRed = true; return { data: null, error: SIN_RED }; }, /No pudimos confirmar si se deshizo \+4 a Leo/],
    [n => { n.partidas_compartidas[0].estado = 'terminada'; return { data: [], error: null }; }, /ya terminó/],
  ]) {
    const nube = nubeSimulada();
    nube.agregar(fila('a', 4));
    const app = await abrir(nube);
    nube.alBorrar = () => respuesta(nube);
    await app.deshacer(app.t.puntos[0]);
    assert.deepEqual(valores(app), [4]);
    assert.match(app.avisos.at(-1), texto);
  }
});

test('deshacer: si se cortó la respuesta pero se borró, no avisa error', async () => {
  const nube = nubeSimulada();
  nube.agregar(fila('a', 4));
  const app = await abrir(nube);
  nube.alBorrar = () => { nube.puntos = []; return { data: null, error: SIN_RED }; };
  await app.deshacer(app.t.puntos[0]);
  assert.deepEqual(valores(app), []);
  assert.equal(app.avisos.at(-1), '');
});

test('anfitrión: pasar de ronda, terminar y cancelar', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  const llamadas = [];
  nube.alLlamar = (f, args) => { llamadas.push([f, args.p_partida]); return f === 'avanzar_ronda' ? 3 : null; };
  assert.equal(await app.accion('avanzar_ronda'), '');
  assert.equal(app.t.ronda, 3);
  assert.equal(await app.accion('terminar_partida'), '');
  assert.equal(app.t.estado, 'terminada');
  const otra = await abrir(nube);
  assert.equal(await otra.accion('cancelar_partida'), '');
  assert.equal(otra.t.estado, 'cancelada');
  assert.deepEqual(llamadas, [['avanzar_ronda', 'p1'], ['terminar_partida', 'p1'], ['cancelar_partida', 'p1']]);
});

test('anfitrión: si se corta la respuesta, mira si se hizo antes de avisar', async () => {
  const hechas = {
    avanzar_ronda: n => { n.partidas_compartidas[0].ronda = 3; },
    terminar_partida: n => { n.partidas_compartidas[0].estado = 'terminada'; },
    cancelar_partida: n => { n.partidas_compartidas = []; },
  };
  for (const [funcion, hacer] of Object.entries(hechas)) {
    const nube = nubeSimulada();
    const app = await abrir(nube);
    nube.alLlamar = () => { throw SIN_RED; };
    assert.match(await app.accion(funcion), /fetch/);   // no se hizo
    nube.alLlamar = () => { hacer(nube); throw SIN_RED; };
    assert.equal(await app.accion(funcion), '');        // se hizo igual
    const sinRed = nubeSimulada();
    const otra = await abrir(sinRed);
    sinRed.alLlamar = () => { sinRed.sinRed = true; throw SIN_RED; };
    assert.match(await otra.accion(funcion), /No pudimos confirmar/);
    assert.equal(otra.t.estado, 'en_curso');
  }
});

test('sin internet: no deja cargar ni deshacer, y no guarda nada pendiente', async () => {
  const nube = nubeSimulada();
  nube.agregar(fila('a', 4));
  const app = await abrir(nube);
  app.conInternet(false);
  assert.notEqual(await app.leer(), null);
  assert.equal(app.t.sinRed, true);
  assert.equal(app.cargar(5).r, false, 'el número queda en el campo');
  await app.deshacer(app.t.puntos[0]);
  assert.deepEqual(valores(app), [4]);
  assert.deepEqual(nube.puntos.map(f => f.id), ['a']);
  // Al volver, se puede cargar de nuevo
  app.conInternet(true);
  assert.equal(await app.leer(), null);
  assert.equal(app.t.sinRed, false);
  await app.cargar(5).listo;
  assert.deepEqual(valores(app), [4, 5]);
});

test('sin internet: se da cuenta aunque el celu diga que está conectado', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  nube.alInsertar = () => { nube.sinRed = true; return SIN_RED; };
  await app.cargar(5).listo;
  assert.equal(app.t.sinRed, true);
  nube.sinRed = false;
  await app.leer();
  assert.equal(app.t.sinRed, false);
});

test('un error que no es de internet no bloquea la carga', async () => {
  const nube = nubeSimulada();
  const app = await abrir(nube);
  nube.alInsertar = () => ({ message: 'rechazado' });
  await app.cargar(5).listo;
  assert.equal(app.t.sinRed, false);
});

test('sin internet: al volver dice si el punto dudoso se guardó o no', async () => {
  for (const [llego, texto] of [[true, '+5 a Ana sí se guardó.'], [false, '+5 a Ana no se guardó: cargalo de nuevo.']]) {
    const nube = nubeSimulada();
    const app = await abrir(nube);
    nube.alInsertar = f => { if (llego) nube.agregar(f); nube.sinRed = true; return SIN_RED; };
    await app.cargar(5).listo;
    nube.sinRed = false;
    await app.leer();
    assert.equal(app.dudas(), texto);
    assert.equal(app.dudas(), '', 'se cuenta una sola vez');
    assert.deepEqual(valores(app), llego ? [5] : []);
  }
});
