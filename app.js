// Juegos que vienen cargados. Podés sumar más a esta lista.
const BASE = ['Catan','Flip 7','Carcassonne','Ticket to Ride','Dixit','Azul','Splendor','7 Wonders','Pandemic','Uno','TEG','Truco','Exploding Kittens','Virus!','Código Secreto','Burako'];

// Lo que se guarda en el celular
function leer(clave, inicial) {
  try { return JSON.parse(localStorage.getItem(clave)) ?? inicial; }
  catch { return inicial; }
}
const guardar = (clave, valor) => localStorage.setItem(clave, JSON.stringify(valor));

let propios = leer('gaia-propios', []);
let marcas = leer('gaia-marcas', {});   // { "Catan": { tengo: true } }
let filtro = 'todos';
const $ = s => document.querySelector(s);

function dibujar() {
  const texto = $('#buscar').value.toLowerCase();
  const juegos = [...BASE, ...propios]
    .filter(j => j.toLowerCase().includes(texto))
    .filter(j => filtro === 'todos' || marcas[j]?.[filtro])
    .sort((a, b) => a.localeCompare(b));

  $('#lista').replaceChildren(...juegos.map(juego => {
    const li = document.createElement('li');
    const titulo = document.createElement('h2');
    titulo.textContent = juego;
    const botones = document.createElement('div');
    for (const [tipo, etiqueta] of [['tengo', 'Lo tengo'], ['quiero', 'Lo quiero']]) {
      const b = document.createElement('button');
      const activo = !!marcas[juego]?.[tipo];
      b.textContent = etiqueta;
      b.className = activo ? tipo : '';
      b.setAttribute('aria-pressed', activo);
      b.onclick = () => {
        // Un juego no puede estar en las dos listas a la vez
        marcas[juego] = activo ? {} : { [tipo]: true };
        guardar('gaia-marcas', marcas);
        dibujar();
      };
      botones.append(b);
    }
    li.append(titulo, botones);
    return li;
  }));

  if (!juegos.length) {
    $('#lista').innerHTML = '<li class="vacio">No hay juegos acá todavía. Probá en «Todos» o agregá uno abajo.</li>';
  }
}

$('#buscar').oninput = dibujar;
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
