// Juegos que vienen cargados. Podés sumar más a esta lista.
const BASE = ['Catan','Flip 7','Carcassonne','Ticket to Ride','Dixit','Azul','Splendor','7 Wonders','Pandemic','Uno','TEG','Truco','Exploding Kittens','Virus!','Código Secreto','Burako'];
const API = 'https://gaia-bgg.martinlynsa.workers.dev';

// Lo que se guarda en el celular
function leer(clave, inicial) {
  try { return JSON.parse(localStorage.getItem(clave)) ?? inicial; }
  catch { return inicial; }
}
const guardar = (clave, valor) => {
  localStorage.setItem(clave, JSON.stringify(valor));
  if (typeof avisarCambio === 'function') avisarCambio(clave);   // sync.js
};

let propios = leer('gaia-propios', []);
let marcas = leer('gaia-marcas', {});   // { "Catan": { tengo: true } }
let datos = leer('gaia-datos', {});     // datos de BGG por juego
let filtro = 'todos';
const $ = s => document.querySelector(s);

function crear(tag, texto = '', clase = '', accion) {
  const e = document.createElement(tag);
  e.textContent = texto;
  e.className = clase;
  if (accion) e.onclick = accion;
  return e;
}

// ---- BoardGameGeek, a través de nuestro servidor intermedio ----
async function pedir(ruta) {
  for (let intento = 0; intento < 4; intento++) {
    const r = await fetch(API + ruta);
    if (r.status === 202) { await new Promise(ok => setTimeout(ok, 2000)); continue; }   // BGG pide esperar
    if (!r.ok) throw Object.assign(new Error('el servidor respondió ' + r.status), { estado: r.status });
    const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
    if (xml.querySelector('parsererror')) throw new Error('respuesta ilegible');
    return xml;
  }
  throw new Error('BGG está ocupado, probá en un rato');
}

async function buscarBGG(texto, alternos = false) {
  const xml = await pedir('/buscar?q=' + encodeURIComponent(texto));
  const t = texto.toLowerCase();
  const puntaje = n => n.toLowerCase() === t ? 0 : n.toLowerCase().startsWith(t) ? 1 : 2;
  return [...xml.querySelectorAll('item')]
    .map(i => ({
      id: i.getAttribute('id'),
      nombre: i.querySelector(alternos ? 'name' : 'name[type=primary]')?.getAttribute('value'),
      anio: i.querySelector('yearpublished')?.getAttribute('value'),
    }))
    .filter(x => x.nombre)
    .sort((a, b) => puntaje(a.nombre) - puntaje(b.nombre))
    .slice(0, 15);
}

const VERSION_DATOS = 2;   // sube cuando la ficha necesita datos nuevos: se vuelven a pedir una vez

function leerItem(item) {
  const v = s => item.querySelector(s)?.getAttribute('value');
  const numero = s => { const x = parseFloat(v(s)); return isNaN(x) || x === 0 ? null : x; };
  const rank = item.querySelector('statistics ratings ranks rank[name=boardgame]')?.getAttribute('value');
  const html = item.querySelector('description')?.textContent ?? '';
  return {
    v: VERSION_DATOS, id: item.getAttribute('id'),
    nombre: item.querySelector('name[type=primary]')?.getAttribute('value'),
    img: item.querySelector('thumbnail')?.textContent.trim() ?? '',
    foto: item.querySelector('image')?.textContent.trim() ?? '',
    desc: new DOMParser().parseFromString(html, 'text/html').documentElement.textContent.trim(),
    min: v('minplayers'), max: v('maxplayers'), tiempo: v('playingtime'), tmin: v('minplaytime'), tmax: v('maxplaytime'),
    edad: numero('minage'), anio: v('yearpublished'),
    nota: numero('statistics ratings average'), votos: numero('statistics ratings usersrated'),
    peso: numero('statistics ratings averageweight'), rank: /^\d+$/.test(rank ?? '') ? Number(rank) : null,
  };
}

async function traerJuego(id) {
  const item = (await pedir('/juego?id=' + id)).querySelector('item');
  if (!item) throw new Error('BGG no devolvió datos de ese juego');
  return leerItem(item);
}

// Hasta 20 juegos en un solo pedido, para no saturar a BGG
async function traerJuegos(ids) {
  if (ids.length === 1) return [await traerJuego(ids[0])];
  try {
    return [...(await pedir('/juego?ids=' + ids.join(','))).querySelectorAll('item')].map(leerItem);
  } catch (e) {
    if (e.estado !== 400) throw e;
    const lista = [];   // Worker viejo, que no acepta varios: se pide de a uno, despacio
    for (const id of ids) { lista.push(await traerJuego(id)); await esperar(PAUSA_BGG); }
    return lista;
  }
}

function aviso(texto) { $('#bgg').replaceChildren(crear('p', texto, 'aviso')); }

