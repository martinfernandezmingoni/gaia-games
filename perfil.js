// Pestaña Perfil: la entrada a Mis datos, Mi ludoteca, Mis partidas y Mis amigos.
// Cada una es una pantalla propia (irA las apila, así "atrás" vuelve acá).
// Mis partidas está en estadisticas.js y Mis amigos en amigos.js.
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const juegosMarcados = tipo => [...BASE, ...propios].filter(j => marcas[j]?.[tipo]).sort((a, b) => a.localeCompare(b));
const cabeceraPerfil = titulo => [crear('button', 'Volver', 'ancho activo', volver), crear('h2', titulo)];

function dibujarPerfil() {
  const entrada = (titulo, detalle, pantalla) => {
    const b = crear('button', '', 'ancho entrada', () => irA(pantalla));
    b.append(crear('strong', titulo), crear('small', detalle));
    return b;
  };
  const aAmigos = entrada('Mis amigos', '', 'amigos');
  aAmigos.id = 'ir-amigos';
  $('#perfil').replaceChildren(
    entrada('Mis datos', 'Cuenta, nombre y respaldo', 'mis-datos'),
    entrada('Mi ludoteca', `Lo tengo: ${juegosMarcados('tengo').length} · Lo quiero: ${juegosMarcados('quiero').length}`, 'mi-ludoteca'),
    entrada('Mis partidas', cuantos(historial.length, 'partida guardada', 'partidas guardadas'), 'historial'),
    aAmigos);
  avisarSolicitudes();
}

// Cuántas solicitudes de amistad esperan respuesta, en la pestaña y en la entrada a Mis amigos
function avisarSolicitudes() {
  const n = amistades.filter(a => a.estado === 'pendiente' && !a.enviada).length;
  $('[data-pantalla="perfil"]').textContent = 'Perfil' + (n ? ` (${n})` : '');
  const detalle = $('#ir-amigos small');
  if (!detalle) return;
  const total = amigos.length + leer('gaia-amigos-cuenta', []).length;
  detalle.textContent = cuantos(total, 'amigo', 'amigos') + (n ? ` · ${cuantos(n, 'solicitud', 'solicitudes')} por responder` : '');
}

// ---- Mis datos: cuenta, nombre y respaldo ----
function dibujarMisDatos() {
  const mio = crear('input');
  mio.placeholder = 'Tu nombre en las partidas';
  mio.setAttribute('aria-label', 'Tu nombre en las partidas');
  mio.value = yo;
  mio.oninput = () => { yo = mio.value.trim(); guardar('gaia-yo', yo); };
  $('#mis-datos').replaceChildren(...cabeceraPerfil('Mis datos'),
    seccionCuenta(), crear('h2', 'Mi nombre'), mio, seccionRespaldo());
}

// ---- Mi ludoteca: los juegos marcados. dibujar() (app.js) la actualiza cuando cambian las marcas o los datos ----
let filtroMio = 'tengo';
function dibujarMiLudoteca() {
  const filtros = crear('div', '', 'filtros');
  for (const [tipo, etiqueta] of [['tengo', 'Lo tengo'], ['quiero', 'Lo quiero']]) {
    const b = crear('button', `${etiqueta} (${juegosMarcados(tipo).length})`, filtroMio === tipo ? 'activo' : '',
      () => { filtroMio = tipo; dibujarMiLudoteca(); });
    b.setAttribute('aria-pressed', filtroMio === tipo);
    filtros.append(b);
  }
  const juegos = juegosMarcados(filtroMio);
  const lista = crear('ul');
  lista.append(...juegos.map(filaJuego));
  if (!juegos.length) {
    lista.append(crear('li', `Todavía no marcaste ningún juego como «${filtroMio === 'tengo' ? 'Tengo' : 'Quiero'}». Hacelo desde la pestaña Ludoteca.`, 'vacio'));
  }
  $('#mi-ludoteca').replaceChildren(...cabeceraPerfil('Mi ludoteca'), filtros, lista);
}
