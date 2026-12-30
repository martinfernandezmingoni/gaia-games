// Tablero de una partida compartida: totales, carga de puntos y quién cargó cada uno.
// Los puntos se guardan con la misma forma que en el anotador ({ j, r, n }), así sirven total(), ganadores() y tablaRondas().
const MAX_PUNTO = 100000;       // el mismo límite que controla la base
const FILAS_POR_PEDIDO = 1000;  // Supabase devuelve como mucho 1000 filas por vez
let tableroAbierto = null;      // { alVolver, cerrar } del tablero que está en pantalla

// p: { id, juego, anfitrion_nombre }, como viene en la lista
function abrirTablero(p) {
  cerrarTablero();
  const t = {
    id: p.id, anfitrionNombre: p.anfitrion_nombre, yo: null, anfitrion: null,
    estado: null, ronda: 1, gana: 'mas', limite: null,
    jugadores: [], cuentas: [],   // nombre y cuenta (null = invitado) de cada jugador, en orden
    puntos: [],                   // { id, j, r, n, por, creado, pendiente }
    borrados: new Set(),          // id de puntos deshechos: no vuelven aunque llegue una lectura vieja
    elegido: 0, lectura: Promise.resolve(), proxima: null,
  };
  let falloLectura = false, vivo = false, conexion = null;
  const caja = pantallaCompartida(p.juego);
  const aviso = crear('p', 'Cargando la partida…', 'aviso');
  aviso.setAttribute('role', 'status');
  const marcador = crear('div'), detalle = crear('div'), movimientos = crear('div');
  const controles = controlesPuntos(n => cargarPunto(t, n, pintar, texto => { aviso.textContent = texto; }));
  controles.hidden = true;
  const actualizar = crear('button', 'Actualizar', 'ancho', async () => {
    actualizar.disabled = true;
    aviso.textContent = 'Actualizando…';
    await releer(true);
    actualizar.disabled = false;
  });
  const enVivo = crear('p', '', 'en-vivo');
  caja.className = 'tablero';
  caja.append(enVivo, marcador, controles, aviso, actualizar, detalle, movimientos);

  // La rueda y el campo no se vuelven a dibujar: así no se pierde lo que se está por cargar
  function pintar() {
    controles.hidden = t.estado !== 'en_curso';
    pintarMarcador(t, marcador, pintar);
    pintarDetalle(t, detalle);
    pintarMovimientos(t, movimientos);
  }

  // Las lecturas automáticas no muestran errores pasajeros: para eso está el cartel "en vivo"
  async function releer(manual) {
    const antes = { ...t };
    const error = await leerTablero(t);
    if (error) {
      if (manual || !t.jugadores.length || error.message === 'no_existe') {
        aviso.textContent = errorTablero(error);
        falloLectura = true;
      }
    } else {
      if (manual || falloLectura) aviso.textContent = '';
      falloLectura = false;
      contarNovedades(antes);
    }
    if (t.jugadores.length) pintar();
  }

  function contarNovedades(antes) {
    if (antes.estado !== 'en_curso') return;
    if (t.estado === 'terminada') aviso.textContent = 'La partida terminó.';
    else if (t.estado === 'cancelada') aviso.textContent = errorTablero(new Error('no_existe'));
    else if (t.ronda > antes.ronda) aviso.textContent = `Empezó la ronda ${t.ronda}.`;
  }

  function conectar() {
    conexion?.();
    ponerVivo(false);
    conexion = escucharTablero(t.id, {
      cambio: e => {
        const antes = { ...t };
        aplicarCambio(t, e);
        contarNovedades(antes);
        if (t.jugadores.length) pintar();
      },
      // Al conectarse (o reconectarse) se lee todo: el tiempo real no manda lo que pasó antes
      conectado: () => { ponerVivo(true); releer(); },
      desconectado: () => ponerVivo(false),
    });
  }
  function ponerVivo(si) {
    vivo = si;
    enVivo.textContent = si ? '● En vivo' : '○ Conectando… Mientras tanto, tocá Actualizar para ver lo que cargan los demás.';
  }

  tableroAbierto = {
    alVolver: () => { if (!vivo) conectar(); releer(); },
    cerrar: () => conexion?.(),
  };
  actualizar.onclick();
  conectar();
}

// La llama mostrarTab: al salir del tablero se deja de escuchar
function cerrarTablero() {
  tableroAbierto?.cerrar();
  tableroAbierto = null;
}

function errorTablero(e) {
  const m = e.message ?? String(e);
  if (m === 'no_existe') return 'Esta partida ya no existe: el anfitrión la canceló.';
  return errorCompartida(e);
}

// ---- Leer ----
// Las lecturas van de a una, en orden, para que una respuesta vieja no pise a una nueva.
// Devuelve el error, o null si salió bien.
function leerTablero(t) {
  if (t.proxima) return t.proxima;   // ya hay una esperando su turno: sirve la misma
  t.proxima = t.lectura.then(() => { t.proxima = null; return leerTableroAhora(t); }).then(() => null, e => {
    if (e.message === 'no_existe') t.estado = 'cancelada';
    return e;
  });
  return t.lectura = t.proxima;
}

