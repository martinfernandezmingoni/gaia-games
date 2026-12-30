// Sincronización con la nube. Primero se guarda todo en el celu; esto lo copia a tu cuenta.
const CLAVES_AJUSTES = ['gaia-marcas', 'gaia-propios', 'gaia-amigos', 'gaia-notas', 'gaia-yo', 'gaia-copiadas'];
const CLAVES_LOCALES = [...CLAVES_AJUSTES, 'gaia-historial', 'gaia-partida', 'gaia-borradas', 'gaia-base', 'gaia-sucio', 'gaia-dueno', 'gaia-ultima-sync', 'gaia-subidas', 'gaia-amigos-cuenta'];

let estadoSync = localStorage.getItem('gaia-ultima-sync') ? 'Sincronizado' : 'Sin sincronizar todavía';
let sincronizando = false;
let repetirSync = false;   // pidieron sincronizar mientras ya había una en curso
let temporizador = null;
let ultimoIntento = 0;

function ponerEstado(texto) {
  estadoSync = texto;
  const e = document.getElementById('estado-sync');
  if (e) e.textContent = texto;
}

// app.js avisa acá cada vez que se guarda algo
function avisarCambio(clave) {
  if (CLAVES_AJUSTES.includes(clave)) localStorage.setItem('gaia-sucio', '1');
  if (clave === 'gaia-historial' || CLAVES_AJUSTES.includes(clave)) {
    clearTimeout(temporizador);
    temporizador = setTimeout(sincronizar, 3000);
  }
}

function registrarBorrada(id) {
  if (!id || !localStorage.getItem('gaia-dueno')) return;
  const b = leer('gaia-borradas', []);
  b.push(id);
  localStorage.setItem('gaia-borradas', JSON.stringify(b));
}

const unir = (a, b) => [...new Set([...(a ?? []), ...(b ?? [])])];
function fusionar(mio, remoto) {
  return {
    marcas: { ...(remoto.marcas ?? {}), ...mio.marcas },
    propios: unir(mio.propios, remoto.propios),
    amigos: unir(mio.amigos, remoto.amigos),
    notas: { ...(remoto.notas ?? {}), ...mio.notas },
    yo: mio.yo || remoto.yo || '',
    copiadas: unir(mio.copiadas, remoto.copiadas),
  };
}

function ajustesLocales() {
  return { marcas: leer('gaia-marcas', {}), propios: leer('gaia-propios', []), amigos: leer('gaia-amigos', []), notas: leer('gaia-notas', {}), yo: leer('gaia-yo', ''), copiadas: leer('gaia-copiadas', []) };
}

function aplicarAjustes(d) {
  marcas = d.marcas ?? {}; propios = d.propios ?? []; amigos = d.amigos ?? []; notas = d.notas ?? {}; yo = d.yo ?? '';
  localStorage.setItem('gaia-marcas', JSON.stringify(marcas));
  localStorage.setItem('gaia-propios', JSON.stringify(propios));
  localStorage.setItem('gaia-amigos', JSON.stringify(amigos));
  localStorage.setItem('gaia-notas', JSON.stringify(notas));
  localStorage.setItem('gaia-yo', JSON.stringify(yo));
  // Solo se suman, nunca se sacan: un celu con una versión vieja puede subir los ajustes sin esta lista
  localStorage.setItem('gaia-copiadas', JSON.stringify(unir(leer('gaia-copiadas', []), d.copiadas)));
}

// Devuelve true si cambió algo en este celu
async function sincAjustes(uid) {
  const { data: remoto, error } = await nube.from('ajustes').select('datos, actualizado').eq('user_id', uid).maybeSingle();
  if (error) throw error;
  const base = localStorage.getItem('gaia-base');
  const mio = ajustesLocales();
  const hayDatos = mio.yo || mio.propios.length || mio.amigos.length || mio.copiadas.length || Object.keys(mio.marcas).length || Object.keys(mio.notas).length;
  const sucio = localStorage.getItem('gaia-sucio') === '1' || (!base && !!hayDatos);

  let resultado = mio, subir = false, cambio = false;
  if (!remoto) subir = true;
  else if (remoto.actualizado === base) subir = sucio;
  else if (!sucio) { resultado = remoto.datos; aplicarAjustes(resultado); cambio = true; }
  else { resultado = fusionar(mio, remoto.datos); aplicarAjustes(resultado); cambio = true; subir = true; }

  let nuevaBase = remoto?.actualizado;
  const antes = JSON.stringify(ajustesLocales());
  if (subir) {
    const { data, error: e } = await nube.from('ajustes').upsert({ user_id: uid, datos: resultado }).select('actualizado').single();
    if (e) throw e;
    nuevaBase = data.actualizado;
  }
  localStorage.setItem('gaia-base', nuevaBase);
  // Si cambiaste algo mientras se subía, sigue marcado como pendiente para la próxima
  if (JSON.stringify(ajustesLocales()) === antes) localStorage.removeItem('gaia-sucio');
  return cambio;
}

