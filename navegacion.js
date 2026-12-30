// Botón "atrás" del celu: cada pantalla nueva se apila en el historial del navegador,
// así "atrás" vuelve un paso y recién en la ludoteca (la pantalla principal) cierra la app.
const INICIO = { d: 0, t: 'ludoteca' };   // d = cuántos pasos hay desde la ludoteca
history.replaceState(INICIO, '');

// Pantallas que se abren desde Perfil. Con irA se llega desde cualquier lado y "atrás" vuelve a Perfil
const EN_PERFIL = ['mis-datos', 'mi-ludoteca', 'historial', 'amigos'];
// Pantallas que se dibujan dentro de una pestaña: las de Perfil, la ludoteca de un amigo y las partidas compartidas
const DENTRO_DE_TAB = ['en-perfil', 'amigo', 'compartidas', 'nueva-compartida', 'tablero'];

const estadoActual = () => history.state ?? INICIO;
const empujar = (t, extra = {}) => history.pushState({ d: estadoActual().d + 1, t, ...extra }, '');
const volver = () => estadoActual().d > 0 ? history.back() : irInicio();
const despuesDeVolver = fn => window.addEventListener('popstate', fn, { once: true });

function irInicio() {
  fichaActual = null;
  mostrarPantalla(null);
  mostrarTab('ludoteca');
  dibujar();
}

// Va a una pestaña (ludoteca, partida, perfil) o a una pantalla de Perfil (EN_PERFIL)
function irA(pantalla) {
  const e = estadoActual();
  if (pantalla === 'ludoteca') { e.d > 0 ? history.go(-e.d) : mostrarTab('ludoteca'); return; }
  if (DENTRO_DE_TAB.includes(e.t)) {   // estás en una pantalla abierta desde una pestaña: primero salís de ahí
    despuesDeVolver(() => irA(pantalla));
    history.go(-(e.d - 1));
    return;
  }
  const tab = EN_PERFIL.includes(pantalla) ? 'perfil' : pantalla;
  if (e.t === 'tab') history.replaceState({ d: 1, t: 'tab', p: tab }, '');   // entre pestañas no se apila
  else empujar('tab', { p: tab });
  if (tab !== pantalla) empujar('en-perfil', { p: pantalla });
  mostrarTab(pantalla);
  window.scrollTo(0, 0);
}

function irAFicha(juego) { empujar('ficha'); abrirFicha(juego); }
function irAReglas(juego) { empujar('reglas'); abrirReglas(juego); }

window.addEventListener('popstate', e => {
  if (typeof capa !== 'undefined' && !capa.hidden) { cerrarAyudaBajo(); return; }   // se cerró la hoja de ayuda
  const s = e.state ?? INICIO;
  if (enBienvenida()) opcionesBienvenida();   // del formulario se vuelve a las opciones
  if (s.t === 'tab' || s.t === 'en-perfil') { mostrarPantalla(null); mostrarTab(s.p); }
  else if (s.t === 'ficha' && fichaActual) abrirFicha(fichaActual.juego, fichaActual.externo);
  else if (s.t === 'ludoteca') irInicio();
  else if (s.t === 'compartidas' || s.t === 'tablero') {   // del tablero se vuelve a la lista
    mostrarPantalla(null);
    mostrarTab('partida');
    s.t === 'tablero' ? abrirTablero(s.p) : abrirMisCompartidas();
  }
  else if ([...DENTRO_DE_TAB, 'reglas', 'ayuda'].includes(s.t)) { /* son pantallas hacia adelante: no se restauran */ }
  else { history.replaceState(INICIO, ''); irInicio(); }
});