async function leerTableroAhora(t) {
  // Lo que se confirme mientras se lee puede no venir en la respuesta: no hay que perderlo
  const confirmados = new Set(t.puntos.filter(x => !x.pendiente).map(x => x.id));
  const { data: { session } } = await nube.auth.getSession();
  if (!session) throw new Error('sin_sesion');
  const [partidas, participantes, filas] = await Promise.all([
    datosDe(nube.from('partidas_compartidas').select('anfitrion, estado, ronda, gana, limite').eq('id', t.id)),
    datosDe(nube.from('participantes').select('user_id, nombre').eq('partida', t.id).order('posicion')),
    leerPuntos(t.id),
  ]);
  if (!partidas.length) throw new Error('no_existe');
  avanzarPartida(t, partidas[0]);
  Object.assign(t, {
    anfitrion: partidas[0].anfitrion, gana: partidas[0].gana, limite: partidas[0].limite,
    yo: session.user.id,
    jugadores: participantes.map(x => x.nombre),
    cuentas: participantes.map(x => x.user_id),
  });
  const enNube = new Set(filas.map(f => f.id));
  t.puntos = [
    ...filas.filter(f => !t.borrados.has(f.id)).map(puntoDeFila),
    ...t.puntos.filter(x => !confirmados.has(x.id) && !enNube.has(x.id)),
  ];
}

const puntoDeFila = f => ({ id: f.id, j: f.jugador, r: f.ronda, n: f.n, por: f.cargado_por, creado: f.creado });

// La ronda y el estado solo van para adelante: así una respuesta vieja no los hace retroceder
function avanzarPartida(t, fila) {
  t.ronda = Math.max(t.ronda, fila.ronda);
  if (!t.estado || t.estado === 'en_curso') t.estado = fila.estado;
}

async function datosDe(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

async function leerPuntos(id) {
  const filas = [];
  for (;;) {
    const tanda = await datosDe(nube.from('puntos').select('id, jugador, ronda, n, cargado_por, creado')
      .eq('partida', id).order('creado').order('id').range(filas.length, filas.length + FILAS_POR_PEDIDO - 1));
    filas.push(...tanda);
    if (tanda.length < FILAS_POR_PEDIDO) return filas;
  }
}

// ---- Tiempo real ----
// Avisa cada cambio con cambio({ tabla, tipo, fila }). Devuelve la función que corta la conexión.
let numeroCanal = 0;
function escucharTablero(id, { cambio, conectado, desconectado }) {
  let canal = null, cortado = false;
  const tabla = (event, table, filter) => [{ event, schema: 'public', table, ...(filter && { filter }) },
    e => { if (!cortado) cambio({ tabla: table, tipo: event, fila: event === 'DELETE' ? e.old : e.new }); }];
  (async () => {
    try { await nube.realtime.setAuth(); } catch { /* sin conexión: el canal reintenta solo */ }   // sin la sesión no llegan los avisos
    if (cortado) return;
    canal = nube.channel(`tablero-${id}-${++numeroCanal}`)
      .on('postgres_changes', ...tabla('INSERT', 'puntos', `partida=eq.${id}`))
      .on('postgres_changes', ...tabla('UPDATE', 'partidas_compartidas', `id=eq.${id}`))
      // Los DELETE no se pueden filtrar y traen solo el id: llegan los de todas las partidas y se busca el propio
      .on('postgres_changes', ...tabla('DELETE', 'puntos'))
      .on('postgres_changes', ...tabla('DELETE', 'partidas_compartidas'))
      // Los avisos empiezan recién cuando la base confirma, un poco después de conectarse el canal
      .on('system', {}, m => { if (!cortado && m.extension === 'postgres_changes' && m.status === 'ok') conectado(); })
      .subscribe(estado => { if (!cortado) estado === 'SUBSCRIBED' ? conectado() : desconectado(); });
  })();
  return () => {
    cortado = true;
    if (canal) nube.removeChannel(canal);
  };
}

function aplicarCambio(t, { tabla, tipo, fila }) {
  if (tabla === 'partidas_compartidas') {
    if (tipo === 'UPDATE') avanzarPartida(t, fila);
    else if (fila.id === t.id) t.estado = 'cancelada';
    return;
  }
  if (tipo === 'DELETE') {
    t.borrados.add(fila.id);
    t.puntos = t.puntos.filter(x => x.id !== fila.id);
    return;
  }
  if (t.borrados.has(fila.id)) return;
  const mio = t.puntos.find(x => x.id === fila.id);   // el aviso de un punto propio puede llegar antes que la confirmación
  if (mio) mio.pendiente = false;
  else t.puntos.push(puntoDeFila(fila));
}

if (nube) {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tableroAbierto?.alVolver(); });
  window.addEventListener('online', () => tableroAbierto?.alVolver());
}

