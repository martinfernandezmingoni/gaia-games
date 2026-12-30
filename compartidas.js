// Partidas compartidas: se juegan entre varios celus, con cuenta e internet.
// Viven solo en la nube (supabase/partidas-compartidas.sql). Acá se crean y se listan; el tablero está en tablero.js.
const MAX_JUGADORES = 12;   // el mismo límite que controla la base

// Botones al pie de la pestaña Partida. Solo aparecen con la sesión iniciada
function seccionCompartidas() {
  const caja = crear('div', '', 'compartidas');
  nube?.auth.getSession().then(({ data }) => {
    if (!data.session) return;
    caja.append(crear('h2', 'Jugar con amigos con cuenta'),
      crear('button', 'Partida compartida', 'ancho activo', () => { empujar('nueva-compartida'); abrirNuevaCompartida(); }),
      crear('button', 'Mis partidas compartidas', 'ancho', () => { empujar('compartidas'); abrirMisCompartidas(); }));
  });
  return caja;
}

function errorCompartida(e) {
  const m = e.message ?? String(e);
  if (!navigator.onLine || /fetch|network|load failed/i.test(m)) return 'No hay conexión con internet. Las partidas compartidas la necesitan.';
  if (m.includes('no_es_amigo')) return 'Alguno de los elegidos ya no es tu amigo. Volvé a entrar para actualizar la lista.';
  if (m.includes('sin_sesion')) return 'Tu sesión se cerró. Iniciá sesión de nuevo en la pestaña Amigos.';
  if (m.includes('no_permitido')) return 'No se pudo: la partida ya terminó, llegó al máximo de 200 rondas o no sos el anfitrión.';
  return 'No se pudo completar: ' + m;
}

// Encabezado común; devuelve la caja donde va el contenido
function pantallaCompartida(titulo) {
  const caja = crear('div');
  $('#anotador').replaceChildren(crear('button', 'Volver', 'ancho activo', volver), crear('h2', titulo), caja);
  window.scrollTo(0, 0);
  return caja;
}

// ---- Crear ----
async function abrirNuevaCompartida() {
  const caja = pantallaCompartida('Nueva partida compartida');
  caja.append(crear('p', 'Cargando tus amigos…', 'aviso'));
  try {
    const [{ data }, lista] = await Promise.all([nube.auth.getSession(), rpc('mis_amistades')]);
    if (!data.session) throw new Error('sin_sesion');
    amistades = lista;
    guardarCacheAmigos();
    caja.replaceChildren(formCompartida(data.session.user.id));
  } catch (e) {
    caja.replaceChildren(crear('p', errorCompartida(e), 'aviso'), crear('button', 'Reintentar', 'ancho', abrirNuevaCompartida));
  }
}

function formCompartida(miId) {
  const conCuenta = amistades.filter(a => a.estado === 'aceptada').sort((a, b) => a.nombre.localeCompare(b.nombre));
  const form = crear('form', '', 'columna');
  form.innerHTML = `<label>Juego <select name="juego"></select></label>
    <div id="elegir"></div>
    <label>Invitados sin cuenta (nombres separados por coma) <input name="invitados" placeholder="Opcional"></label>
    <label>Gana <select name="gana"><option value="mas">quien más puntos hace</option><option value="menos">quien menos puntos hace</option></select></label>
    <label>Puntos para terminar (opcional) <input name="limite" type="number" min="1" max="1000000"></label>
    <p class="aviso" role="alert"></p>
    <button name="crear" class="activo">Crear partida</button>`;
  form.querySelector('#elegir').replaceWith(plegableJugadores(
    [{ valor: miId, nombre: 'Vos', marcado: true }, ...conCuenta.map(a => ({ valor: a.otro, nombre: a.nombre }))],
    conCuenta.length ? '' : 'Todavía no tenés amigos con cuenta. Sumalos en la pestaña Amigos o escribí invitados abajo.'));
  const f = form.elements;
  const aviso = form.querySelector('.aviso');
  cargarJuegos(f);

  form.onsubmit = async e => {
    e.preventDefault();
    const elegidos = [...form.querySelectorAll('input[name=amigo]:checked')].map(c => c.value);
    const invitados = [...new Set(f.invitados.value.split(',').map(n => n.trim()).filter(Boolean))];
    const falla = revisarJugadores(elegidos, invitados, conCuenta);
    aviso.textContent = falla;
    if (falla) return;
    f.crear.disabled = true;
    aviso.textContent = 'Creando la partida…';
    try {
      await rpc('crear_partida_compartida', {
        p_juego: f.juego.value.slice(0, 80),
        p_gana: f.gana.value,
        p_limite: Number(f.limite.value) || null,
        p_jugadores: [...elegidos.map(id => ({ user_id: id })), ...invitados.map(nombre => ({ nombre }))],
      });
      // Si mientras tanto se fue a otra pantalla, no se la cambiamos
      if (!form.isConnected || estadoActual().t !== 'nueva-compartida') return;
      history.replaceState({ ...estadoActual(), t: 'compartidas' }, '');   // "atrás" no vuelve al formulario
      abrirMisCompartidas('¡Partida creada!');
    } catch (err) {
      aviso.textContent = errorCompartida(err);
      f.crear.disabled = false;
    }
  };
  return form;
}

