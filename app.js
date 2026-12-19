// Juegos que vienen cargados. Podés sumar más a esta lista.
const BASE = ['Catan','Flip 7','Carcassonne','Ticket to Ride','Dixit','Azul','Splendor','7 Wonders','Pandemic','Uno','TEG','Truco','Exploding Kittens','Virus!','Código Secreto','Burako'];
const API = 'https://gaia-bgg.martinlynsa.workers.dev';

// Lo que se guarda en el celular
function leer(clave, inicial) {
  try { return JSON.parse(localStorage.getItem(clave)) ?? inicial; }
  catch { return inicial; }
}
const guardar = (clave, valor) => localStorage.setItem(clave, JSON.stringify(valor));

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
  const r = await fetch(API + ruta);
  if (!r.ok) throw new Error('BGG respondió ' + r.status);
  return new DOMParser().parseFromString(await r.text(), 'text/xml');
}

async function buscarBGG(texto) {
  const xml = await pedir('/buscar?q=' + encodeURIComponent(texto));
  const t = texto.toLowerCase();
  const puntaje = n => n.toLowerCase() === t ? 0 : n.toLowerCase().startsWith(t) ? 1 : 2;
  return [...xml.querySelectorAll('item')]
    .map(i => ({
      id: i.getAttribute('id'),
      nombre: i.querySelector('name[type=primary]')?.getAttribute('value'),
      anio: i.querySelector('yearpublished')?.getAttribute('value'),
    }))
    .filter(x => x.nombre)
    .sort((a, b) => puntaje(a.nombre) - puntaje(b.nombre))
    .slice(0, 15);
}

async function traerJuego(id) {
  const item = (await pedir('/juego?id=' + id)).querySelector('item');
  const v = s => item.querySelector(s)?.getAttribute('value');
  const html = item.querySelector('description')?.textContent ?? '';
  return {
    id,
    img: item.querySelector('thumbnail')?.textContent.trim() ?? '',
    desc: new DOMParser().parseFromString(html, 'text/html').documentElement.textContent.trim(),
    min: v('minplayers'), max: v('maxplayers'), tiempo: v('playingtime'), anio: v('yearpublished'),
  };
}

function aviso(texto) { $('#bgg').replaceChildren(crear('p', texto, 'aviso')); }

async function mostrarResultados(texto) {
  aviso('Buscando en BoardGameGeek…');
  try {
    const lista = await buscarBGG(texto);
    if (!lista.length) return aviso('BGG no encontró nada con ese nombre.');
    const ul = crear('ul');
    lista.forEach(r => ul.append(crear('li', '', 'resultado')));
    ul.querySelectorAll('li').forEach((li, i) => {
      const r = lista[i];
      li.append(crear('span', `${r.nombre} (${r.anio ?? '?'})`), crear('button', 'Agregar', 'activo', () => agregarBGG(r)));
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

// Para los juegos que ya estaban cargados: busca el nombre exacto en BGG
async function completar(juego, boton) {
  boton.textContent = 'Buscando…';
  try {
    const lista = await buscarBGG(juego);
    const r = lista.find(x => x.nombre.toLowerCase() === juego.toLowerCase()) ?? lista[0];
    if (!r) throw new Error();
    datos[juego] = await traerJuego(r.id);
    guardar('gaia-datos', datos);
    dibujar();
  } catch { boton.textContent = 'No se pudo, reintentar'; }
}

// ---- Pantalla ----
function ficha(juego) {
  const d = datos[juego];
  if (!d) return crear('button', 'Traer datos de BGG', 'chico', e => completar(juego, e.target));
  const caja = crear('div', '', 'datos');
  const jug = d.min === d.max ? d.min : `${d.min}-${d.max}`;
  const texto = crear('p', `${jug} jugadores · ${d.tiempo} min · ${d.anio}`);
  if (d.img) {
    const img = crear('img');
    img.src = d.img; img.alt = ''; img.loading = 'lazy';
    caja.append(img);
  }
  const mas = crear('details');
  mas.append(crear('summary', 'Descripción'), crear('p', d.desc));
  const texto2 = crear('div');
  texto2.append(texto, mas);
  caja.append(texto2);
  return caja;
}

function dibujar() {
  const texto = $('#buscar').value.toLowerCase();
  const juegos = [...BASE, ...propios]
    .filter(j => j.toLowerCase().includes(texto))
    .filter(j => filtro === 'todos' || marcas[j]?.[filtro])
    .sort((a, b) => a.localeCompare(b));

  const tarjetas = juegos.map(juego => {
    const li = crear('li');
    const botones = crear('div');
    for (const [tipo, etiqueta] of [['tengo', 'Lo tengo'], ['quiero', 'Lo quiero']]) {
      const activo = !!marcas[juego]?.[tipo];
      const b = crear('button', etiqueta, activo ? tipo : '', () => {
        // Un juego no puede estar en las dos listas a la vez
        marcas[juego] = activo ? {} : { [tipo]: true };
        guardar('gaia-marcas', marcas);
        dibujar();
      });
      b.setAttribute('aria-pressed', activo);
      botones.append(b);
    }
    const hayAyuda = typeof AYUDAS !== 'undefined' && AYUDAS[juego];
    li.append(crear('h2', juego), ficha(juego), hayAyuda ? crear('button', 'Ayuda memoria', 'chico', () => abrirAyuda(juego)) : '', crear('button', 'Reglas y ayuda memoria', 'chico', () => abrirReglas(juego)), botones);
    return li;
  });
  $('#lista').replaceChildren(...tarjetas);

  if (!juegos.length) {
    $('#lista').append(crear('li', 'No hay juegos acá todavía. Probá en «Todos» o buscalo en BGG.', 'vacio'));
  }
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
};

dibujar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