// ---- Cargar ----
// El punto se muestra enseguida y después se confirma. Si falla, se saca y se vuelve a leer la partida.
// Devuelve false si el número no sirve, para no borrarlo del campo.
function cargarPunto(t, n, pintar, avisar) {
  if (!n || t.estado !== 'en_curso') return;
  if (Math.abs(n) > MAX_PUNTO) { avisar(`Se pueden cargar hasta ${MAX_PUNTO} puntos por vez.`); return false; }
  const punto = { id: crypto.randomUUID(), j: t.elegido, r: t.ronda, n, por: t.yo, creado: new Date().toISOString(), pendiente: true };
  t.puntos.push(punto);
  avisar('');
  pintar();
  confirmarPunto(t, punto, avisar).then(pintar);
}

async function confirmarPunto(t, punto, avisar) {
  let falla;
  try {
    const { error } = await nube.from('puntos').insert({ id: punto.id, partida: t.id, jugador: punto.j, ronda: punto.r, n: punto.n });
    falla = error;
  } catch (e) { falla = e; }
  if (!falla || !punto.pendiente) { punto.pendiente = false; return; }   // o ya lo confirmó el tiempo real

  t.puntos = t.puntos.filter(x => x.id !== punto.id);
  const texto = `${conSigno(punto.n)} a ${t.jugadores[punto.j]}`;
  const error = await leerTablero(t);
  // Si se cortó internet justo al responder, el punto pudo haber llegado igual
  if (!error && t.puntos.some(x => x.id === punto.id)) return;
  if (error?.message === 'no_existe') avisar(errorTablero(error));
  else if (error) avisar(`No pudimos confirmar ${texto}. Cuando tengas internet, tocá Actualizar y fijate si está antes de cargarlo de nuevo.`);
  else if (t.estado !== 'en_curso') avisar(`La partida ya terminó: no se guardó ${texto}.`);
  else avisar(`No se guardó ${texto}. ${errorTablero(falla)}`);
}

// ---- Dibujar ----
const conSigno = n => n > 0 ? `+${n}` : String(n);

function quienCargo(t, uid) {
  if (!uid) return 'alguien que ya no tiene cuenta';
  const i = t.cuentas.indexOf(uid);
  if (i >= 0) return t.jugadores[i];
  return uid === t.anfitrion ? t.anfitrionNombre : 'otra persona';   // el anfitrión puede no jugar
}

function pintarMarcador(t, zona, pintar) {
  const enCurso = t.estado === 'en_curso';
  const reglas = `Gana quien ${t.gana === 'mas' ? 'más' : 'menos'} puntos hace${t.limite ? ` · Se juega a ${t.limite}` : ''}`;
  const cabecera = [crear('h3', enCurso ? `Ronda ${t.ronda}` : t.estado === 'terminada' ? 'Partida terminada' : 'Partida cancelada'), crear('p', reglas)];
  // Con la partida en curso los botones se reusan: si llega un punto justo al tocar uno, el toque no se pierde
  const botones = enCurso ? [...zona.querySelectorAll('.jugador')] : [];
  const primeros = t.estado === 'terminada' ? ganadores(t) : [];
  const lineas = t.jugadores.map((nombre, i) => {
    const suma = total(t, i);
    if (!enCurso) {
      const linea = crear('p', '', 'ficha resultado');
      linea.append(crear('span', (primeros.includes(i) ? '🏆 ' : '') + nombre), crear('strong', String(suma)));
      return linea;
    }
    const ronda = t.puntos.filter(x => x.j === i && x.r === t.ronda).reduce((s, x) => s + x.n, 0);
    const llego = t.limite && suma >= t.limite ? ' 🏆' : '';
    const boton = botones[i] ?? crear('button', '', 'jugador', () => { t.elegido = i; pintar(); });
    boton.textContent = `${nombre}: ${suma} (ronda ${ronda})${llego}`;
    boton.classList.toggle('activo', i === t.elegido);
    boton.setAttribute('aria-pressed', i === t.elegido);
    return boton;
  });
  if (botones.length) { zona.children[0].replaceWith(cabecera[0]); zona.children[1].replaceWith(cabecera[1]); }
  else zona.replaceChildren(...cabecera, ...lineas);
}

function pintarDetalle(t, zona) {
  const abierto = zona.querySelector('details')?.open ?? false;
  const d = crear('details', '', 'tarjeta-partida');
  d.open = abierto;
  d.append(crear('summary', 'Ver por ronda'), tablaRondas(t, t.ronda));
  zona.replaceChildren(d);
}

function pintarMovimientos(t, zona) {
  zona.replaceChildren(crear('h3', 'Quién cargó cada punto'));
  if (!t.puntos.length) zona.append(crear('p', 'Todavía no hay puntos cargados.'));
  [...t.puntos].reverse().forEach(x => {
    const hora = new Date(x.creado).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    const linea = crear('p', '', 'movimiento' + (x.pendiente ? ' pendiente' : ''));
    linea.append(crear('strong', `${conSigno(x.n)} a ${t.jugadores[x.j]}`),
      crear('small', `Ronda ${x.r} · ${x.por && x.por === t.yo ? 'Cargaste vos' : `Cargó ${quienCargo(t, x.por)}`} · ${x.pendiente ? 'Guardando…' : hora}`));
    zona.append(linea);
  });
}
