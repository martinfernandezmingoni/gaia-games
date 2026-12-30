// Tablero de una partida compartida: totales, carga de puntos y quién cargó cada uno.
// Los puntos se guardan con la misma forma que en el anotador ({ j, r, n }), así sirven total(), ganadores() y tablaRondas().
const MAX_PUNTO = 100000;       // el mismo límite que controla la base
const FILAS_POR_PEDIDO = 1000;  // Supabase devuelve como mucho 1000 filas por vez

// p: { id, juego, anfitrion_nombre }, como viene en la lista
function abrirTablero(p) {
  const t = {
    id: p.id, anfitrionNombre: p.anfitrion_nombre, yo: null, anfitrion: null,
    estado: null, ronda: 1, gana: 'mas', limite: null,
    jugadores: [], cuentas: [],   // nombre y cuenta (null = invitado) de cada jugador, en orden
    puntos: [],                   // { id, j, r, n, por, creado, pendiente }
    elegido: 0, lectura: Promise.resolve(),
  };
  const caja = pantallaCompartida(p.juego);
  const aviso = crear('p', 'Cargando la partida…', 'aviso');
  aviso.setAttribute('role', 'status');
  const marcador = crear('div'), detalle = crear('div'), movimientos = crear('div');
  const controles = controlesPuntos(n => cargarPunto(t, n, pintar, texto => { aviso.textContent = texto; }));
  controles.hidden = true;
  const actualizar = crear('button', 'Actualizar', 'ancho', async () => {
    actualizar.disabled = true;
    aviso.textContent = 'Actualizando…';
    const error = await leerTablero(t);
    aviso.textContent = error ? errorTablero(error) : '';
    actualizar.disabled = false;
    if (t.jugadores.length) pintar();
  });
  caja.className = 'tablero';
  caja.append(marcador, controles, aviso, actualizar, detalle, movimientos);

  // La rueda y el campo no se vuelven a dibujar: así no se pierde lo que se está por cargar
  function pintar() {
    controles.hidden = t.estado !== 'en_curso';
    pintarMarcador(t, marcador, pintar);
    pintarDetalle(t, detalle);
    pintarMovimientos(t, movimientos);
  }
  actualizar.onclick();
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
  t.lectura = t.lectura.then(() => leerTableroAhora(t)).then(() => null, e => {
    if (e.message === 'no_existe') t.estado = 'cancelada';
    return e;
  });
  return t.lectura;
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
  Object.assign(t, partidas[0], {
    yo: session.user.id,
    jugadores: participantes.map(x => x.nombre),
    cuentas: participantes.map(x => x.user_id),
  });
  const enNube = new Set(filas.map(f => f.id));
  t.puntos = [
    ...filas.map(f => ({ id: f.id, j: f.jugador, r: f.ronda, n: f.n, por: f.cargado_por, creado: f.creado })),
    ...t.puntos.filter(x => !confirmados.has(x.id) && !enNube.has(x.id)),
  ];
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
  if (!falla) { punto.pendiente = false; return; }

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
  zona.replaceChildren(crear('h3', enCurso ? `Ronda ${t.ronda}` : t.estado === 'terminada' ? 'Partida terminada' : 'Partida cancelada'), crear('p', reglas));
  const primeros = t.estado === 'terminada' ? ganadores(t) : [];
  t.jugadores.forEach((nombre, i) => {
    const suma = total(t, i);
    if (!enCurso) {
      const linea = crear('p', '', 'ficha resultado');
      linea.append(crear('span', (primeros.includes(i) ? '🏆 ' : '') + nombre), crear('strong', String(suma)));
      zona.append(linea);
      return;
    }
    const ronda = t.puntos.filter(x => x.j === i && x.r === t.ronda).reduce((s, x) => s + x.n, 0);
    const llego = t.limite && suma >= t.limite ? ' 🏆' : '';
    const boton = crear('button', `${nombre}: ${suma} (ronda ${ronda})${llego}`, 'jugador' + (i === t.elegido ? ' activo' : ''),
      () => { t.elegido = i; pintar(); });
    boton.setAttribute('aria-pressed', i === t.elegido);
    zona.append(boton);
  });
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
