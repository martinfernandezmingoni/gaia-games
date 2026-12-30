// Pestaña Perfil: mi cuenta, mi nombre, el respaldo y la entrada a Historial y Amigos,
// que se abren como pantallas propias (irA los apila, así "atrás" vuelve acá).
function dibujarPerfil() {
  const mio = crear('input');
  mio.placeholder = 'Tu nombre en las partidas';
  mio.setAttribute('aria-label', 'Tu nombre en las partidas');
  mio.value = yo;
  mio.oninput = () => { yo = mio.value.trim(); guardar('gaia-yo', yo); };

  const aAmigos = crear('button', '', 'ancho', () => irA('amigos'));
  aAmigos.id = 'ir-amigos';
  $('#perfil').replaceChildren(
    crear('button', 'Historial y estadísticas', 'ancho', () => irA('historial')), aAmigos,
    seccionCuenta(), crear('h2', 'Mi nombre'), mio, seccionRespaldo());
  avisarSolicitudes();
}

// Cuántas solicitudes de amistad esperan respuesta, en la pestaña y en el botón
function avisarSolicitudes() {
  const n = amistades.filter(a => a.estado === 'pendiente' && !a.enviada).length;
  const cuenta = n ? ` (${n})` : '';
  $('[data-pantalla="perfil"]').textContent = 'Perfil' + cuenta;
  const boton = $('#ir-amigos');
  if (boton) boton.textContent = 'Amigos' + cuenta;
}
