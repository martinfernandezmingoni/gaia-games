// Pantalla de bienvenida: aparece al abrir la app sin una sesión guardada en el celu.
// Acá no se guarda ninguna contraseña: de recordarla se encarga el navegador, si la persona quiere.
const CLAVE_SESION = /^sb-.+-auth-token$/;   // donde supabase.js guarda la sesión

// Mira lo guardado en vez de preguntar con getSession(): sin internet y con la sesión vencida,
// getSession() responde que no hay ninguna, aunque se renueva sola al volver la conexión.
const haySesionGuardada = () => Object.keys(localStorage).some(k => CLAVE_SESION.test(k));

const enBienvenida = () => document.body.classList.contains('en-bienvenida');

function mostrarBienvenida() {
  document.body.classList.add('en-bienvenida');   // estilos.css esconde todo lo demás
  $('#bienvenida').hidden = false;
  opcionesBienvenida();
}

function opcionesBienvenida() {
  const abrir = modo => { empujar('entrar'); formBienvenida(modo); };   // "atrás" vuelve a estas opciones
  $('#bienvenida').replaceChildren(
    crear('h2', '¡Te damos la bienvenida!'),
    crear('p', 'Con una cuenta guardás tus datos en la nube y jugás partidas compartidas con tus amigos.'),
    crear('button', 'Iniciar sesión', 'ancho activo', () => abrir('entrar')),
    crear('button', 'Crear cuenta', 'ancho', () => abrir('crear')),
    crear('button', 'Entrar como invitado', 'ancho', () => {
      sessionStorage.setItem('gaia-invitado', '1');   // para no volver a preguntar si la app se recarga sola
      cerrarBienvenida();
    }),
    crear('p', 'Como invitado, tus datos quedan solo en este celu. Podés crear la cuenta después, desde Perfil → Mis datos.', 'aviso'));
  window.scrollTo(0, 0);
}

function formBienvenida(modo) {
  const cuerpo = crear('div');
  $('#bienvenida').replaceChildren(crear('button', 'Volver', 'ancho', volver), cuerpo);
  if (!nube) {
    cuerpo.append(crear('p', 'No se pudo cargar la conexión con la nube. Volvé a abrir la app con internet, o entrá como invitado.', 'aviso'));
    return;
  }
  modoCuenta = modo;
  vistaEntrar(cuerpo, cerrarBienvenida);
}

function cerrarBienvenida() {
  document.body.classList.remove('en-bienvenida');
  $('#bienvenida').hidden = true;
  $('#bienvenida').replaceChildren();
  if (estadoActual().t === 'entrar') history.back();   // vuelve a dibujar la pantalla que estaba abajo
}

if (!haySesionGuardada() && !sessionStorage.getItem('gaia-invitado')) mostrarBienvenida();
