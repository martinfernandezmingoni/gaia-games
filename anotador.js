let partida = leer('gaia-partida', null);
let historial = leer('gaia-historial', []);
let jugador = 0;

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
  const form = crear('form', '', 'columna');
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
  cargarJuegos(f);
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
  zona.append(form, seccionCompartidas());
}

// Llena la lista de juegos y propone el límite según las reglas de cada uno
function cargarJuegos(f) {
  [...BASE, ...propios].sort((a, b) => a.localeCompare(b)).forEach(j => f.juego.add(new Option(j)));
  f.juego.onchange = () => f.limite.value = { 'Flip 7': 200, 'Catan': 10 }[f.juego.value] ?? '';
  f.juego.onchange();
}

function enJuego(zona) {
  zona.append(crear('h2', `${partida.juego}, ronda ${partida.ronda}`));
  partida.jugadores.forEach((nombre, i) => {
    const t = total(partida, i);
    const ronda = partida.puntos.filter(x => x.j === i && x.r === partida.ronda).reduce((s, x) => s + x.n, 0);
    const llego = partida.limite && t >= partida.limite ? ' 🏆' : '';
    zona.append(crear('button', `${nombre}: ${t} (ronda ${ronda})${llego}`, 'jugador' + (i === jugador ? ' activo' : ''),
      () => { jugador = i; anotador(); }));
  });

  zona.append(controlesPuntos(sumar),
    crear('button', 'Deshacer último', 'ancho', () => { partida.puntos.pop(); cambiar(); }),
    crear('button', 'Siguiente ronda', 'ancho', () => { partida.ronda++; jugador = 0; cambiar(); }),
    crear('button', 'Terminar y guardar', 'ancho activo', terminar),
    crear('button', 'Descartar partida', 'ancho', () => {
      if (confirm('¿Descartar esta partida?')) { partida = null; cambiar(); }
    }));
}

// La rueda y el campo Sumar/Restar. También los usa el tablero de las partidas compartidas.
// alSumar(n) recibe los puntos; si devuelve false, el número queda en el campo para corregirlo.
function controlesPuntos(alSumar) {
  const rueda = crear('div', '0', 'rueda');
  rueda.setAttribute('aria-label', 'Rueda de puntos: girá a la derecha para sumar, a la izquierda para restar');
  girar(rueda, alSumar);

  const fila = crear('div', '', 'fila');
  const numero = crear('input');
  numero.type = 'number';
  numero.min = 1;
  numero.placeholder = 'Puntos';
  numero.setAttribute('aria-label', 'Puntos');
  const anotar = signo => {
    if (alSumar(signo * Math.abs(Math.round(Number(numero.value)))) !== false) numero.value = '';
  };
  fila.append(crear('button', 'Restar', '', () => anotar(-1)), numero, crear('button', 'Sumar', '', () => anotar(1)));

  const caja = crear('div');
  caja.append(rueda, fila);
  return caja;
}

// Cada 15 grados de giro es 1 punto. Se anota al soltar.
function girar(rueda, alSoltar) {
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
  const soltar = () => { anterior = null; rueda.textContent = '0'; rueda.style.removeProperty('--giro'); };
  rueda.onpointerup = () => {
    if (anterior === null) return;
    soltar();
    alSoltar(Math.round(giro / 15));
  };
  rueda.onpointercancel = soltar;
}

function terminar() {
  const totales = partida.jugadores.map((_, i) => total(partida, i));
  const mejor = Math[partida.gana === 'mas' ? 'max' : 'min'](...totales);
  const ganador = partida.jugadores.filter((_, i) => totales[i] === mejor).join(' y ');
  if (!confirm(`Gana ${ganador} con ${mejor}. ¿Guardar la partida?`)) return;
  historial.unshift({ ...partida, ganador, fecha: new Date().toLocaleDateString('es-AR'), id: crypto.randomUUID(), creada: Date.now() });
  guardar('gaia-historial', historial);
  partida = null;
  guardar('gaia-partida', null);
  irA('historial');
}