// Devuelve qué hay que corregir, o '' si está todo bien
function revisarJugadores(elegidos, invitados, conCuenta) {
  const cantidad = elegidos.length + invitados.length;
  if (!cantidad) return 'Elegí al menos un jugador.';
  if (cantidad > MAX_JUGADORES) return `Pueden jugar hasta ${MAX_JUGADORES} personas y elegiste ${cantidad}.`;
  const largo = invitados.find(n => n.length > 40);
  if (largo) return `El nombre «${largo}» es muy largo: hasta 40 letras.`;
  const nombres = conCuenta.filter(a => elegidos.includes(a.otro)).map(a => a.nombre.toLowerCase());
  const repetido = invitados.find(n => nombres.includes(n.toLowerCase()));
  return repetido ? `«${repetido}» ya está elegido entre tus amigos con cuenta. Si es otra persona, ponele otro nombre.` : '';
}

// ---- Lista ----
async function abrirMisCompartidas(mensaje = '') {
  const caja = pantallaCompartida('Mis partidas compartidas');
  const aviso = crear('p', mensaje, 'aviso');
  const lista = crear('div', 'Cargando…');
  caja.append(aviso, lista);
  try {
    const partidas = await rpc('mis_partidas_compartidas');
    lista.replaceChildren();
    if (!partidas.length) lista.append(crear('p', 'Todavía no tenés partidas compartidas. Creá una o pedile a un amigo que te sume a la suya.'));
    [['En curso', 'en_curso'], ['Terminadas', 'terminada']].forEach(([titulo, estado]) => {
      const grupo = partidas.filter(p => p.estado === estado);
      if (grupo.length) lista.append(crear('h3', titulo), ...grupo.map(tarjetaCompartida));
    });
  } catch (e) {
    lista.replaceChildren(crear('p', errorCompartida(e), 'aviso'), crear('button', 'Reintentar', 'ancho', () => abrirMisCompartidas(mensaje)));
  }
}

function tarjetaCompartida(p) {
  const t = crear('div', '', 'ficha');
  const rondas = p.estado === 'en_curso' ? `Ronda ${p.ronda}` : `${p.ronda} ${p.ronda === 1 ? 'ronda' : 'rondas'}`;
  t.append(crear('strong', p.juego),
    crear('p', `${rondas} · ${new Date(p.creada).toLocaleDateString('es-AR')}`),
    crear('p', p.soy_anfitrion ? 'Sos el anfitrión' : `Anfitrión: ${p.anfitrion_nombre}`),
    crear('button', p.estado === 'en_curso' ? 'Abrir tablero' : 'Ver resultado', 'activo ancho', () => {
      const datosPartida = { id: p.id, juego: p.juego, anfitrion_nombre: p.anfitrion_nombre };
      empujar('tablero', { p: datosPartida });
      abrirTablero(datosPartida);
    }));
  return t;
}

// ---- Pasar las terminadas al Historial ----
// La llama sincronizar(). Copia al historial de este celu las partidas terminadas donde jugué y que todavía no copié.
// Devuelve { copio, listas }: listas son los id de las que no hay que volver a mirar.
async function copiarCompartidas(uid) {
  const listas = [];
  let copio = false;
  try {
    const terminadas = await datosDe(nube.from('partidas_compartidas').select('id, juego, gana, limite, ronda, terminada').eq('estado', 'terminada'));
    const copiadas = new Set(leer('gaia-copiadas', []));
    for (const p of terminadas.filter(x => !copiadas.has(x.id))) {
      const id = await idDeCopia(p.id, uid);
      const [participantes, puntos] = await Promise.all([
        datosDe(nube.from('participantes').select('user_id, nombre').eq('partida', p.id).order('posicion')),
        leerPuntos(p.id),
      ]);
      const juego = participantes.some(x => x.user_id === uid);   // el anfitrión puede no haber jugado
      const yaEsta = historial.some(x => x.id === id) || leer('gaia-borradas', []).includes(id);
      if (juego && !yaEsta) {
        historial.push(partidaParaHistorial(p, participantes, puntos, id));
        copio = true;
      }
      listas.push(p.id);
    }
  } catch { /* no frena la sincronización de lo demás: se reintenta en la próxima */ }
  if (copio) {
    historial.sort((a, b) => claveFecha(b) - claveFecha(a));
    localStorage.setItem('gaia-historial', JSON.stringify(historial));
  }
  return { copio, listas };
}

// El mismo formato que guarda terminar() en anotador.js
function partidaParaHistorial(p, participantes, puntos, id) {
  const fin = new Date(p.terminada);
  const copia = {
    juego: p.juego, jugadores: participantes.map(x => x.nombre), gana: p.gana, limite: p.limite ?? 0, ronda: p.ronda,
    puntos: puntos.map(x => ({ j: x.jugador, r: x.ronda, n: x.n })),
    fecha: fin.toLocaleDateString('es-AR'), id, creada: fin.getTime(), compartida: p.id,
  };
  copia.ganador = ganadores(copia).map(i => copia.jugadores[i]).join(' y ');
  return copia;
}

// La tabla partidas no admite el mismo id en dos cuentas. Este sale de la partida y la cuenta:
// es distinto para cada jugador y siempre igual en todos sus celus, así no se duplica.
async function idDeCopia(compartida, uid) {
  const resumen = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${compartida}:${uid}`))).slice(0, 16);
  resumen[6] = (resumen[6] & 0x0f) | 0x80;   // marcas de formato de un UUID
  resumen[8] = (resumen[8] & 0x3f) | 0x80;
  const h = [...resumen].map(b => b.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}
