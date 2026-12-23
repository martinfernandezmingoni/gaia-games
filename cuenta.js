// Conexión con Supabase. Estas dos claves son públicas y están pensadas para ir en la app.
const SUPABASE_URL = 'https://yvwvvpbonohweuceosfx.supabase.co';
const SUPABASE_CLAVE = 'sb_publishable_mTVShYhWtY0i3rJCPtl2ww_6fUqbxHH';
const nube = window.supabase?.createClient(SUPABASE_URL, SUPABASE_CLAVE) ?? null;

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
    data.session ? vistaConectado(cuerpo, data.session.user) : vistaEntrar(cuerpo);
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

function vistaEntrar(cuerpo) {
  const crearCuenta = modoCuenta === 'crear';
  const form = crear('form', '', 'columna');
  const campo = (tipo, texto, auto) => {
    const i = crear('input');
    i.type = tipo; i.placeholder = texto; i.autocomplete = auto; i.required = true;
    i.setAttribute('aria-label', texto);
    if (tipo !== 'text') { i.autocapitalize = 'none'; i.spellcheck = false; }
    return i;
  };
  const nombre = campo('text', 'Tu nombre', 'nickname');
  nombre.value = yo;
  const correo = campo('email', 'Correo', 'email');
  const clave = campo('password', 'Contraseña (mínimo 6 caracteres)', crearCuenta ? 'new-password' : 'current-password');
  const aviso = crear('p', '', 'aviso');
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
    aviso.textContent = 'Conectando…';
    try {
      const { data, error } = crearCuenta
        ? await nube.auth.signUp({ email: correo.value.trim(), password: clave.value, options: { data: { nombre: nombre.value.trim() } } })
        : await nube.auth.signInWithPassword({ email: correo.value.trim(), password: clave.value });
      if (error) throw error;
      if (crearCuenta && !data.session) {
        aviso.textContent = 'Cuenta creada. Revisá tu correo para confirmarla y después iniciá sesión.';
        enviar.disabled = false;
        return;
      }
      if (await entrarSeguro(data.user)) await sincronizar();
      dibujarAmigos();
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
      vistaEntrar(cuerpo);
    }),
  );
}
