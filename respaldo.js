// Todo lo que la app guarda en el celu. Si agregamos datos nuevos, se suman acá.
const TIPOS_RESPALDO = {
  'gaia-propios': 'array', 'gaia-historial': 'array', 'gaia-amigos': 'array',
  'gaia-marcas': 'object', 'gaia-datos': 'object', 'gaia-notas': 'object',
  'gaia-yo': 'string', 'gaia-partida': 'any',
};

function armarRespaldo() {
  const datos = {};
  for (const k of Object.keys(TIPOS_RESPALDO)) {
    const v = localStorage.getItem(k);
    if (v !== null) datos[k] = JSON.parse(v);
  }
  return { app: 'gaia-games', version: 1, fecha: new Date().toISOString(), datos };
}

// Devuelve un texto de error, o null si el respaldo es válido
function validarRespaldo(r) {
  if (r?.app !== 'gaia-games' || typeof r.datos !== 'object' || r.datos === null) {
    return 'Ese archivo no parece un respaldo de Gaia Games.';
  }
  for (const [k, v] of Object.entries(r.datos)) {
    const tipo = TIPOS_RESPALDO[k];
    if (!tipo) continue;
    const bien = tipo === 'any' || (tipo === 'array' ? Array.isArray(v) : tipo === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : typeof v === tipo);
    if (!bien) return 'El respaldo está dañado o es de otra versión.';
  }
  return null;
}

// Reemplaza los datos del celu por los del respaldo
function aplicarRespaldo(r) {
  localStorage.setItem('gaia-sucio', '1');   // para que se sincronice con la nube
  for (const k of Object.keys(TIPOS_RESPALDO)) {
    if (k in r.datos) localStorage.setItem(k, JSON.stringify(r.datos[k]));
    else localStorage.removeItem(k);
  }
  // Se olvida qué partidas ya se habían subido: si no, las recuperadas parecen borradas desde otro celu
  localStorage.removeItem('gaia-subidas');
}

function archivoRespaldo() {
  const dia = new Date().toISOString().slice(0, 10);
  return new File([JSON.stringify(armarRespaldo())], `gaia-games-respaldo-${dia}.json`, { type: 'application/json' });
}

function seccionRespaldo() {
  const caja = crear('div');
  const aviso = crear('p', '', 'aviso');
  const ultimo = crear('p');
  const mostrarUltimo = () => ultimo.textContent = 'Último respaldo: ' + (localStorage.getItem('gaia-ultimo-respaldo') ?? 'todavía no hiciste ninguno');
  const marcar = () => { localStorage.setItem('gaia-ultimo-respaldo', new Date().toLocaleDateString('es-AR')); mostrarUltimo(); };
  mostrarUltimo();

  const guardarArchivoBtn = crear('button', 'Guardar respaldo', 'ancho activo', () => {
    const f = archivoRespaldo();
    const url = URL.createObjectURL(f);
    const a = crear('a');
    a.href = url; a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    marcar();
    aviso.textContent = 'Listo: buscá el archivo en tus Descargas.';
  });

  caja.append(crear('h2', 'Respaldo de tus datos'),
    crear('p', 'Guarda tus marcas, amigos, partidas y notas en un archivo. Si cambiás de celu o se borran los datos, lo restaurás desde acá.'),
    ultimo, guardarArchivoBtn);

  const probe = new File(['{}'], 'a.json', { type: 'application/json' });
  if (navigator.canShare?.({ files: [probe] })) {
    caja.append(crear('button', 'Compartir respaldo (WhatsApp, Drive…)', 'ancho', async () => {
      try { await navigator.share({ files: [archivoRespaldo()], title: 'Respaldo de Gaia Games' }); marcar(); }
      catch (e) { if (e.name !== 'AbortError') aviso.textContent = 'No se pudo compartir. Probá con «Guardar respaldo».'; }
    }));
  }

  const entrada = crear('input');
  entrada.type = 'file';
  entrada.accept = '.json,application/json';
  entrada.hidden = true;
  entrada.onchange = async () => {
    const archivo = entrada.files[0];
    entrada.value = '';
    if (!archivo) return;
    let r;
    try { r = JSON.parse(await archivo.text()); } catch { r = null; }
    const error = validarRespaldo(r);
    if (error) { aviso.textContent = error; return; }
    const fecha = new Date(r.fecha);
    const cuando = isNaN(fecha) ? 'una fecha desconocida' : fecha.toLocaleDateString('es-AR');
    const partidas = r.datos['gaia-historial']?.length ?? 0;
    const cantAmigos = r.datos['gaia-amigos']?.length ?? 0;
    const conCuenta = localStorage.getItem('gaia-dueno') ? ' Las partidas que ya están guardadas en tu cuenta no se borran: se suman a las del respaldo.' : '';
    if (!confirm(`Este respaldo es del ${cuando} y tiene ${partidas} partidas y ${cantAmigos} amigos.\n\nVa a REEMPLAZAR lo que hay ahora en este celu.${conCuenta} ¿Continuar?`)) return;
    aplicarRespaldo(r);
    location.reload();
  };
  caja.append(crear('button', 'Restaurar desde un archivo', 'ancho', () => entrada.click()), entrada, aviso);
  return caja;
}
