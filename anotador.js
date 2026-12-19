let partida = leer('gaia-partida', null);
let historial = leer('gaia-historial', []);
let jugador = 0;

// Crea un elemento con texto, clase y acción al tocarlo
function el(tag, texto = '', clase = '', accion) {
  const e = document.createElement(tag);
  e.textContent = texto;
  e.className = clase;
  if (accion) e.onclick = accion;
  return e;
}
const total = (p, i) => p.puntos.filter(x => x.j === i).reduce((s, x) => s + x.n, 0);

function sumar(n) {
  if (!n) return;
  partida.puntos.push({ j: jugador, r: partida.ronda, n });
  cambiar();
}
function cambiar() {
  guardar('gaia-partida', partida);
  anotador();
}

function anotador() {
  const zona = $('#anotador');
  zona.replaceChildren();
  partida ? enJuego(zona) : inicio(zona);
}

function inicio(zona) {
  const form = el('form', '', 'columna');
  form.innerHTML = `<h2>Nueva partida</h2>
    <label>Juego <select name="juego"></select></label>
    <div id="elegir"></div>
    <label>Invitados (nombres separados por coma) <input name="invitados" placeholder="Opcional"></label>
    <p class="aviso" id="falta"></p>
    <label>Gana <select name="gana"><option value="mas">quien más puntos hace</option><option value="menos">quien menos puntos hace</option></select></label>
    <label>Puntos para terminar (opcional) <input name="limite" type="number" min="1"></label>
    <button class="activo">Empezar partida</button>`;
  form.querySelector('#elegir').replaceWith(plegableAmigos());
  const f = form.elements;
  [...BASE, ...propios].sort((a, b) => a.localeCompare(b)).forEach(j => f.juego.add(new Option(j)));
  // Límites según las reglas de cada juego
  f.juego.onchange = () => f.limite.value = { 'Flip 7': 200, 'Catan': 10 }[f.juego.value] ?? '';
  f.juego.onchange();
  form.onsubmit = e => {
    e.preventDefault();
    const elegidos = [...form.querySelectorAll('input[name=amigo]:checked')].map(c => c.value);
    const invitados = f.invitados.value.split(',').map(n => n.trim()).filter(Boolean);
    const jugadores = [...new Set([...elegidos, ...invitados])];
    if (!jugadores.length) { form.querySelector('#falta').textContent = 'Elegí al menos un jugador.'; return; }
    partida = { juego: f.juego.value, jugadores, gana: f.gana.value, limite: Number(f.limite.value), ronda: 1, puntos: [] };
    jugador = 0;
    cambiar();
  };
  zona.append(form, el('h2', 'Historial'));
  if (!historial.length) zona.append(el('p', 'Tus partidas terminadas van a aparecer acá.'));
  historial.forEach(p => zona.append(el('p',
    `${p.fecha}, ${p.juego}. Ganó ${p.ganador}. ` + p.jugadores.map((n, i) => `${n}: ${total(p, i)}`).join(', '), 'ficha')));
}

function enJuego(zona) {
  zona.append(el('h2', `${partida.juego}, ronda ${partida.ronda}`));
  partida.jugadores.forEach((nombre, i) => {
    const t = total(partida, i);
    const ronda = partida.puntos.filter(x => x.j === i && x.r === partida.ronda).reduce((s, x) => s + x.n, 0);
    const llego = partida.limite && t >= partida.limite ? ' 🏆' : '';
    zona.append(el('button', `${nombre}: ${t} (ronda ${ronda})${llego}`, 'jugador' + (i === jugador ? ' activo' : ''),
      () => { jugador = i; anotador(); }));
  });

  const rueda = el('div', '0', 'rueda');
  rueda.setAttribute('aria-label', 'Rueda de puntos: girá a la derecha para sumar, a la izquierda para restar');
  girar(rueda);

  const fila = el('div', '', 'fila');
  const numero = el('input');
  numero.type = 'number';
  numero.min = 1;
  numero.placeholder = 'Puntos';
  const valor = () => Math.abs(Math.round(Number(numero.value)));
  fila.append(el('button', 'Restar', '', () => sumar(-valor())), numero, el('button', 'Sumar', '', () => sumar(valor())));

  zona.append(rueda, fila,
    el('button', 'Deshacer último', 'ancho', () => { partida.puntos.pop(); cambiar(); }),
    el('button', 'Siguiente ronda', 'ancho', () => { partida.ronda++; jugador = 0; cambiar(); }),
    el('button', 'Terminar y guardar', 'ancho activo', terminar),
    el('button', 'Descartar partida', 'ancho', () => {
      if (confirm('¿Descartar esta partida?')) { partida = null; cambiar(); }
    }));
}

// Cada 15 grados de giro es 1 punto. Se anota al soltar.
function girar(rueda) {
  let anterior = null, giro = 0;
  const angulo = e => {
    const c = rueda.getBoundingClientRect();
    return Math.atan2(e.clientY - c.top - c.height / 2, e.clientX - c.left - c.width / 2) * 180 / Math.PI;
  };
  rueda.onpointerdown = e => { rueda.setPointerCapture(e.pointerId); anterior = angulo(e); giro = 0; };
  rueda.onpointermove = e => {
    if (anterior === null) return;
    const actual = angulo(e);
    giro += ((actual - anterior + 540) % 360) - 180;
    anterior = actual;
    const n = Math.round(giro / 15);
    rueda.textContent = n > 0 ? `+${n}` : n;
    rueda.style.setProperty('--giro', `${giro}deg`);
  };
  rueda.onpointerup = () => { anterior = null; sumar(Math.round(giro / 15)); };
  rueda.onpointercancel = () => { anterior = null; anotador(); };
}

function terminar() {
  const totales = partida.jugadores.map((_, i) => total(partida, i));
  const mejor = Math[partida.gana === 'mas' ? 'max' : 'min'](...totales);
  const ganador = partida.jugadores.filter((_, i) => totales[i] === mejor).join(' y ');
  if (!confirm(`Gana ${ganador} con ${mejor}. ¿Guardar la partida?`)) return;
  historial.unshift({ ...partida, ganador, fecha: new Date().toLocaleDateString('es-AR') });
  guardar('gaia-historial', historial);
  partida = null;
  cambiar();
}
