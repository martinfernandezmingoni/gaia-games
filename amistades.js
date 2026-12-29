let amistades = [];            // [{ otro, nombre, estado, enviada }]
let miCodigo = null;
let mensajeAmistades = '';

// Si alguien abre el link de un amigo (?amigo=CODIGO), guardamos el código para ofrecer la solicitud
const codigoLink = new URLSearchParams(location.search).get('amigo');
if (codigoLink) {
  localStorage.setItem('gaia-codigo-pendiente', codigoLink.trim().toUpperCase());
  history.replaceState(INICIO, '', location.pathname);
  irA('amigos');
}

async function rpc(nombre, args) {
  const { data, error } = await nube.rpc(nombre, args);
  if (error) throw error;
  return data;
}

function seccionAmistades() {
  const caja = crear('div', '', 'amistades');
  if (!nube) return caja;
  nube.auth.getSession().then(({ data }) => {
    if (data.session) dibujarAmistades(caja);
    else caja.append(crear('h2', 'Amigos con cuenta'), crear('p', 'Iniciá sesión arriba para agregar amigos con cuenta y ver sus ludotecas.'));
  });
  return caja;
}

function guardarCacheAmigos() {
  const nombres = amistades.filter(a => a.estado === 'aceptada').map(a => a.nombre);
  localStorage.setItem('gaia-amigos-cuenta', JSON.stringify(nombres));
  const recibidas = amistades.filter(a => a.estado === 'pendiente' && !a.enviada).length;
  const pestana = document.querySelector('[data-pantalla="amigos"]');
  if (pestana) pestana.textContent = recibidas ? `Amigos (${recibidas})` : 'Amigos';
}

async function dibujarAmistades(caja) {
  if (!caja.isConnected) return;
  try {
    const [lista, perfil] = await Promise.all([rpc('mis_amistades'), nube.from('profiles').select('codigo').maybeSingle()]);
    amistades = lista;
    miCodigo = perfil.data?.codigo ?? null;
    guardarCacheAmigos();
    pintarAmistades(caja);
  } catch (e) {
    caja.replaceChildren(crear('h2', 'Amigos con cuenta'), crear('p', 'No se pudieron cargar tus amigos: ' + (e.message ?? e), 'aviso'));
  }
}

function filaAmistad(texto, ...botones) {
  const f = crear('p', '', 'ficha resultado');
  f.append(crear('span', texto), ...botones);
  return f;
}

// Ejecuta una acción y vuelve a dibujar la sección
async function hacer(caja, accion, exito) {
  try { await accion(); if (exito) mensajeAmistades = exito; }
  catch (e) { mensajeAmistades = 'No se pudo completar: ' + (e.message ?? e); }
  dibujarAmistades(caja);
}

const RESPUESTAS = {
  enviada: 'Solicitud enviada. Cuando la acepte, van a ser amigos.',
  aceptada: '¡Ya son amigos!',
  ya_amigos: 'Ya son amigos.',
  ya_enviada: 'Ya le habías enviado una solicitud.',
  uno_mismo: 'Ese es tu propio código.',
  no_existe: 'No encontramos a nadie con ese código.',
};

