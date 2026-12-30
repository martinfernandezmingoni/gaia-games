// Fichas de reglas escritas con nuestras palabras. Para sumar un juego, copiá un bloque y cambiá el texto.
const REGLAS = {
  'Catan': {
    resumen: [
      'De 3 a 4 jugadores construyen caminos, poblados y ciudades en una isla hecha de hexágonos que producen recursos: madera, ladrillo, lana, trigo y mineral. Gana quien llega primero a 10 puntos de victoria.',
      'En tu turno tirás los dados y todos cobran recursos de los hexágonos con ese número que toquen sus construcciones. Después podés comerciar con otros jugadores o con el banco, y construir o comprar cartas de desarrollo.',
      'Si sale un 7 no se cobra: quien tenga más de 7 cartas descarta la mitad, y quien tiró mueve el ladrón y le roba una carta a alguien.',
    ],
    claves: [
      'Camino: madera + ladrillo. Poblado: madera + ladrillo + lana + trigo (1 punto).',
      'Ciudad: 3 minerales + 2 trigos, mejora un poblado (2 puntos).',
      'Carta de desarrollo: mineral + lana + trigo.',
      'Camino más largo (5 o más): 2 puntos. Ejército más grande (3 o más caballeros): 2 puntos.',
      'Los poblados nuevos deben quedar separados al menos por dos caminos de otro poblado.',
    ],
  },
  'Flip 7': {
    resumen: [
      'Juego de cartas de arriesgar. En cada ronda, en tu turno elegís entre pedir otra carta o plantarte y quedarte con lo que tenés.',
      'Si te sale un número que ya tenés, te pasás y esa ronda sumás cero. Si juntás 7 números distintos hacés «Flip 7», terminás la ronda y ganás un bono.',
      'Al final de cada ronda se suman los puntos de las cartas de cada jugador y se anotan. La partida termina cuando alguien llega a 200 puntos o más, y gana quien tenga más.',
    ],
    claves: [
      'Pedir carta o plantarse: si te plantás, guardás los puntos de la ronda.',
      'Número repetido: te pasás y perdés los puntos de esa ronda.',
      '7 números distintos: «Flip 7», bono extra y fin de la ronda.',
      'Hay cartas de acción y de bonificación que cambian la ronda; leelas al repartir.',
      'Se juega hasta llegar a 200 puntos.',
    ],
  },
  'Carcassonne': {
    resumen: [
      'De 2 a 5 jugadores arman el mapa colocando fichas de a una: caminos, ciudades, monasterios y campos. Cada jugador puede poner seguidores en lo que acaba de construir para ganar puntos.',
      'En tu turno sacás una ficha, la ponés pegada a las demás de modo que los bordes coincidan, y opcionalmente colocás un seguidor en ella. Cuando algo se completa, se puntúa y el seguidor vuelve a tu mano.',
    ],
    claves: [
      'Camino completo: 1 punto por ficha.',
      'Ciudad completa: 2 puntos por ficha y 2 por cada escudo. Si queda incompleta al final, 1 punto por ficha y por escudo.',
      'Monasterio completo: 9 puntos, la ficha propia más las 8 de alrededor.',
      'Campos: puntúan solo al final, 3 puntos por cada ciudad completa que toquen.',
      'Cada jugador tiene 7 seguidores: no los gastes todos al principio.',
    ],
  },
  'Ticket to Ride': {
    resumen: [
      'Cada jugador construye rutas de trenes entre ciudades de un mapa para cumplir billetes de destino secretos.',
      'En tu turno hacés una sola de estas tres cosas: robar cartas de vagón, reclamar una ruta jugando cartas del color y la cantidad que pide, o robar billetes de destino.',
      'Cuando alguien se queda con 2 vagones o menos, todos juegan un último turno y se cuentan los puntos.',
    ],
    claves: [
      'Robar cartas de vagón: 2 por turno. Si tomás una locomotora a la vista, es la única carta del turno.',
      'Billetes de destino: se roban 3 y hay que quedarse con al menos 1.',
      'Los billetes cumplidos suman puntos; los incumplidos restan.',
      'Las rutas largas dan más puntos. En el juego base, la ruta continua más larga da 10 extra.',
    ],
  },
  'Splendor': {
    resumen: [
      'De 2 a 4 jugadores son mercaderes de gemas. Con fichas de gemas comprás cartas de desarrollo que te dan puntos y un descuento permanente en compras futuras.',
      'En tu turno hacés una sola acción: tomar 3 gemas de colores distintos, tomar 2 gemas del mismo color, reservar una carta, o comprar una carta.',
      'Al final de tu turno, si tenés las cartas que pide un noble, se suma a tu mesa. Cuando alguien llega a 15 puntos, se termina la ronda y gana quien más tenga.',
    ],
    claves: [
      'Tomar 2 gemas iguales solo se puede si quedan al menos 4 de ese color.',
      'Reservar una carta te da una ficha de oro, que funciona como comodín.',
      'Máximo 10 fichas en la mano: si te pasás, devolvés las que sobren.',
      'Cada noble vale 3 puntos.',
    ],
  },
  'Uno': {
    resumen: [
      'Cada jugador recibe 7 cartas. En tu turno tirás una carta que coincida en color o en número con la última de la pila; si no tenés, robás una.',
      'Las cartas especiales saltean turnos, cambian el sentido, hacen robar cartas o cambian el color. Cuando te queda una sola carta, tenés que decir «Uno».',
    ],
    claves: [
      'Si te olvidás de decir «Uno» y te lo notan a tiempo, robás cartas de penalización.',
      'Gana la ronda quien se queda sin cartas.',
      'Hay variantes de la casa, como acumular los +2; poné de acuerdo a los jugadores antes de empezar.',
    ],
  },
};

