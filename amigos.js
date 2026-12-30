let amigos = leer('gaia-amigos', []);   // ["Ana", "Leo"]
let yo = leer('gaia-yo', '');           // mi nombre

// ---- Navegación entre las tres pantallas ----
function mostrarTab(pantalla) {
  if (typeof cerrarTablero === 'function') cerrarTablero();   // tablero.js: deja de escuchar la partida
  $('main').hidden = pantalla !== 'ludoteca';
  $('#anotador').hidden = pantalla !== 'partida';
  $('#amigos').hidden = pantalla !== 'amigos';
  $('#historial').hidden = pantalla !== 'historial';
  document.querySelectorAll('.barra button').forEach(b => b.classList.toggle('activo', b.dataset.pantalla === pantalla));
  if (pantalla === 'partida') anotador();
  if (pantalla === 'amigos') dibujarAmigos();
  if (pantalla === 'historial') dibujarHistorial();
}
document.querySelectorAll('.barra button').forEach(b => b.onclick = () => irA(b.dataset.pantalla));

// ---- Pantalla de amigos ----
function dibujarAmigos() {
  const zona = $('#amigos');
  zona.replaceChildren(seccionCuenta(), seccionAmistades(), crear('h2', 'Mi nombre'));

  const mio = crear('input');
  mio.placeholder = 'Tu nombre en las partidas';
  mio.value = yo;
  mio.oninput = () => { yo = mio.value.trim(); guardar('gaia-yo', yo); };

  const form = crear('form');
  const nuevo = crear('input');
  nuevo.placeholder = 'Nombre de tu amigo';
  nuevo.setAttribute('aria-label', 'Nombre de tu amigo');
  const aviso = crear('p', '', 'aviso');
  form.append(nuevo, crear('button', 'Agregar'));
  form.onsubmit = e => {
    e.preventDefault();
    const nombre = nuevo.value.trim();
    if (!nombre) return;
    const repetido = [yo, ...amigos].some(a => a.toLowerCase() === nombre.toLowerCase());
    if (repetido) { aviso.textContent = `«${nombre}» ya está en la lista.`; return; }
    amigos.push(nombre);
    guardar('gaia-amigos', amigos);
    dibujarAmigos();
    $('#amigos form input').focus();
  };

  zona.append(mio, crear('h2', 'Amigos sin cuenta'), form, aviso);
  if (!amigos.length) zona.append(crear('p', 'Todavía no cargaste amigos. Agregalos acá y después los elegís con un toque al empezar cada partida.'));
  amigos.forEach((nombre, i) => {
    const fila = crear('p', '', 'ficha resultado');
    fila.append(crear('span', nombre), crear('button', 'Quitar', '', () => {
      if (!confirm(`¿Quitar a ${nombre}? Sus partidas anteriores se conservan.`)) return;
      amigos.splice(i, 1);
      guardar('gaia-amigos', amigos);
      dibujarAmigos();
    }));
    zona.append(fila);
  });
  zona.append(seccionRespaldo());
}

// ---- Plegable que se usa al empezar una partida ----
function plegableAmigos() {
  const nombres = [...new Set([yo, ...amigos, ...leer('gaia-amigos-cuenta', [])].filter(Boolean))];
  return plegableJugadores(nombres.map(n => ({ valor: n, nombre: n })),
    nombres.length ? '' : 'Todavía no cargaste amigos. Sumalos en la pestaña Amigos o escribí invitados abajo.');
}

// opciones: [{ valor, nombre, marcado }]. También lo usan las partidas compartidas
function plegableJugadores(opciones, nota) {
  const d = crear('details', '', 'elegir');
  const resumen = crear('summary');
  const contar = () => {
    const n = d.querySelectorAll('input:checked').length;
    resumen.textContent = `Quiénes juegan hoy (${n})`;
  };
  d.append(resumen);
  if (nota) d.append(crear('p', nota));
  opciones.forEach(({ valor, nombre, marcado }) => {
    const label = crear('label');
    const caja = crear('input');
    caja.type = 'checkbox';
    caja.name = 'amigo';
    caja.value = valor;
    caja.checked = !!marcado;
    caja.onchange = contar;
    label.append(caja, crear('span', nombre));
    d.append(label);
  });
  contar();
  return d;
}
