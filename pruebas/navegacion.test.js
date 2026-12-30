// Pruebas del botón "atrás". Se corren con: node --test pruebas/navegacion.test.js
// Usan un historial del navegador simulado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = process.env.GAIA_APP ?? path.join(__dirname, '..');

function abrirApp() {
  const pila = [null];
  let i = 0, escuchas = [];
  const app = { pantalla: 'ludoteca', salio: false, compartidas: '' };
  const mover = n => {
    if (i + n < 0) { app.salio = true; return; }
    i = Math.min(pila.length - 1, i + n);
    for (const e of [...escuchas]) {   // en orden, y las de una sola vez se sacan
      if (e.una) escuchas = escuchas.filter(x => x !== e);
      e.fn({ state: pila[i] });
    }
  };
  const ctx = vm.createContext({
    history: {
      get state() { return pila[i]; },
      replaceState: s => { pila[i] = s; }, pushState: s => { pila.splice(++i, Infinity, s); }, back: () => mover(-1), go: mover,
    },
    window: { scrollTo() {}, addEventListener: (_, fn, o) => escuchas.push({ fn, una: !!o?.once }) },
    mostrarTab: p => { app.pantalla = p; }, mostrarPantalla() {}, dibujar() {}, enBienvenida: () => false,
    abrirMisCompartidas: () => { app.compartidas = 'lista'; }, abrirTablero: () => { app.compartidas = 'tablero'; },
  });
  vm.runInContext('let fichaActual = null;' + fs.readFileSync(path.join(APP, 'navegacion.js'), 'utf8'), ctx);
  app.irA = p => ctx.irA(p);
  app.abrir = t => vm.runInContext(`empujar('${t}')`, ctx);
  app.atras = () => { mover(-1); return app.salio ? 'salió' : app.pantalla; };
  return app;
}

test('de cada sección de Perfil se vuelve a Perfil, después a la ludoteca y después se sale', () => {
  for (const pantalla of ['mis-datos', 'mi-ludoteca', 'historial', 'amigos']) {
    const app = abrirApp();
    app.irA('perfil');
    app.irA(pantalla);
    assert.equal(app.pantalla, pantalla);
    assert.deepEqual([app.atras(), app.atras(), app.atras()], ['perfil', 'ludoteca', 'salió']);
  }
});

test('entre pestañas no se apila', () => {
  const app = abrirApp();
  ['partida', 'perfil', 'partida', 'perfil'].forEach(app.irA);
  assert.deepEqual([app.atras(), app.atras()], ['ludoteca', 'salió']);
});

test('al terminar una partida se va al Historial y "atrás" pasa por Perfil', () => {
  const app = abrirApp();
  app.irA('partida');
  app.irA('historial');
  assert.equal(app.pantalla, 'historial');
  assert.deepEqual([app.atras(), app.atras(), app.atras()], ['perfil', 'ludoteca', 'salió']);
});

test('de la ludoteca de un amigo se vuelve a Amigos', () => {
  const app = abrirApp();
  app.irA('amigos');   // así llega el link ?amigo=
  app.abrir('amigo');
  assert.deepEqual([app.atras(), app.atras(), app.atras(), app.atras()], ['amigos', 'perfil', 'ludoteca', 'salió']);
});

test('de la ficha de un juego se vuelve a Mi ludoteca, y a la Ludoteca se puede ir directo', () => {
  const app = abrirApp();
  app.irA('perfil');
  app.irA('mi-ludoteca');
  app.abrir('ficha');
  assert.deepEqual([app.atras(), app.atras()], ['mi-ludoteca', 'perfil']);
  app.irA('mi-ludoteca');
  app.abrir('ficha');
  app.irA('ludoteca');   // "Buscar este juego en BGG"
  assert.equal(app.pantalla, 'ludoteca');
  assert.equal(app.atras(), 'salió');
});

test('las pestañas funcionan desde cualquier pantalla interna', () => {
  for (const abrir of [a => a.irA('historial'), a => { a.irA('amigos'); a.abrir('amigo'); }, a => { a.irA('partida'); a.abrir('compartidas'); a.abrir('tablero'); }]) {
    for (const destino of ['perfil', 'partida', 'ludoteca']) {
      const app = abrirApp();
      abrir(app);
      app.irA(destino);
      assert.equal(app.pantalla, destino);
      if (destino !== 'ludoteca') assert.equal(app.atras(), 'ludoteca');
      assert.equal(app.atras(), 'salió');
    }
  }
});

test('del tablero se vuelve a la lista de partidas compartidas', () => {
  const app = abrirApp();
  app.irA('partida');
  app.abrir('compartidas');
  app.abrir('tablero');
  assert.equal(app.atras(), 'partida');
  assert.equal(app.compartidas, 'lista');
});
