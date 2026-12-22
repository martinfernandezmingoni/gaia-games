let filtroHist = 'todos';

// Posiciones (índices) de quienes ganaron la partida, contando empates
function ganadores(p) {
  const t = p.jugadores.map((_, i) => total(p, i));
  const mejor = Math[p.gana === 'mas' ? 'max' : 'min'](...t);
  return t.map((x, i) => x === mejor ? i : -1).filter(i => i >= 0);
}

function dibujarHistorial() {
  const zona = $('#historial');
  zona.replaceChildren();
  if (!historial.length) {
    zona.append(crear('h2', 'Historial'), crear('p', 'Todavía no hay partidas guardadas. Cuando termines una desde la pestaña Partida, va a aparecer acá.'));
    return;
  }

  const juegos = [...new Set(historial.map(p => p.juego))].sort((a, b) => a.localeCompare(b));
  if (!juegos.includes(filtroHist)) filtroHist = 'todos';
  const selector = crear('select');
  selector.setAttribute('aria-label', 'Filtrar por juego');
  selector.add(new Option('Todos los juegos', 'todos'));
  juegos.forEach(j => selector.add(new Option(j, j)));
  selector.value = filtroHist;
  selector.onchange = () => { filtroHist = selector.value; dibujarHistorial(); };

  const lista = historial.filter(p => filtroHist === 'todos' || p.juego === filtroHist);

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

  zona.append(selector, crear('h2', 'Resumen'), caja, crear('h2', 'Victorias'), victorias, crear('h2', 'Partidas'));
  lista.forEach(p => zona.append(tarjetaPartida(p)));
}

function tarjetaPartida(p) {
  const gan = ganadores(p);
  const t = p.jugadores.map((_, i) => total(p, i));
  const orden = p.jugadores.map((_, i) => i).sort((a, b) => p.gana === 'mas' ? t[b] - t[a] : t[a] - t[b]);

  const art = crear('article', '', 'tarjeta-partida');
  const cab = crear('h3', p.juego);
  cab.append(crear('span', p.fecha));
  art.append(cab);
  orden.forEach(i => {
    const fila = crear('p', '', 'jug' + (gan.includes(i) ? ' gana' : ''));
    fila.append(crear('span', (gan.includes(i) ? '🏆 ' : '') + p.jugadores[i]), crear('strong', String(t[i])));
    art.append(fila);
  });

  // Detalle por ronda
  const rondas = Math.max(1, ...p.puntos.map(x => x.r));
  const tabla = crear('table');
  const cabecera = tabla.insertRow();
  cabecera.append(crear('th', 'Ronda'), ...p.jugadores.map(n => crear('th', n)));
  for (let r = 1; r <= rondas; r++) {
    const fila = tabla.insertRow();
    fila.append(crear('td', String(r)));
    p.jugadores.forEach((_, i) => {
      const e = p.puntos.filter(x => x.j === i && x.r === r);
      fila.append(crear('td', e.length ? String(e.reduce((s, x) => s + x.n, 0)) : '–'));
    });
  }
  const pie = tabla.insertRow();
  pie.append(crear('th', 'Total'), ...t.map(x => crear('th', String(x))));
  const envoltorio = crear('div', '', 'tabla');
  envoltorio.append(tabla);
  const detalle = crear('details');
  detalle.append(crear('summary', 'Ver por ronda'), envoltorio);

  art.append(detalle, crear('button', 'Borrar partida', 'chico', () => {
    if (!confirm('¿Borrar esta partida del historial?')) return;
    historial.splice(historial.indexOf(p), 1);
    guardar('gaia-historial', historial);
    dibujarHistorial();
  }));
  return art;
}