async function mostrarResultados(texto, vincularA) {
  aviso('Buscando en BoardGameGeek…');
  try {
    const lista = await buscarBGG(texto);
    if (!lista.length) return aviso('BGG no encontró nada con ese nombre.');
    const ul = crear('ul');
    lista.forEach(r => ul.append(crear('li', '', 'resultado')));
    ul.querySelectorAll('li').forEach((li, i) => {
      const r = lista[i];
      li.append(crear('span', `${r.nombre} (${r.anio ?? '?'})`), crear('button', vincularA ? 'Elegir' : 'Agregar', 'activo', () => vincularA ? vincular(vincularA, r) : agregarBGG(r)));
    });
    $('#bgg').replaceChildren(ul, crear('button', 'Cerrar', '', () => $('#bgg').replaceChildren()));
  } catch { aviso('No se pudo conectar con BGG. Revisá tu conexión.'); }
}

async function agregarBGG(r) {
  aviso('Trayendo datos…');
  try {
    datos[r.nombre] = await traerJuego(r.id);
    if (![...BASE, ...propios].includes(r.nombre)) propios.push(r.nombre);
    guardar('gaia-propios', propios);
    guardar('gaia-datos', datos);
    $('#bgg').replaceChildren();
    dibujar();
  } catch { aviso('No se pudieron traer los datos. Probá de nuevo.'); }
}

// ---- Carga automática de datos: se hace sola, de a un juego, en segundo plano ----
const PAUSA_BGG = 3000;   // BGG pide no hacer muchos pedidos juntos
const estadoBGG = crear('p', '', 'aviso');
let sinBGG = leer('gaia-sin-bgg', []);   // juegos que BGG no encontró con ese nombre exacto
let cargandoBGG = false;
let fallaBGG = false;
let esperaBGG = 60000;   // si BGG pide ir más despacio, se espera y se duplica cada vez
let reintentoBGG = null;
const esperar = ms => new Promise(ok => setTimeout(ok, ms));

// Números de BGG de los juegos que vienen cargados, para no tener que buscarlos.
// Se verifica que el nombre coincida antes de aceptarlos.
const PISTAS = { 'Catan': 13, 'Carcassonne': 822, 'Ticket to Ride': 9209, 'Dixit': 39856, 'Azul': 230802, 'Splendor': 148228,
  '7 Wonders': 68448, 'Pandemic': 30549, 'Uno': 2223, 'Exploding Kittens': 172225, 'Código Secreto': 178900 };
const ALIAS = { 'Código Secreto': ['codenames'] };
const nombreCoincide = (juego, nombre) => [juego.toLowerCase(), ...(ALIAS[juego] ?? [])].includes((nombre ?? '').toLowerCase());

async function traerPendientes() {
  if (cargandoBGG || !navigator.onLine) return;
  clearTimeout(reintentoBGG);
  const pendientes = [...BASE, ...propios].filter(j => (!datos[j] || datos[j].v !== VERSION_DATOS) && !sinBGG.includes(j));
  if (!pendientes.length) { estadoBGG.replaceChildren(); return; }
  cargandoBGG = true;
  fallaBGG = false;
  let hechos = 0;
  const avance = () => { estadoBGG.textContent = `Trayendo datos de BGG… (${Math.min(hechos + 1, pendientes.length)} de ${pendientes.length})`; };
  try {
    avance();
    const aBuscar = [];   // los que no tienen número conocido
    const conId = [];
    pendientes.forEach(j => { const id = datos[j]?.id ?? PISTAS[j]; id ? conId.push([j, String(id)]) : aBuscar.push(j); });

    // 1) Los que ya tienen número: hasta 20 por pedido
    for (let i = 0; i < conId.length; i += 20) {
      const lote = conId.slice(i, i + 20);
      const items = await traerJuegos(lote.map(([, id]) => id));
      for (const [juego, id] of lote) {
        const item = items.find(x => x.id === id);
        if (item && (datos[juego]?.id || nombreCoincide(juego, item.nombre))) datos[juego] = item;
        else aBuscar.push(juego);   // el número no era el correcto: se busca por nombre
        hechos++;
      }
      guardar('gaia-datos', datos);
      dibujar();
      avance();
      await esperar(PAUSA_BGG);
    }
    // 2) Los demás: se buscan por nombre, de a uno
    for (const juego of aBuscar) {
      const lista = await buscarBGG(juego, true);
      const id = lista.filter(r => r.nombre.toLowerCase() === juego.toLowerCase()).sort((a, b) => a.id - b.id)[0]?.id;
      if (id) {
        datos[juego] = await traerJuego(id);
        guardar('gaia-datos', datos);
      } else {
        sinBGG.push(juego);
        guardar('gaia-sin-bgg', sinBGG);
      }
      hechos++;
      dibujar();
      avance();
      await esperar(PAUSA_BGG);
    }
    estadoBGG.replaceChildren();
    esperaBGG = 60000;
  } catch (e) {
    fallaBGG = true;
    if (e.estado === 429 || e.estado === 503) {
      // BGG pidió ir más despacio: se espera y se reintenta sola, sin insistir
      estadoBGG.textContent = `BGG pidió ir más despacio. Se reintenta solo en ${Math.max(1, Math.round(esperaBGG / 60000))} min.`;
      reintentoBGG = setTimeout(traerPendientes, esperaBGG);
      esperaBGG = Math.min(esperaBGG * 2, 600000);
    } else {
      estadoBGG.replaceChildren(
        crear('span', `No se pudo traer los datos de BGG (${e.message ?? e}). `),
        crear('button', 'Reintentar', 'chico', () => { estadoBGG.replaceChildren(); traerPendientes(); }));
    }
    dibujar();
  } finally {
    cargandoBGG = false;
  }
}