const claveFecha = p => p.creada ?? (() => {
  const [d, m, y] = (p.fecha ?? '').split('/').map(Number);
  return new Date(y, m - 1, d).getTime() || 0;
})();

// Sube partidas nuevas y devuelve los id que quedaron en la nube.
// Un respaldo de otra cuenta trae id que ya son de ella: esas partidas se guardan en la tuya con un id nuevo.
async function subirPartidas(uid, nuevas) {
  if (!nuevas.length) return [];
  const filas = nuevas.map(p => ({ id: p.id, user_id: uid, datos: p }));
  // Las que ya existen se saltean, en vez de rechazar todo el envío
  const { data: subidas, error } = await nube.from('partidas').upsert(filas, { ignoreDuplicates: true }).select('id');
  if (error) throw error;
  const listas = new Set(subidas.map(f => f.id));
  if (filas.every(f => listas.has(f.id))) return [...listas];

  // Las salteadas pueden ser mías (las subió recién otro celu) o de otra cuenta
  const { data: mias, error: e1 } = await nube.from('partidas').select('id').eq('user_id', uid);
  if (e1) throw e1;
  mias.forEach(f => listas.add(f.id));
  const ajenas = nuevas.filter(p => !listas.has(p.id));
  // "origen" recuerda el id anterior, para no duplicarlas si se restaura el mismo respaldo otra vez
  const yaCopiadas = new Set(historial.map(p => p.origen).filter(Boolean));
  const copiar = ajenas.filter(p => !yaCopiadas.has(p.id)).map(p => ({ p, id: crypto.randomUUID(), origen: p.id }));
  if (copiar.length) {
    const { error: e2 } = await nube.from('partidas').upsert(copiar.map(({ p, id, origen }) => ({ id, user_id: uid, datos: { ...p, id, origen } })));
    if (e2) throw e2;
  }
  const borradas = leer('gaia-borradas', []);
  copiar.forEach(({ p, id, origen }) => {
    p.id = id; p.origen = origen;
    listas.add(id);
    if (borradas.includes(origen)) registrarBorrada(id);   // la borraste mientras se subía
  });
  ajenas.filter(p => yaCopiadas.has(p.id)).forEach(p => {
    const i = historial.indexOf(p);
    if (i >= 0) historial.splice(i, 1);
  });
  localStorage.setItem('gaia-historial', JSON.stringify(historial));
  return [...listas];
}

async function sincPartidas(uid) {
  // 1) Borrar en la nube lo que borré acá
  const borradas = leer('gaia-borradas', []);
  if (borradas.length) {
    const { error } = await nube.from('partidas').delete().in('id', borradas).eq('user_id', uid);
    if (error) throw error;
    // Se conservan las que hayas borrado mientras tanto
    localStorage.setItem('gaia-borradas', JSON.stringify(leer('gaia-borradas', []).filter(id => !borradas.includes(id))));
  }
  // 2) Traer lo que hay en la nube
  const { data: filas, error } = await nube.from('partidas').select('id, datos').eq('user_id', uid);
  if (error) throw error;
  const enNube = new Map(filas.map(f => [f.id, f.datos]));

  let cambio = false;
  historial.forEach(p => { if (!p.id) { p.id = crypto.randomUUID(); cambio = true; } });
  // Las que este celu ya había subido y ya no están en la nube se borraron desde otro celu
  const subidas = new Set(leer('gaia-subidas', []));
  for (let i = historial.length - 1; i >= 0; i--) {
    if (subidas.has(historial[i].id) && !enNube.has(historial[i].id)) { historial.splice(i, 1); cambio = true; }
  }
  const locales = new Set(historial.map(p => p.id));
  for (const [id, d] of enNube) if (!locales.has(id)) { historial.push({ ...d, id }); cambio = true; }

  // 3) Subir lo que la nube no tiene
  const subir = historial.filter(p => !enNube.has(p.id));
  const pedidas = new Set(subir.map(p => p.id));
  const nuevas = await subirPartidas(uid, subir);
  if (subir.some(p => !pedidas.has(p.id)) || subir.some(p => !historial.includes(p))) cambio = true;
  // Solo las que están de verdad en la nube: una partida terminada durante la subida todavía no lo está
  localStorage.setItem('gaia-subidas', JSON.stringify(unir([...enNube.keys()], nuevas)));
  if (cambio) {
    historial.sort((a, b) => claveFecha(b) - claveFecha(a));
    localStorage.setItem('gaia-historial', JSON.stringify(historial));
  }
  return cambio;
}

