// Hojas de ayuda memoria: una imagen vertical por juego, guardadas en la carpeta ayudas.
// Para sumar un juego: poné su imagen en la carpeta y agregá una línea acá.
const AYUDAS = {
  'Flip 7': 'ayudas/flip-7.jpg',
};

const capa = crear('div', '', 'ayuda');
capa.hidden = true;
capa.setAttribute('role', 'dialog');
document.body.append(capa);

function abrirAyuda(juego) {
  const img = crear('img');
  img.src = AYUDAS[juego];
  img.alt = `Ayuda memoria de ${juego}`;
  capa.replaceChildren(crear('button', '✕', 'cerrar', cerrarAyuda), img);
  capa.hidden = false;
  capa.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  empujar('ayuda');
}
function cerrarAyudaBajo() { capa.hidden = true; document.body.style.overflow = ''; }
function cerrarAyuda() { volver(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !capa.hidden) cerrarAyuda(); });
