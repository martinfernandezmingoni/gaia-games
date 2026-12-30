// Conexión con Supabase. Estas dos claves son públicas y están pensadas para ir en la app.
const SUPABASE_URL = 'https://yvwvvpbonohweuceosfx.supabase.co';
const SUPABASE_CLAVE = 'sb_publishable_mTVShYhWtY0i3rJCPtl2ww_6fUqbxHH';
const nube = window.supabase?.createClient(SUPABASE_URL, SUPABASE_CLAVE) ?? null;

// La sesión queda guardada en el celu y se renueva sola. Si el servidor la dio de baja, se vuelve a la bienvenida
if (nube && haySesionGuardada()) nube.auth.getSession().then(() => { if (!haySesionGuardada()) mostrarBienvenida(); });

let modoCuenta = 'entrar';   // 'entrar' o 'crear'

function traducirError(mensaje) {
  const m = (mensaje ?? '').toLowerCase();
  if (m.includes('invalid login')) return 'Correo o contraseña incorrectos.';
  if (m.includes('already registered')) return 'Ese correo ya tiene una cuenta. Probá iniciar sesión.';
  if (m.includes('at least')) return 'La contraseña tiene que tener al menos 6 caracteres.';
  if (m.includes('valid email') || m.includes('invalid format')) return 'Revisá que el correo esté bien escrito.';
  if (m.includes('rate limit')) return 'Demasiados intentos. Esperá un rato y probá de nuevo.';
  if (m.includes('fetch') || m.includes('network')) return 'No hay conexión con internet.';
  return 'No se pudo completar: ' + mensaje;
}

function seccionCuenta() {
  const caja = crear('div', '', 'cuenta');
  caja.append(crear('h2', 'Mi cuenta'));
  if (!nube) {
    caja.append(crear('p', 'No se pudo cargar la conexión con la nube. Abrí la app con internet una vez.'));
    return caja;
  }
  const cuerpo = crear('div');
  caja.append(cuerpo);
  nube.auth.getSession().then(({ data }) => {
    if (data.session) vistaConectado(cuerpo, data.session.user);
    else if (haySesionGuardada()) cuerpo.append(crear('p', 'Tu sesión sigue iniciada, pero no hay conexión con internet para usarla. Tus datos se guardan en este celu y se sincronizan cuando vuelva.', 'aviso'));
    else vistaEntrar(cuerpo);
  });
  return caja;
}

async function vistaConectado(cuerpo, usuario) {
  cuerpo.replaceChildren(crear('p', `Conectado como ${usuario.email}`));
  const { data: perfil, error } = await nube.from('profiles').select('nombre, codigo').maybeSingle();
  if (perfil) {
    cuerpo.append(crear('p', `Nombre: ${perfil.nombre}`), crear('p', `Tu código de amigo: ${perfil.codigo}`, 'ficha'));
  } else {
    cuerpo.append(crear('p', error ? 'No se pudo leer tu perfil: ' + error.message : 'Tu cuenta existe, pero todavía no tiene perfil creado en la nube.', 'aviso'));
  }
  const estado = crear('p', estadoSync, 'aviso');
  estado.id = 'estado-sync';
  cuerpo.append(estado,
    crear('button', 'Sincronizar ahora', 'ancho activo', sincronizar),
    crear('button', 'Cerrar sesión', 'ancho', cerrarSesionSegura));
}

// alEntrar: qué hacer cuando ya inició sesión. "previo" conserva el correo y un aviso al cambiar de formulario.
// Los name y autocomplete, y que la contraseña viaje en un campo "password", son lo que
// necesita el navegador para ofrecer guardarla y completarla. La app no la guarda.
function vistaEntrar(cuerpo, alEntrar = dibujarMisDatos, previo = {}) {
  const crearCuenta = modoCuenta === 'crear';
  const form = crear('form', '', 'columna');
  form.method = 'post';   // si fallara el script, que la contraseña nunca termine en la dirección
  const campo = (tipo, name, texto, auto) => {
    const i = crear('input');
    i.name = name; i.type = tipo; i.placeholder = texto; i.autocomplete = auto; i.required = true;
    i.setAttribute('aria-label', texto);
    if (tipo !== 'text') { i.autocapitalize = 'none'; i.spellcheck = false; }
    return i;
  };
  const nombre = campo('text', 'nombre', 'Tu nombre', 'nickname');
  nombre.value = yo;
  const correo = campo('email', 'email', 'Correo', 'username');
  correo.value = previo.correo ?? '';
  const clave = campo('password', 'password', crearCuenta ? 'Contraseña (mínimo 6 caracteres)' : 'Contraseña', crearCuenta ? 'new-password' : 'current-password');
  if (crearCuenta) clave.minLength = 6;
  const aviso = crear('p', previo.aviso ?? '', 'aviso');
  aviso.setAttribute('role', 'status');
  const enviar = crear('button', crearCuenta ? 'Crear cuenta' : 'Iniciar sesión', 'activo');

  if (crearCuenta) form.append(nombre);
  const ver = crear('label');
  ver.style.cssText = 'display:flex;gap:10px;align-items:center';
  const chk = crear('input');
  chk.type = 'checkbox';
  chk.style.cssText = 'width:22px;height:22px';
  chk.onchange = () => { clave.type = chk.checked ? 'text' : 'password'; };
  ver.append(chk, crear('span', 'Mostrar contraseña'));
  form.append(correo, clave, ver, enviar, aviso);

  form.onsubmit = async e => {
    e.preventDefault();
    enviar.disabled = true;
    chk.checked = false;
    clave.type = 'password';   // si quedó visible, el navegador no ofrece guardarla
    aviso.textContent = 'Conectando…';
    try {
      const { data, error } = crearCuenta
        ? await nube.auth.signUp({ email: correo.value.trim(), password: clave.value, options: { data: { nombre: nombre.value.trim() } } })
        : await nube.auth.signInWithPassword({ email: correo.value.trim(), password: clave.value });
      if (error) throw error;
      if (crearCuenta && !data.session) {
        modoCuenta = 'entrar';
        vistaEntrar(cuerpo, alEntrar, { correo: correo.value, aviso: 'Cuenta creada. Revisá tu correo para confirmarla y después iniciá sesión.' });
        return;
      }
      if (!await entrarSeguro(data.user)) {
        if (haySesionGuardada()) return;   // aceptó reemplazar los datos: la app se está recargando
        aviso.textContent = 'No se inició la sesión. Este celu conserva los datos de la otra cuenta.';
        enviar.disabled = false;
        return;
      }
      sessionStorage.removeItem('gaia-invitado');
      navigator.storage?.persist?.().catch(() => {});   // pide al navegador que no borre lo guardado si falta espacio
      await sincronizar();
      alEntrar();
    } catch (err) {
      aviso.textContent = traducirError(err.message);
      enviar.disabled = false;
    }
  };

  cuerpo.replaceChildren(
    crear('p', crearCuenta ? 'Creá tu cuenta para guardar tus datos en la nube.' : 'Entrá para ver tus datos desde cualquier celu.'),
    form,
    crear('button', crearCuenta ? 'Ya tengo cuenta' : 'No tengo cuenta: crear una', 'chico', () => {
      modoCuenta = crearCuenta ? 'entrar' : 'crear';
      vistaEntrar(cuerpo, alEntrar, { correo: correo.value });
    }),
  );
}