async function compartirLink() {
  const url = `${location.origin}${location.pathname}?amigo=${miCodigo}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Gaia Games', text: 'Sumate a mi ludoteca en Gaia Games', url }); return 'Link compartido.'; }
    catch (e) { if (e.name === 'AbortError') return ''; }
  }
  try { await navigator.clipboard.writeText(url); return 'Link copiado. Pegalo en un mensaje.'; }
  catch { return 'Copiá este link: ' + url; }
}

function pintarAmistades(caja) {
  const aviso = crear('p', mensajeAmistades, 'aviso');
  mensajeAmistades = '';
  caja.replaceChildren(crear('h2', 'Amigos con cuenta'), aviso);

  // Código recibido por link
  const pendiente = localStorage.getItem('gaia-codigo-pendiente');
  if (pendiente) {
    const tarjeta = crear('p', 'Buscando el código del link…', 'ficha');
    caja.append(tarjeta);
    rpc('buscar_por_codigo', { cod: pendiente }).then(r => {
      localStorage.removeItem('gaia-codigo-pendiente');
      if (!r.length) { tarjeta.textContent = 'El link que abriste no corresponde a nadie, o es tu propio código.'; return; }
      tarjeta.replaceChildren(crear('span', `Abriste el link de ${r[0].nombre}. ¿Le enviás una solicitud de amistad?`));
      tarjeta.append(crear('button', 'Enviar solicitud', 'activo ancho', () =>
        hacer(caja, async () => { mensajeAmistades = RESPUESTAS[await rpc('enviar_solicitud', { cod: pendiente })]; }, null)));
    }).catch(() => { tarjeta.textContent = 'No se pudo revisar el link. Probá de nuevo con internet.'; });
  }

  // Compartir mi link y agregar por código
  if (miCodigo) {
    caja.append(crear('p', `Tu código: ${miCodigo}`),
      crear('button', 'Compartir mi link de amigo', 'ancho activo', async () => { aviso.textContent = await compartirLink(); }));
  }
  const form = crear('form');
  const entrada = crear('input');
  entrada.placeholder = 'Código de un amigo';
  entrada.autocapitalize = 'characters';
  entrada.setAttribute('aria-label', 'Código de un amigo');
  form.append(entrada, crear('button', 'Buscar'));
  form.onsubmit = async e => {
    e.preventDefault();
    const cod = entrada.value.trim().toUpperCase();
    if (!cod) return;
    try {
      const r = await rpc('buscar_por_codigo', { cod });
      if (!r.length) { aviso.textContent = 'No encontramos a nadie con ese código.'; return; }
      if (!confirm(`¿Enviar solicitud de amistad a ${r[0].nombre}?`)) return;
      hacer(caja, async () => { mensajeAmistades = RESPUESTAS[await rpc('enviar_solicitud', { cod })]; }, null);
    } catch (err) { aviso.textContent = 'No se pudo buscar: ' + (err.message ?? err); }
  };
  caja.append(form);

  const recibidas = amistades.filter(a => a.estado === 'pendiente' && !a.enviada);
  const enviadas = amistades.filter(a => a.estado === 'pendiente' && a.enviada);
  const amigosOk = amistades.filter(a => a.estado === 'aceptada');

  if (recibidas.length) caja.append(crear('h3', 'Solicitudes recibidas'));
  recibidas.forEach(a => caja.append(filaAmistad(`${a.nombre} quiere ser tu amigo`,
    crear('button', 'Aceptar', 'activo', () => hacer(caja, () => rpc('responder_solicitud', { de: a.otro, aceptar: true }), `Ahora ${a.nombre} es tu amigo.`)),
    crear('button', 'Rechazar', '', () => hacer(caja, () => rpc('responder_solicitud', { de: a.otro, aceptar: false }), 'Solicitud rechazada.')))));

  if (enviadas.length) caja.append(crear('h3', 'Esperando respuesta'));
  enviadas.forEach(a => caja.append(filaAmistad(a.nombre,
    crear('button', 'Cancelar', '', () => hacer(caja, () => rpc('quitar_amistad', { otro: a.otro }), 'Solicitud cancelada.')))));

  caja.append(crear('h3', 'Mis amigos con cuenta'));
  if (!amigosOk.length) caja.append(crear('p', 'Todavía no tenés amigos con cuenta. Compartí tu link o pedí su código.'));
  amigosOk.sort((x, y) => x.nombre.localeCompare(y.nombre)).forEach(a => caja.append(filaAmistad(a.nombre,
    crear('button', 'Ver ludoteca', 'activo', () => verLudoteca(a)),
    crear('button', 'Quitar', '', () => {
      if (confirm(`¿Quitar a ${a.nombre} de tus amigos? Dejan de ver sus ludotecas.`)) hacer(caja, () => rpc('quitar_amistad', { otro: a.otro }), `${a.nombre} ya no está en tus amigos.`);
    }))));
}

async function verLudoteca(amigo) {
  const zona = $('#amigos');
  empujar('amigo');
  const atras = crear('button', 'Volver', 'ancho activo', volver);
  zona.replaceChildren(atras, crear('h2', `Ludoteca de ${amigo.nombre}`), crear('p', 'Cargando…'));
  try {
    const d = await rpc('ludoteca_de', { amigo: amigo.otro });
    if (!d) { zona.replaceChildren(atras, crear('p', 'Ya no tenés acceso a esta ludoteca.')); return; }
    const juegos = tipo => Object.entries(d.marcas).filter(([, v]) => v[tipo]).map(([j]) => j).sort((a, b) => a.localeCompare(b));
    const lista = (titulo, items, nota) => {
      const bloque = [crear('h3', `${titulo} (${items.length})`)];
      if (!items.length) bloque.push(crear('p', 'Nada por ahora.'));
      items.forEach(j => bloque.push(crear('p', j + (nota(j) ? ` · ${nota(j)}` : ''), 'ficha')));
      return bloque;
    };
    zona.replaceChildren(atras, crear('h2', `Ludoteca de ${d.nombre}`),
      ...lista('Tiene', juegos('tengo'), j => marcas[j]?.tengo ? 'vos también' : ''),
      ...lista('Quiere', juegos('quiero'), j => marcas[j]?.tengo ? '¡vos lo tenés!' : ''));
  } catch (e) {
    zona.replaceChildren(atras, crear('p', 'No se pudo cargar: ' + (e.message ?? e), 'aviso'));
  }
}

// Mantiene al día el aviso de solicitudes en la pestaña, aunque no estés en Amigos
let ultimaRevision = 0;
async function revisarSolicitudes() {
  if (!nube || !navigator.onLine || Date.now() - ultimaRevision < 30000) return;
  ultimaRevision = Date.now();
  const { data: { session } } = await nube.auth.getSession();
  if (!session) return;
  try { amistades = await rpc('mis_amistades'); guardarCacheAmigos(); } catch { /* sin conexión: se reintenta luego */ }
}
if (nube) {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisarSolicitudes(); });
  window.addEventListener('online', revisarSolicitudes);
  revisarSolicitudes();
}
