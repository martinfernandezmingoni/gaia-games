// Tablero de una partida compartida: totales, carga de puntos, quién cargó cada uno, deshacer y botones del anfitrión.
// Los puntos se guardan con la misma forma que en el anotador ({ j, r, n }), así sirven total(), ganadores() y tablaRondas().
const MAX_PUNTO = 100000;       // el mismo límite que controla la base
const FILAS_POR_PEDIDO = 1000;  // Supabase devuelve como mucho 1000 filas por vez
const PAUSA_REINTENTO = 5000;   // cada cuánto se prueba de nuevo si no hay internet
let tableroAbierto = null;      // { alVolver, sinConexion, cerrar } del tablero que está en pantalla

// p: { id, juego, anfitrion_nombre }, como viene en la lista
function abrirTablero(p) {
  cerrarTablero();
  const t = {
    id: p.id, anfitrionNombre: p.anfitrion_nombre, yo: null, anfitrion: null,
    estado: null, ronda: 1, gana: 'mas', limite: null,
    jugadores: [], cuentas: [],   // nombre y cuenta (null = invitado) de cada jugador, en orden
    puntos: [],                   // { id, j, r, n, por, creado, pendiente }
    borrados: new Set(),          // id de puntos deshechos: no vuelven aunque llegue una lectura vieja
    dudosos: [],                  // puntos que no se sabe si llegaron: se revisan al volver internet
    deshaciendo: new Set(),       // id de puntos que se están deshaciendo
    sinRed: false,                // sin internet no se carga nada: tampoco se guardan puntos pendientes
    elegido: 0, lectura: Promise.resolve(), proxima: null,
  };
  let falloLectura = false, vivo = false, conexion = null, copiaPedida = false, reintento = null;
  const caja = pantallaCompartida(p.juego);
  const aviso = crear('p', 'Cargando la partida…', 'aviso');
  aviso.setAttribute('role', 'status');
  const marcador = crear('div'), detalle = crear('div'), movimientos = crear('div');
  const avisar = texto => { aviso.textContent = texto; };
  const controles = controlesPuntos(n => cargarPunto(t, n, pintar, avisar));
  const deAnfitrion = botonesAnfitrion();
  deAnfitrion.hidden = true;
  const sinInternet = crear('p', 'Sin internet. Vas a poder cargar puntos cuando vuelva la conexión.', 'sin-internet');
  sinInternet.setAttribute('role', 'alert');
  sinInternet.hidden = true;
  controles.hidden = true;
  const actualizar = crear('button', 'Actualizar', 'ancho', async () => {
    actualizar.disabled = true;
    aviso.textContent = 'Actualizando…';
    await releer(true);
    actualizar.disabled = false;
  });
  caja.className = 'tablero';
  caja.append(marcador, sinInternet, controles, aviso, deAnfitrion, actualizar, detalle, movimientos);

  // La rueda y el campo no se vuelven a dibujar: así no se pierde lo que se está por cargar
  function pintar() {
    controles.hidden = t.estado !== 'en_curso';
    deAnfitrion.hidden = t.estado !== 'en_curso' || !soyAnfitrion(t);
    sinInternet.hidden = t.estado !== 'en_curso' || !t.sinRed;
    [controles, deAnfitrion].forEach(z => {
      z.inert = t.sinRed;   // no se pueden tocar ni alcanzar con el teclado
      z.classList.toggle('apagado', t.sinRed);
    });
    vigilarConexion();
    pintarMarcador(t, marcador, pintar);
    if (t.estado === 'terminada' && !copiaPedida) { copiaPedida = true; sincronizar(); }   // la pasa al Historial
    pintarDetalle(t, detalle);
    pintarMovimientos(t, movimientos, x => {
      // Se pregunta porque la lista se mueve sola cuando cargan los demás, y es fácil tocar otro
      if (confirm(`¿Deshacer ${textoPunto(t, x)}?`)) deshacerPunto(t, x, pintar, avisar);
    });
  }

  // Solo se muestran al anfitrión; la base también lo controla
  function botonesAnfitrion() {
    const zona = crear('div');
    // Mientras una acción está en camino se apagan todos, para no pasar dos rondas con un doble toque
    const ocupado = async tarea => {
      const botones = [...zona.children];
      botones.forEach(b => { b.disabled = true; });
      try { await tarea(); } finally { botones.forEach(b => { b.disabled = false; }); }
    };
    const hacerAccion = async (funcion, texto) => {
      const antes = { ...t };
      avisar(texto);
      const falla = await accionAnfitrion(t, funcion);
      avisar(falla);
      if (!falla) contarNovedades(antes);
      pintar();
      return !falla;
    };
    zona.append(
      crear('button', 'Siguiente ronda', 'ancho', () => ocupado(async () => {
        if (await hacerAccion('avanzar_ronda', 'Pasando de ronda…')) { t.elegido = 0; pintar(); }
      })),
      crear('button', 'Terminar partida', 'ancho activo', () => ocupado(async () => {
        // Se lee antes de preguntar, para mostrar el resultado con todos los puntos
        avisar('Revisando los puntos…');
        const error = await leerTablero(t);
        avisar(error ? errorTablero(error) : '');
        pintar();
        if (error || t.estado !== 'en_curso' || tableroAbierto !== este) return;
        if (t.puntos.some(x => x.pendiente)) { avisar('Todavía se está guardando un punto. Probá de nuevo en un momento.'); return; }
        const primeros = ganadores(t);
        const quienes = primeros.map(i => t.jugadores[i]).join(' y ');
        if (confirm(`${primeros.length > 1 ? 'Empatan' : 'Gana'} ${quienes} con ${total(t, primeros[0])}. ¿Terminar la partida? Después no se pueden cambiar los puntos.`)) {
          await hacerAccion('terminar_partida', 'Terminando la partida…');
        }
      })),
      crear('button', 'Cancelar partida', 'ancho', () => ocupado(async () => {
        if (!confirm('¿Cancelar esta partida? Se borra para todos, con sus puntos, y no se puede recuperar.')) return;
        if (await hacerAccion('cancelar_partida', 'Cancelando la partida…') && tableroAbierto === este) volver();
      })));
    return zona;
  }

  // Sin internet se prueba cada tanto: el celu no siempre avisa cuando vuelve la conexión
  function vigilarConexion() {
    if (!t.sinRed || reintento || tableroAbierto !== este) return;
    reintento = setTimeout(() => { reintento = null; releer(); }, PAUSA_REINTENTO);
  }

  // Las lecturas automáticas no muestran errores pasajeros
  async function releer(manual) {
    const antes = { ...t };
    const error = await leerTablero(t);
    if (error) {
      if (t.sinRed && t.estado === 'en_curso') { if (manual) aviso.textContent = ''; }   // ya está el cartel de sin internet
      else if (manual || !t.jugadores.length || error.message === 'no_existe') {
        aviso.textContent = errorTablero(error);
        falloLectura = true;
      }
    } else {
      if (manual || falloLectura) aviso.textContent = '';
      falloLectura = false;
      const dudas = resolverDudosos(t);
      if (dudas) aviso.textContent = dudas;
      contarNovedades(antes);
    }
    vigilarConexion();
    if (t.jugadores.length) pintar();
  }

  function contarNovedades(antes) {
    if (antes.estado !== 'en_curso') return;
    if (t.estado === 'terminada') aviso.textContent = t.cuentas.includes(t.yo) ? 'La partida terminó y se guarda en tu Historial.' : 'La partida terminó.';
    else if (t.estado === 'cancelada') aviso.textContent = errorTablero(new Error('no_existe'));
    else if (t.ronda > antes.ronda) aviso.textContent = `Empezó la ronda ${t.ronda}.`;
  }

  function conectar() {
    conexion?.();
    vivo = false;
    conexion = escucharTablero(t.id, {
      cambio: e => {
        const antes = { ...t };
        aplicarCambio(t, e);
        contarNovedades(antes);
        if (t.jugadores.length) pintar();
      },
      // Al conectarse (o reconectarse) se lee todo: el tiempo real no manda lo que pasó antes
      conectado: () => { vivo = true; releer(); },
      desconectado: () => { vivo = false; },
    });
  }

  const este = tableroAbierto = {
    alVolver: () => { if (!vivo) conectar(); releer(); },
    sinConexion: () => {
      vivo = false;
      t.sinRed = true;
      vigilarConexion();
      if (t.jugadores.length) pintar();
    },
    cerrar: () => { clearTimeout(reintento); conexion?.(); },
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

const esFallaDeRed = e => !navigator.onLine || /fetch|network|load failed/i.test(e.message ?? String(e));

// ---- Leer ----
// Las lecturas van de a una, en orden, para que una respuesta vieja no pise a una nueva.
// Devuelve el error, o null si salió bien.
function leerTablero(t) {
  if (t.proxima) return t.proxima;   // ya hay una esperando su turno: sirve la misma
  t.proxima = t.lectura.then(() => { t.proxima = null; return leerTableroAhora(t); }).then(() => { t.sinRed = false; return null; }, e => {
    if (esFallaDeRed(e)) t.sinRed = true;
    if (e.message === 'no_existe') t.estado = 'cancelada';
    return e;
  });
  return t.lectura = t.proxima;
}

async function leerTableroAhora(t) {
  if (!navigator.onLine) throw new Error('network: sin conexión');   // si no, sin internet podría parecer que se cerró la sesión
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
  window.addEventListener('offline', () => tableroAbierto?.sinConexion());
}

// ---- Cargar ----
// El punto se muestra enseguida y después se confirma. Si falla, se saca y se vuelve a leer la partida.
// Devuelve false si el número no sirve, para no borrarlo del campo.
function cargarPunto(t, n, pintar, avisar) {
  if (!n || t.estado !== 'en_curso') return;
  if (t.sinRed) return false;   // pasa si se corta mientras girás la rueda
  if (Math.abs(n) > MAX_PUNTO) { avisar(`Se pueden cargar hasta ${MAX_PUNTO} puntos por vez.`); return false; }
  const punto = { id: crypto.randomUUID(), j: t.elegido, r: t.ronda, n, por: t.yo, creado: new Date().toISOString(), pendiente: true };
  t.puntos.push(punto);
  avisar('');
  pintar();
  confirmarPunto(t, punto, avisar).then(pintar);
}

const soyAnfitrion = t => !!t.yo && t.yo === t.anfitrion;
function puedeDeshacer(t, x) {
  return t.estado === 'en_curso' && !x.pendiente && !!t.yo && (x.por === t.yo || soyAnfitrion(t));
}

async function deshacerPunto(t, x, pintar, avisar) {
  if (t.sinRed || t.deshaciendo.has(x.id)) return;
  t.deshaciendo.add(x.id);
  avisar('');
  pintar();
  let falla = null, borrado = false;
  try {
    // Si no hay permiso, la base no da error: simplemente no borra nada
    const { data, error } = await nube.from('puntos').delete().eq('id', x.id).select('id');
    falla = error;
    borrado = !error && data.length > 0;
  } catch (e) { falla = e; }

  if (borrado) aplicarCambio(t, { tabla: 'puntos', tipo: 'DELETE', fila: x });
  else {
    const error = await leerTablero(t);
    const texto = textoPunto(t, x);
    // Si ya no está, se deshizo igual: se cortó la respuesta o lo deshizo otro
    if (!t.puntos.some(y => y.id === x.id)) { /* nada que avisar */ }
    else if (error?.message === 'no_existe') avisar(errorTablero(error));
    else if (error) avisar(`No pudimos confirmar si se deshizo ${texto}. Cuando tengas internet, tocá Actualizar.`);
    else if (t.estado !== 'en_curso') avisar(`La partida ya terminó: no se deshizo ${texto}.`);
    else avisar(`No se deshizo ${texto}. ${falla ? errorTablero(falla) : 'Solo puede hacerlo quien lo cargó o el anfitrión.'}`);
  }
  t.deshaciendo.delete(x.id);
  pintar();
}

// funcion: 'avanzar_ronda', 'terminar_partida' o 'cancelar_partida'. Devuelve '' si se hizo, o qué pasó
async function accionAnfitrion(t, funcion) {
  const rondaAntes = t.ronda;
  let falla;
  try {
    const r = await rpc(funcion, { p_partida: t.id });
    if (funcion === 'avanzar_ronda') avanzarPartida(t, { ronda: r, estado: t.estado });
    else t.estado = funcion === 'terminar_partida' ? 'terminada' : 'cancelada';
    return '';
  } catch (e) { falla = e; }

  // Si se cortó internet justo al responder, pudo haberse hecho igual
  const error = await leerTablero(t);
  const hecho = { avanzar_ronda: t.ronda > rondaAntes, terminar_partida: t.estado === 'terminada', cancelar_partida: t.estado === 'cancelada' };
  if (hecho[funcion]) return '';
  if (error?.message === 'no_existe') return errorTablero(error);
  if (error) return 'No pudimos confirmar el cambio. Cuando tengas internet, tocá Actualizar y fijate si se hizo antes de repetirlo.';
  return errorTablero(falla);
}

async function confirmarPunto(t, punto, avisar) {
  let falla;
  try {
    const { error } = await nube.from('puntos').insert({ id: punto.id, partida: t.id, jugador: punto.j, ronda: punto.r, n: punto.n });
    falla = error;
  } catch (e) { falla = e; }
  if (!falla || !punto.pendiente) { punto.pendiente = false; return; }   // o ya lo confirmó el tiempo real

  t.puntos = t.puntos.filter(x => x.id !== punto.id);
  const texto = textoPunto(t, punto);
  const error = await leerTablero(t);
  // Si se cortó internet justo al responder, el punto pudo haber llegado igual
  if (!error && t.puntos.some(x => x.id === punto.id)) return;
  if (error?.message === 'no_existe') avisar(errorTablero(error));
  else if (error) {
    t.dudosos.push(punto);
    avisar(`No pudimos confirmar ${texto}. Cuando vuelva internet te decimos si se guardó.`);
  }
  else if (t.estado !== 'en_curso') avisar(`La partida ya terminó: no se guardó ${texto}.`);
  else avisar(`No se guardó ${texto}. ${errorTablero(falla)}`);
}

// Después de una lectura completa ya se sabe si los puntos dudosos llegaron. Devuelve qué contar, o ''
function resolverDudosos(t) {
  return t.dudosos.splice(0).map(x => t.puntos.some(y => y.id === x.id)
    ? `${textoPunto(t, x)} sí se guardó.`
    : `${textoPunto(t, x)} no se guardó: cargalo de nuevo.`).join(' ');
}

// ---- Dibujar ----
const conSigno = n => n > 0 ? `+${n}` : String(n);
const textoPunto = (t, x) => `${conSigno(x.n)} a ${t.jugadores[x.j]}`;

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

// Desplegable cerrado: las filas se arman solo mientras está abierto
function pintarMovimientos(t, zona, alDeshacer) {
  let d = zona.querySelector('details');
  if (!d) {
    d = crear('details', '', 'tarjeta-partida');
    d.append(crear('summary'), crear('div'));
    zona.replaceChildren(d);
  }
  const [resumen, lista] = d.children;
  resumen.textContent = `Quién cargó cada punto (${t.puntos.length})`;
  const llenar = () => lista.replaceChildren(...(d.open ? filasMovimientos(t, alDeshacer) : []));
  d.ontoggle = llenar;
  llenar();
}

function filasMovimientos(t, alDeshacer) {
  if (!t.puntos.length) return [crear('p', 'Todavía no hay puntos cargados.')];
  return [...t.puntos].reverse().map(x => {
    const hora = new Date(x.creado).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    const linea = crear('p', '', 'movimiento' + (x.pendiente ? ' pendiente' : ''));
    linea.append(crear('strong', textoPunto(t, x)),
      crear('small', `Ronda ${x.r} · ${x.por && x.por === t.yo ? 'Cargaste vos' : `Cargó ${quienCargo(t, x.por)}`} · ${x.pendiente ? 'Guardando…' : hora}`));
    if (puedeDeshacer(t, x)) {
      const enCamino = t.deshaciendo.has(x.id);
      const boton = crear('button', enCamino ? 'Deshaciendo…' : 'Deshacer', 'chico', () => alDeshacer(x));
      boton.disabled = enCamino || t.sinRed;
      boton.setAttribute('aria-label', `Deshacer ${textoPunto(t, x)}`);
      linea.append(boton);
    }
    return linea;
  });
}
