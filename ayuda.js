// Cartas de ayuda memoria. Para sumar un juego, copiá el bloque de Flip 7 y cambiá los textos.
const AYUDAS = {
  'Flip 7': {
    meta: 'Meta: 200 puntos',
    sub: '7 números distintos = Flip 7: +15 puntos y fin de la ronda',
    secciones: [
      { titulo: '1. En tu turno', items: [
        ['Pedir carta', 'Robás una más. Si repetís un número, te pasás y esa ronda sumás 0.'],
        ['Pasar', 'Te plantás y guardás los puntos de tus cartas al final de la ronda.'],
      ] },
      { titulo: '2. Cartas de número', texto: 'Del 1 al 12 hay tantas copias como su valor: doce 12, tres 3, un 1. Valen lo que dice el número. El 0 tiene una sola copia y vale 0.' },
      { titulo: '3. Cartas de mejora (6)', fichas: ['+2', '+4', '+6', '+8', '+10', 'x2'],
        texto: 'Hay una copia de cada una. Las de más suman su valor al final. La x2 duplica solo la suma de tus números.' },
      { titulo: '4. Cartas de acción (9)', items: [
        ['Bloqueo (3)', 'Un jugador activo termina su ronda y suma lo que tiene. Si sos el único activo, te toca a vos.'],
        ['Vida extra (3)', 'Te salva de repetir un número y se descarta junto a él. Máximo 1 por jugador: si ya tenés una, se la das a otro jugador activo; si sos el único, se descarta.'],
        ['Saca tres (3)', 'Un jugador activo, vos o un rival, roba 3 cartas. Se frena si se pasa o hace Flip 7. Una Vida extra se usa normal; un Bloqueo u otro Saca tres solo se activan si no se pasó al sacar las 3.'],
      ] },
    ],
  },
};

const capa = crear('div', '', 'ayuda');
capa.hidden = true;
capa.setAttribute('role', 'dialog');
document.body.append(capa);

function abrirAyuda(juego) {
  const a = AYUDAS[juego];
  const carta = crear('article', '', 'carta');
  carta.append(crear('h2', juego), crear('p', a.meta, 'meta'), crear('p', a.sub, 'sub'));
  a.secciones.forEach(s => {
    const bloque = crear('section');
    bloque.append(crear('h3', s.titulo));
    if (s.texto) bloque.append(crear('p', s.texto));
    if (s.fichas) {
      const fila = crear('div', '', 'fichas');
      s.fichas.forEach(f => fila.append(crear('span', f)));
      bloque.append(fila);
    }
    (s.items ?? []).forEach(([t, d]) => {
      const it = crear('p', '', 'item');
      it.append(crear('strong', t + ': '), document.createTextNode(d));
      bloque.append(it);
    });
    carta.append(bloque);
  });
  capa.replaceChildren(crear('button', '✕', 'cerrar', cerrarAyuda), carta);
  capa.hidden = false;
  capa.scrollTop = 0;
  document.body.style.overflow = 'hidden';
}
function cerrarAyuda() { capa.hidden = true; document.body.style.overflow = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarAyuda(); });

dibujar(); // vuelve a dibujar la ludoteca para mostrar los botones de ayuda