// Para un juego que BGG no encontró con su nombre: se elige a mano de una lista
function elegirBGG(juego) {
  mostrarResultados(juego, juego);
  $('#bgg').scrollIntoView({ behavior: 'smooth' });
}

async function vincular(juego, r) {
  aviso('Trayendo datos…');
  try {
    datos[juego] = await traerJuego(r.id);
    sinBGG = sinBGG.filter(j => j !== juego);
    guardar('gaia-datos', datos);
    guardar('gaia-sin-bgg', sinBGG);
    $('#bgg').replaceChildren();
    dibujar();
  } catch (e) { aviso('No se pudieron traer los datos: ' + (e.message ?? e)); }
}

// ---- Pantalla ----
function alternarEstado(juego, tipo) {
  const activo = !!marcas[juego]?.[tipo];
  // Un juego no puede estar en las dos listas a la vez
  marcas[juego] = activo ? {} : { [tipo]: true };
  guardar('gaia-marcas', marcas);
}

function textoCorto(juego) {
  const d = datos[juego];
  if (!d) return sinBGG.includes(juego) ? 'Sin datos de BGG' : (navigator.onLine && !fallaBGG ? 'Buscando datos…' : 'Sin datos todavía');
  return `${d.min && d.max ? (d.min === d.max ? d.min : d.min + '-' + d.max) : '?'} jug · ${d.tiempo ?? '?'} min`;
}

function filaJuego(juego) {
  const d = datos[juego];
  const li = crear('li', '', 'fila-juego');
  const abrir = crear('button', '', 'abrir', () => irAFicha(juego));
  abrir.setAttribute('aria-label', `Ver ${juego}`);
  let mini;
  if (d?.img) { mini = crear('img', '', 'miniatura'); mini.src = d.img; mini.alt = ''; mini.loading = 'lazy'; }
  else mini = crear('span', juego.slice(0, 1).toUpperCase(), 'miniatura vacia');
  const info = crear('span', '', 'info');
  info.append(crear('strong', juego, 'nombre'), crear('small', textoCorto(juego)));
  abrir.append(mini, info);

  const estados = crear('div', '', 'estados');
  for (const [tipo, etiqueta] of [['tengo', 'Tengo'], ['quiero', 'Quiero']]) {
    const activo = !!marcas[juego]?.[tipo];
    const b = crear('button', etiqueta, activo ? tipo : '', () => { alternarEstado(juego, tipo); dibujar(); });
    b.setAttribute('aria-pressed', activo);
    estados.append(b);
  }
  li.append(abrir, estados);
  return li;
}

function dibujar() {
  const texto = $('#buscar').value.toLowerCase();
  const juegos = [...BASE, ...propios]
    .filter(j => j.toLowerCase().includes(texto))
    .filter(j => filtro === 'todos' || marcas[j]?.[filtro])
    .sort((a, b) => a.localeCompare(b));

  $('#lista').replaceChildren(...juegos.map(filaJuego));
  if (!juegos.length) {
    $('#lista').append(crear('li', 'No hay juegos acá todavía. Probá en «Todos» o buscalo en BGG.', 'vacio'));
  }
  if (!$('#mi-ludoteca').hidden) dibujarMiLudoteca();   // perfil.js
}

$('#buscar').oninput = dibujar;
$('#buscar-bgg').onclick = () => {
  const t = $('#buscar').value.trim();
  t.length >= 2 ? mostrarResultados(t) : aviso('Escribí al menos 2 letras del juego en el buscador.');
};
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  filtro = b.dataset.filtro;
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('activo', x === b));
  dibujar();
});
$('#nuevo').onsubmit = e => {
  e.preventDefault();
  const nombre = $('#nombre').value.trim();
  const existe = [...BASE, ...propios].some(j => j.toLowerCase() === nombre.toLowerCase());
  if (nombre && !existe) {
    propios.push(nombre);
    guardar('gaia-propios', propios);
  }
  e.target.reset();
  dibujar();
  traerPendientes();
};

dibujar();
$('#lista').before(estadoBGG);
window.addEventListener('online', traerPendientes);
traerPendientes();
const VERSION_APP = 29;   // se muestra abajo de todo, para saber qué versión tenés
$('footer').append(crear('p', 'Versión ' + VERSION_APP, 'aviso'));
if ('serviceWorker' in navigator) {
  const teniaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js');
  // Si hay una versión nueva, se recarga una vez para usarla
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (teniaControlador) location.reload(); });
}
