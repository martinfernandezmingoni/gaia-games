let filtroHist = 'todos';
let filtroJug = 'todos';
const POR_PAGINA = 10;

// Posiciones (índices) de quienes ganaron la partida, contando empates
function ganadores(p) {
  const t = p.jugadores.map((_, i) => total(p, i));
  const mejor = Math[p.gana === 'mas' ? 'max' : 'min'](...t);
  return t.map((x, i) => x === mejor ? i : -1).filter(i => i >= 0);
}

function selector(etiqueta, todos, opciones, valor, alCambiar) {
  const s = crear('select');
  s.setAttribute('aria-label', etiqueta);
  s.add(new Option(todos, 'todos'));
  opciones.forEach(o => s.add(new Option(o, o)));
  s.value = valor;
  s.onchange = () => alCambiar(s.value);
  return s;
}

function dibujarHistorial() {
  const zona = $('#historial');
  zona.replaceChildren(crear('button', 'Volver', 'ancho activo', volver), crear('h2', 'Historial'));
  if (!historial.length) {
    zona.append(crear('p', 'Todavía no hay partidas guardadas. Cuando termines una desde la pestaña Partida, va a aparecer acá.'));
    return;
  }

  const juegos = [...new Set(historial.map(p => p.juego))].sort((a, b) => a.localeCompare(b));
  const nombres = [...new Set(historial.flatMap(p => p.jugadores))].sort((a, b) => a.localeCompare(b));
  if (!juegos.includes(filtroHist)) filtroHist = 'todos';
  if (!nombres.includes(filtroJug)) filtroJug = 'todos';

  const filtros = crear('div', '', 'filtros');
  filtros.append(
    selector('Filtrar por juego', 'Todos los juegos', juegos, filtroHist, v => { filtroHist = v; dibujarHistorial(); }),
    selector('Filtrar por jugador', 'Todos los jugadores', nombres, filtroJug, v => { filtroJug = v; dibujarHistorial(); }),
  );

  const lista = historial.filter(p =>
    (filtroHist === 'todos' || p.juego === filtroHist) &&
    (filtroJug === 'todos' || p.jugadores.includes(filtroJug)));

  zona.append(filtros);
  if (!lista.length) {
    zona.append(crear('p', 'No hay partidas con ese filtro.'));
    return;
  }

  // ---- Cifras ----
  const veces = {};
  lista.forEach(p => veces[p.juego] = (veces[p.juego] ?? 0) + 1);
  const favorito = Object.entries(veces).sort((a, b) => b[1] - a[1])[0];
  let record = null;
  lista.filter(p => p.gana === 'mas').forEach(p => p.jugadores.forEach((n, i) => {
    const t = total(p, i);
    if (!record || t > record.t) record = { t, n };
  }));
  const cifras = [
    ['Partidas', lista.length],
    filtroHist === 'todos' ? ['Más jugado', `${favorito[0]} (${favorito[1]})`] : ['Última vez', lista[0].fecha],
    ['Récord', record ? `${record.t} · ${record.n}` : '—'],
  ];
  const caja = crear('div', '', 'cifras');
  cifras.forEach(([t, v]) => {
    const c = crear('div');
    c.append(crear('small', t), crear('strong', String(v)));
    caja.append(c);
  });

  // ---- Victorias por jugador ----
  const stats = {};
  lista.forEach(p => {
    const gan = ganadores(p);
    p.jugadores.forEach((n, i) => {
      stats[n] ??= { jugadas: 0, ganadas: 0 };
      stats[n].jugadas++;
      if (gan.includes(i)) stats[n].ganadas++;
    });
  });
  const ranking = Object.entries(stats).sort((a, b) =>
    b[1].ganadas - a[1].ganadas || b[1].ganadas / b[1].jugadas - a[1].ganadas / a[1].jugadas || b[1].jugadas - a[1].jugadas);
  const victorias = crear('div');
  ranking.forEach(([nombre, s]) => {
    const pct = Math.round(100 * s.ganadas / s.jugadas);
    const fila = crear('div', '', 'medidor');
    const relleno = crear('div');
    relleno.style.width = pct + '%';
    const fondo = crear('div', '', 'fondo');
    fondo.append(relleno);
    fila.append(crear('p', `${nombre}: ${s.ganadas} de ${s.jugadas} (${pct}%)`), fondo);
    victorias.append(fila);
  });

  // ---- Partidas, de a 10 ----
  const contenedor = crear('div');
  const pie = crear('div', '', 'pie-lista');
  let mostradas = 0;
  const cargar = () => {
    lista.slice(mostradas, mostradas + POR_PAGINA).forEach(p => contenedor.append(filaPartida(p)));
    mostradas = Math.min(lista.length, mostradas + POR_PAGINA);
    pie.replaceChildren(crear('p', `Mostrando ${mostradas} de ${lista.length}`));
    if (mostradas < lista.length) pie.append(crear('button', 'Ver más', 'ancho activo', cargar));
  };
  cargar();

  zona.append(crear('h2', 'Resumen'), caja, crear('h2', 'Victorias'), victorias, crear('h2', 'Partidas'), contenedor, pie);
}

// Puntos de cada jugador ronda por ronda. También la usa el tablero de las partidas compartidas
function tablaRondas(p, rondas = Math.max(1, ...p.puntos.map(x => x.r))) {
  const tabla = crear('table');
  const cabecera = tabla.insertRow();
  cabecera.append(crear('th', 'Ronda'), ...p.jugadores.map(n => crear('th', n)));
  for (let r = 1; r <= rondas; r++) {
    const f = tabla.insertRow();
    f.append(crear('td', String(r)));
    p.jugadores.forEach((_, i) => {
      const e = p.puntos.filter(x => x.j === i && x.r === r);
      f.append(crear('td', e.length ? String(e.reduce((s, x) => s + x.n, 0)) : '–'));
    });
  }
  const totales = tabla.insertRow();
  totales.append(crear('th', 'Total'), ...p.jugadores.map((_, i) => crear('th', String(total(p, i)))));
  const envoltorio = crear('div', '', 'tabla');
  envoltorio.append(tabla);
  return envoltorio;
}

// Una partida en una sola línea; al tocarla se despliega el detalle
function filaPartida(p) {
  const gan = ganadores(p);
  const t = p.jugadores.map((_, i) => total(p, i));
  const nombresGan = gan.map(i => p.jugadores[i]).join(' y ');
  const orden = p.jugadores.map((_, i) => i).sort((a, b) => p.gana === 'mas' ? t[b] - t[a] : t[a] - t[b]);

  const fila = crear('details', '', 'tarjeta-partida');
  fila.append(crear('summary', `${p.juego} · ${p.fecha} · 🏆 ${nombresGan} (${t[gan[0]]})`));

  orden.forEach(i => {
    const linea = crear('p', '', 'jug' + (gan.includes(i) ? ' gana' : ''));
    linea.append(crear('span', (gan.includes(i) ? '🏆 ' : '') + p.jugadores[i]), crear('strong', String(t[i])));
    fila.append(linea);
  });

  const detalle = crear('details');
  detalle.append(crear('summary', 'Ver por ronda'), tablaRondas(p));

  fila.append(detalle, crear('button', 'Borrar partida', 'chico', () => {
    if (!confirm('¿Borrar esta partida del historial?')) return;
    registrarBorrada(p.id);
    historial.splice(historial.indexOf(p), 1);
    guardar('gaia-historial', historial);
    dibujarHistorial();
  }));
  return fila;
}
