// Pantalla de detalle de un juego, y links para compartirlo
let fichaActual = null;   // { juego, externo } mientras hay una ficha abierta

const textoJugadores = d => d.min && d.max ? (d.min === d.max ? d.min : `${d.min}-${d.max}`) : '–';
const textoTiempo = d => {
  if (d.tmin && d.tmax && d.tmin !== d.tmax) return `${d.tmin}-${d.tmax} min`;
  return d.tiempo ? `${d.tiempo} min` : '–';
};

function abrirFicha(juego, externo) {
  fichaActual = { juego, externo };
  const d = externo ?? datos[juego];
  const zona = $('#ficha');
  const aviso = crear('p', '', 'aviso');
  zona.replaceChildren(crear('button', 'Volver', 'ancho activo', cerrarFicha));

  const foto = d?.foto || d?.img;
  if (foto) {
    const img = crear('img', '', 'portada');
    img.src = foto; img.alt = `Tapa de ${juego}`;
    zona.append(img);
  }
  zona.append(crear('h2', juego));

  if (d) {
    const marcador = crear('div', '', 'marcador');
    const lineas = crear('div');
    lineas.append(
      crear('p', d.rank ? `#${d.rank} en el ranking de BGG` : 'Sin ranking en BGG'),
      crear('p', [d.votos ? `${d.votos} votos` : '', d.anio].filter(Boolean).join(' · ')));
    marcador.append(crear('div', d.nota ? d.nota.toFixed(1) : '–', 'nota'), lineas);
    zona.append(marcador);
    const chips = crear('div', '', 'cifras');
    [['Jugadores', textoJugadores(d)], ['Duración', textoTiempo(d)], ['Edad', d.edad ? `${d.edad}+` : '–'],
     ['Complejidad', d.peso ? `${d.peso.toFixed(2)} / 5` : '–']].forEach(([t, v]) => {
      const c = crear('div');
      c.append(crear('small', t), crear('strong', v));
      chips.append(c);
    });
    zona.append(chips);
  } else {
    zona.append(sinBGG.includes(juego)
      ? crear('button', 'Buscar este juego en BGG', 'ancho', () => { cerrarFicha(); elegirBGG(juego); })
      : crear('p', 'Todavía no hay datos de BGG para este juego.', 'aviso'));
  }

  // Lo tengo / Lo quiero
  const estados = crear('div', '', 'fila');
  const botones = {};
  const pintar = () => Object.entries(botones).forEach(([tipo, b]) => {
    const activo = !!marcas[juego]?.[tipo];
    b.className = activo ? tipo : '';
    b.setAttribute('aria-pressed', activo);
  });
  for (const [tipo, etiqueta] of [['tengo', 'Lo tengo'], ['quiero', 'Lo quiero']]) {
    botones[tipo] = crear('button', etiqueta, '', () => { marcarDesdeFicha(juego, tipo, externo); pintar(); });
    estados.append(botones[tipo]);
  }
  pintar();
  zona.append(estados, crear('button', 'Reglas y resumen', 'ancho', () => abrirReglas(juego)));
  if (typeof AYUDAS !== 'undefined' && AYUDAS[juego]) zona.append(crear('button', 'Ayuda memoria', 'ancho', () => abrirAyuda(juego)));
  const video = notas[juego]?.video;
  if (/^https?:\/\//.test(video ?? '')) {
    const a = crear('a', 'Ver video', 'boton-link');
    a.href = video; a.target = '_blank'; a.rel = 'noopener';
    zona.append(a);
  }
  if (d?.id) zona.append(crear('button', 'Compartir este juego', 'ancho', async () => { aviso.textContent = await compartirJuego(juego, d); }));
  zona.append(aviso);

  if (d?.desc) zona.append(crear('h3', 'Descripción'), crear('p', d.desc, 'desc'));
  if (d && !externo) {
    zona.append(crear('button', 'Actualizar datos de BGG', 'chico', async e => {
      e.target.textContent = 'Actualizando…';
      try { datos[juego] = await traerJuego(d.id); guardar('gaia-datos', datos); abrirFicha(juego); }
      catch (err) { e.target.textContent = 'No se pudo: ' + (err.message ?? err); }
    }));
  }
  if (d) zona.append(crear('p', 'Datos: BoardGameGeek', 'aviso'));
  mostrarPantalla('#ficha');
}

function cerrarFicha() {
  fichaActual = null;
  mostrarPantalla(null);
  dibujar();
}

// Si el juego no estaba en la ludoteca (viene de un link), se agrega al marcarlo
function marcarDesdeFicha(nombre, tipo, externo) {
  if (externo && ![...BASE, ...propios].includes(nombre)) {
    propios.push(nombre);
    guardar('gaia-propios', propios);
    datos[nombre] = externo;
    guardar('gaia-datos', datos);
  }
  alternarEstado(nombre, tipo);
  dibujar();
}

async function compartirJuego(nombre, d) {
  const url = `${location.origin}${location.pathname}?juego=${d.id}`;
  const texto = `Che, mirá este juego: ${nombre}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Gaia Games', text: texto, url }); return ''; }
    catch (e) { if (e.name === 'AbortError') return ''; }
  }
  try { await navigator.clipboard.writeText(`${texto} ${url}`); return 'Link copiado. Pegalo en un mensaje.'; }
  catch { return 'Copiá este link: ' + url; }
}

// Link recibido: ?juego=ID
async function abrirFichaPorId(id) {
  const conocido = Object.keys(datos).find(j => String(datos[j].id) === id);
  if (conocido) { abrirFicha(conocido); return; }
  const zona = $('#ficha');
  zona.replaceChildren(crear('p', 'Abriendo el juego…', 'aviso'));
  mostrarPantalla('#ficha');
  try {
    const d = await traerJuego(id);
    abrirFicha(d.nombre ?? 'Juego', d);
  } catch (e) {
    zona.replaceChildren(crear('button', 'Volver', 'ancho activo', cerrarFicha),
      crear('p', 'No se pudo abrir el juego: ' + (e.message ?? e), 'aviso'));
  }
}
const juegoLink = new URLSearchParams(location.search).get('juego');
if (juegoLink && /^\d+$/.test(juegoLink)) {
  history.replaceState(null, '', location.pathname);
  abrirFichaPorId(juegoLink);
}