function refrescarPantalla() {
  dibujar();
  traerPendientes();
  if (!$('#perfil').hidden) dibujarPerfil();
  if (!$('#mis-datos').hidden) dibujarMisDatos();
  if (!$('#amigos').hidden && estadoActual().t !== 'amigo') dibujarAmigos();
  if (!$('#historial').hidden) dibujarHistorial();
}

// Devuelve true si salió bien y no quedaron ajustes sin subir
async function sincronizar() {
  if (sincronizando) { repetirSync = true; return false; }
  if (!nube || !navigator.onLine) return false;
  const { data: { session } } = await nube.auth.getSession();
  if (!session) return false;
  const uid = session.user.id;
  const dueno = localStorage.getItem('gaia-dueno');
  if (dueno && dueno !== uid) { ponerEstado('Este celu tiene datos de otra cuenta.'); return false; }

  sincronizando = true;
  ponerEstado('Sincronizando…');
  try {
    let a = await sincAjustes(uid);
    // Va después de los ajustes, que traen cuáles ya se copiaron desde otro celu
    const compartidas = typeof copiarCompartidas === 'function' ? await copiarCompartidas(uid) : { copio: false, listas: [] };
    const b = await sincPartidas(uid);
    // Se anotan recién cuando la copia está en la nube: si algo falla antes, se reintenta
    if (compartidas.listas.length) {
      localStorage.setItem('gaia-copiadas', JSON.stringify(unir(leer('gaia-copiadas', []), compartidas.listas)));
      localStorage.setItem('gaia-sucio', '1');
      a = await sincAjustes(uid) || a;
    }
    localStorage.setItem('gaia-dueno', uid);
    localStorage.setItem('gaia-ultima-sync', new Date().toISOString());
    ponerEstado('Sincronizado a las ' + new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }));
    if (a || b || compartidas.copio) refrescarPantalla();
    return localStorage.getItem('gaia-sucio') !== '1';
  } catch (e) {
    ponerEstado('No se pudo sincronizar: ' + (e.message ?? e));
    return false;
  } finally {
    sincronizando = false;
    if (repetirSync) {
      repetirSync = false;
      clearTimeout(temporizador);
      temporizador = setTimeout(sincronizar, 3000);
    }
  }
}

function borrarDatosLocales() {
  CLAVES_LOCALES.forEach(k => localStorage.removeItem(k));
}

// Al iniciar sesión: si el celu tenía datos de otra cuenta, se pide permiso para reemplazarlos
async function entrarSeguro(usuario) {
  const dueno = localStorage.getItem('gaia-dueno');
  if (dueno && dueno !== usuario.id) {
    if (!confirm('Este celu tiene datos de otra cuenta. Para entrar se van a reemplazar por los de tu cuenta. ¿Continuar?')) {
      await nube.auth.signOut();
      return false;
    }
    borrarDatosLocales();
    location.reload();
    return false;
  }
  return true;
}

async function cerrarSesionSegura() {
  const bien = await sincronizar();
  if (!bien && !confirm('No se pudo sincronizar ahora. Si cerrás sesión, se pueden perder los cambios que no se subieron. ¿Cerrar igual?')) return;
  if (!confirm('Se cierra la sesión y se borra de este celu la copia de tus datos. Siguen guardados en tu cuenta. ¿Continuar?')) return;
  await nube.auth.signOut();
  borrarDatosLocales();
  location.reload();
}

// Sincronizaciones automáticas: al abrir, al volver a la app y al recuperar internet
function autoSincronizar() {
  if (Date.now() - ultimoIntento < 30000) return;
  ultimoIntento = Date.now();
  sincronizar();
}
if (nube) {
  window.addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSincronizar(); });
  autoSincronizar();
}