let notas = leer('gaia-notas', {});   // { "Catan": { texto: "", video: "" } }

function abrirReglas(juego) {
  const zona = $('#reglas');
  const r = REGLAS[juego];
  const n = notas[juego] ?? { texto: '', video: '' };
  const guardarNota = () => { notas[juego] = n; guardar('gaia-notas', notas); };

  zona.replaceChildren(crear('button', 'Volver al juego', 'activo ancho', cerrarReglas), crear('h2', juego));
  if (typeof AYUDAS !== 'undefined' && AYUDAS[juego]) {
    zona.append(crear('button', 'Ayuda memoria', 'ancho activo', () => abrirAyuda(juego)));
  }

  if (r) {
    zona.append(crear('h3', 'Resumen'), ...r.resumen.map(p => crear('p', p)));
    const lista = crear('ul', '', 'claves');
    r.claves.forEach(c => lista.append(crear('li', c)));
    zona.append(crear('h3', 'Ayuda memoria'), lista);
  } else {
    zona.append(crear('p', 'Todavía no hay ficha de reglas para este juego. Mientras tanto, podés escribir tus propias notas acá abajo.'));
  }

  const video = crear('input');
  video.type = 'url';
  video.placeholder = 'Pegá el enlace a un video explicativo';
  video.value = n.video;
  const enlace = crear('div');
  const mostrar = () => {
    enlace.replaceChildren();
    if (/^https?:\/\//.test(n.video)) {
      const a = crear('a', 'Ver video', 'boton-link');
      a.href = n.video; a.target = '_blank'; a.rel = 'noopener';
      enlace.append(a);
    }
  };
  video.oninput = () => { n.video = video.value.trim(); guardarNota(); mostrar(); };
  mostrar();

  const texto = crear('textarea');
  texto.placeholder = 'Tus notas: variantes de la casa, trucos, dudas…';
  texto.rows = 5;
  texto.value = n.texto;
  texto.oninput = () => { n.texto = texto.value; guardarNota(); };

  zona.append(crear('h3', 'Video'), video, enlace, crear('h3', 'Mis notas'), texto);
  mostrarPantalla('#reglas');
}

function cerrarReglas() { volver(); }

// Muestra una sola pantalla a la vez; null vuelve a la ludoteca
function mostrarPantalla(id) {
  $('#reglas').hidden = id !== '#reglas';
  $('#ficha').hidden = id !== '#ficha';
  $('main').hidden = id !== null;
  if (id) $('#mi-ludoteca').hidden = true;   // la ficha también se abre desde ahí; al volver la muestra mostrarTab
  $('.barra').hidden = id !== null;
  window.scrollTo(0, 0);
}
