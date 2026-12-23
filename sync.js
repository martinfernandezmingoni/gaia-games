// Sincronización con la nube. Primero se guarda todo en el celu; esto lo copia a tu cuenta.
const CLAVES_AJUSTES = ['gaia-marcas', 'gaia-propios', 'gaia-amigos', 'gaia-notas', 'gaia-yo'];
const CLAVES_LOCALES = [...CLAVES_AJUSTES, 'gaia-historial', 'gaia-partida', 'gaia-borradas', 'gaia-base', 'gaia-sucio', 'gaia-dueno', 'gaia-ultima-sync', 'gaia-subidas', 'gaia-amigos-cuenta'];

let estadoSync = localStorage.getItem('gaia-ultima-sync') ? 'Sincronizado' : 'Sin sincronizar todavía';
let sincronizando = false;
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
  };
}

function ajustesLocales() {
  return { marcas: leer('gaia-marcas', {}), propios: leer('gaia-propios', []), amigos: leer('gaia-amigos', []), notas: leer('gaia-notas', {}), yo: leer('gaia-yo', '') };
}

function aplicarAjustes(d) {
  marcas = d.marcas ?? {}; propios = d.propios ?? []; amigos = d.amigos ?? []; notas = d.notas ?? {}; yo = d.yo ?? '';
  localStorage.setItem('gaia-marcas', JSON.stringify(marcas));
  localStorage.setItem('gaia-propios', JSON.stringify(propios));
  localStorage.setItem('gaia-amigos', JSON.stringify(amigos));
  localStorage.setItem('gaia-notas', JSON.stringify(notas));
  localStorage.setItem('gaia-yo', JSON.stringify(yo));
}

// Devuelve true si cambió algo en este celu
async function sincAjustes(uid) {
  const { data: remoto, error } = await nube.from('ajustes').select('datos, actualizado').eq('user_id', uid).maybeSingle();
  if (error) throw error;
  const base = localStorage.getItem('gaia-base');
  const mio = ajustesLocales();
  const hayDatos = mio.yo || mio.propios.length || mio.amigos.length || Object.keys(mio.marcas).length || Object.keys(mio.notas).length;
  const sucio = localStorage.getItem('gaia-sucio') === '1' || (!base && !!hayDatos);

  let resultado = mio, subir = false, cambio = false;
  if (!remoto) subir = true;
  else if (remoto.actualizado === base) subir = sucio;
  else if (!sucio) { resultado = remoto.datos; aplicarAjustes(resultado); cambio = true; }
  else { resultado = fusionar(mio, remoto.datos); aplicarAjustes(resultado); cambio = true; subir = true; }

  let nuevaBase = remoto?.actualizado;
  if (subir) {
    const { data, error: e } = await nube.from('ajustes').upsert({ user_id: uid, datos: resultado }).select('actualizado').single();
    if (e) throw e;
    nuevaBase = data.actualizado;
  }
  localStorage.setItem('gaia-base', nuevaBase);
  localStorage.removeItem('gaia-sucio');
  return cambio;
}

const claveFecha = p => p.creada ?? (() => {
  const [d, m, y] = (p.fecha ?? '').split('/').map(Number);
  return new Date(y, m - 1, d).getTime() || 0;
})();

async function sincPartidas(uid) {
  // 1) Borrar en la nube lo que borré acá
  const borradas = leer('gaia-borradas', []);
  if (borradas.length) {
    const { error } = await nube.from('partidas').delete().in('id', borradas).eq('user_id', uid);
    if (error) throw error;
    localStorage.removeItem('gaia-borradas');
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
  const subir = historial.filter(p => !enNube.has(p.id)).map(p => ({ id: p.id, user_id: uid, datos: p }));
  if (subir.length) {
    const { error: e } = await nube.from('partidas').upsert(subir);
    if (e) throw e;
  }
  localStorage.setItem('gaia-subidas', JSON.stringify(historial.map(p => p.id)));
  if (cambio) {
    historial.sort((a, b) => claveFecha(b) - claveFecha(a));
    localStorage.setItem('gaia-historial', JSON.stringify(historial));
  }
  return cambio;
}

function refrescarPantalla() {
  dibujar();
  traerPendientes();
  if (!$('#amigos').hidden) dibujarAmigos();
  if (!$('#historial').hidden) dibujarHistorial();
}

// Devuelve true si salió bien
async function sincronizar() {
  if (!nube || sincronizando || !navigator.onLine) return false;
  const { data: { session } } = await nube.auth.getSession();
  if (!session) return false;
  const uid = session.user.id;
  const dueno = localStorage.getItem('gaia-dueno');
  if (dueno && dueno !== uid) { ponerEstado('Este celu tiene datos de otra cuenta.'); return false; }

  sincronizando = true;
  ponerEstado('Sincronizando…');
  try {
    const a = await sincAjustes(uid);
    const b = await sincPartidas(uid);
    localStorage.setItem('gaia-dueno', uid);
    localStorage.setItem('gaia-ultima-sync', new Date().toISOString());
    ponerEstado('Sincronizado a las ' + new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }));
    if (a || b) refrescarPantalla();
    return true;
  } catch (e) {
    ponerEstado('No se pudo sincronizar: ' + (e.message ?? e));
    return false;
  } finally {
    sincronizando = false;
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
