# Gaia Games

PWA para anotar partidas de juegos de mesa, con ludoteca conectada a BoardGameGeek (BGG) y amigos. Se usa sobre todo en el celular y funciona sin internet.

## Reglas

- Respondeme siempre en español.
- Cada vez que cambie un archivo de la app, subí el número de versión en `sw.js` (`CACHE = 'gaia-vN'`) y en `app.js` (`VERSION_APP = N`). Los dos números tienen que ser iguales.
- Nunca guardes claves secretas en el repositorio. El token de BGG vive en Cloudflare (secreto `BGG_TOKEN`) y la clave secreta de Supabase no se usa en la app. La clave `sb_publishable_…` de `cuenta.js` es pública y puede estar ahí.
- Antes de hacer commit, mostrame los cambios.

## Cómo está hecha

HTML, CSS y JavaScript puros: sin framework, sin npm, sin compilación. Para probarla, serví la carpeta en el puerto 5500 (por ejemplo, con Live Server): el Worker de BGG solo acepta `localhost:5500`, `127.0.0.1:5500` y `https://martinfernandezmingoni.github.io`.

La sincronización tiene pruebas, que usan una nube simulada y no tocan datos reales. Correlas siempre que cambies `sync.js`, `respaldo.js` o `compartidas.js`:

```
node --test pruebas/sync.test.js
```

El tablero de las partidas compartidas también tiene las suyas. Correlas si cambiás `tablero.js`:

```
node --test pruebas/tablero.test.js
```

Y la sesión, las suyas. Correlas si cambiás `cuenta.js` o `bienvenida.js`, o si actualizás `vendor/supabase.js`:

```
node --test pruebas/cuenta.test.js
```

Y el botón "atrás", si cambiás `navegacion.js`:

```
node --test pruebas/navegacion.test.js
```

Los `.js` son scripts clásicos, no módulos: comparten variables y funciones globales (`marcas`, `propios`, `historial`, `amigos`, `notas`, `nube`, `$`, `crear`, `leer`, `guardar`…). Por eso **importa el orden de los `<script>` en `index.html`** y no se pueden repetir nombres globales entre archivos.

Al agregar un archivo a la app hay que sumarlo a `ARCHIVOS` en `sw.js` y, si es un script, también a `index.html`.

El código, los comentarios y los textos están en español rioplatense. Los elementos se arman con `crear(tag, texto, clase, accion)`, que usa `textContent`: no metas datos de usuarios o de BGG con `innerHTML`.

## Archivos

En el orden en que se cargan los scripts:

| Archivo | Qué hace |
|---|---|
| `index.html` | Estructura: pestañas, una `<section>` por pantalla, `<main>` para la ludoteca y los scripts |
| `estilos.css` | Todos los estilos |
| `app.js` | Base de la app: `leer`/`guardar` (localStorage), `$`, `crear`, juegos precargados (`BASE`), pedidos a BGG, carga de datos en segundo plano, lista de la ludoteca, `VERSION_APP` y registro del service worker |
| `bienvenida.js` | Pantalla de bienvenida al abrir sin sesión (iniciar sesión, crear cuenta o invitado) y `haySesionGuardada` |
| `anotador.js` | Pestaña Partida: crear partida, rueda de puntos, rondas, terminar y guardar en el historial |
| `reglas.js` | Fichas de reglas (`REGLAS`), notas y video por juego, y `mostrarPantalla` (reglas/ficha a pantalla completa) |
| `ayuda.js` | Hojas de ayuda memoria en imagen (`AYUDAS`, archivos en `ayudas/`) |
| `navegacion.js` | Botón "atrás" del celular con la History API: `irA`, `irAFicha`, `irAReglas`, `empujar`, `volver`. Las pestañas son Ludoteca, Partida y Perfil; las secciones de Perfil (`EN_PERFIL`) se apilan sobre ella |
| `ficha.js` | Detalle de un juego, compartirlo y abrir links `?juego=ID` |
| `amigos.js` | `mostrarTab`, pantalla Mis amigos (dentro de Perfil), amigos sin cuenta y selector de jugadores |
| `perfil.js` | Pestaña Perfil: entrada a Mis datos, Mi ludoteca, Mis partidas (`historial`) y Mis amigos (`amigos`), y aviso de solicitudes pendientes. Dibuja Mis datos (cuenta, mi nombre, respaldo) y Mi ludoteca (juegos marcados, por Lo tengo o Lo quiero) |
| `respaldo.js` | Exportar y restaurar los datos en un archivo JSON |
| `vendor/supabase.js` | Librería de Supabase, minificada. No editar a mano |
| `cuenta.js` | Cliente de Supabase (`nube`), crear cuenta e iniciar sesión |
| `sync.js` | Sincronización con la nube y cierre de sesión |
| `amistades.js` | Amigos con cuenta: código, links `?amigo=CODIGO`, solicitudes y ver ludotecas |
| `compartidas.js` | Partidas compartidas: crear una, ver la lista y copiar las terminadas al historial. Mientras se juegan viven solo en la nube. El diseño y sus etapas, ya completas, están en `PARTIDAS-COMPARTIDAS.md` |
| `tablero.js` | Tablero de una partida compartida: totales, carga de puntos (se ven enseguida y después se confirman), quién cargó cada uno, deshacer, botones del anfitrión y tiempo real. Usa `controlesPuntos` y `total` de `anotador.js`, y `ganadores` y `tablaRondas` de `estadisticas.js` |
| `estadisticas.js` | Pantalla Mis partidas (`#historial`, dentro de Perfil): filtros, cifras, victorias, detalle y borrado de partidas |

Fuera de los scripts de la página:

- `sw.js`: service worker. Primero busca en la red y, si falla, usa el caché. No intercepta los pedidos a `.supabase.co`.
- `manifest.json`, `icon-192.png`, `icon-512.png`: instalación como PWA.
- `worker/gaia-bgg.js`: intermediario entre la app y BGG (`/buscar?q=`, `/juego?id=` o `?ids=` con hasta 20). Agrega el token y guarda las respuestas en caché. **Se pega a mano en Cloudflare Workers**: cambiarlo en el repo no lo actualiza.

- `pruebas/sync.test.js`: pruebas de sincronización y respaldo. No es parte de la app.
- `pruebas/tablero.test.js`: pruebas del tablero de partidas compartidas. Tampoco es parte de la app.
- `pruebas/cuenta.test.js`: pruebas de la sesión, con la librería real de Supabase y un servidor simulado. Tampoco es parte de la app.
- `pruebas/navegacion.test.js`: pruebas del botón "atrás". Tampoco es parte de la app.
- `supabase/estructura.sql`: copia comentada de la base (tablas, funciones, permisos y ajustes del panel). Cambiarla no cambia Supabase: hay que ejecutarla en el SQL Editor.
- `supabase/exportar-esquema.sql`: consulta de solo lectura que muestra cómo está la base de verdad. Sirve para comparar; su resultado no se guarda.

### BoardGameGeek

BGG limita los pedidos: respetá la pausa `PAUSA_BGG`, los lotes de 20 y la espera creciente ante errores 429/503. Si la ficha necesita campos nuevos, agregalos en `leerItem` y subí `VERSION_DATOS`, así se vuelven a pedir.

## Datos en el celular (localStorage)

| Clave | Contenido | ¿Va a la nube? |
|---|---|---|
| `gaia-marcas`, `gaia-propios`, `gaia-amigos`, `gaia-notas`, `gaia-yo` | Tengo/quiero, juegos agregados, amigos sin cuenta, notas, mi nombre | Sí, tabla `ajustes` |
| `gaia-copiadas` | `id` de las partidas compartidas que ya pasaron al historial | Sí, tabla `ajustes` |
| `gaia-historial` | Partidas terminadas | Sí, tabla `partidas` |
| `gaia-partida` | Partida en curso | No |
| `gaia-datos`, `gaia-sin-bgg` | Datos de BGG y juegos no encontrados | No, se vuelven a pedir |
| `gaia-amigos-cuenta` | Nombres de amigos con cuenta (copia local) | No, sale de `mis_amistades` |
| `gaia-codigo-pendiente`, `gaia-ultimo-respaldo` | Código recibido por link, fecha del último respaldo | No |
| `gaia-base`, `gaia-sucio`, `gaia-subidas`, `gaia-borradas`, `gaia-dueno`, `gaia-ultima-sync` | Control de la sincronización | No |

Si agregás una clave con datos del usuario, revisá `TIPOS_RESPALDO` (`respaldo.js`) y `CLAVES_LOCALES` (`sync.js`). Para sincronizarla como ajuste, sumala también a `CLAVES_AJUSTES`, `ajustesLocales`, `aplicarAjustes`, `fusionar` y al cálculo de `hayDatos`.

## Sincronización con Supabase (`sync.js`)

**Primero se guarda en el celular; la nube es una copia.** Sin cuenta o sin internet, la app funciona igual.

### Cuándo se sincroniza

- 3 segundos después del último cambio: `guardar()` llama a `avisarCambio()`.
- Al abrir la app y al volver a ella (con un mínimo de 30 segundos entre intentos).
- Al recuperar internet, al iniciar o cerrar sesión, y con "Sincronizar ahora".

`sincronizar()` no hace nada si no hay sesión o conexión, o si los datos del celular son de otra cuenta (`gaia-dueno`). Si ya hay otra en curso, se repite 3 segundos después de que termine. Corre primero `sincAjustes`, después `copiarCompartidas` y por último `sincPartidas`.

### Ajustes: una fila por usuario

Tabla `ajustes` (`user_id`, `datos`, `actualizado`), con todo junto en `datos`. `gaia-base` es el `actualizado` de la última sincronización y `gaia-sucio` indica que hay cambios locales sin subir.

| Situación | Qué hace |
|---|---|
| No hay fila en la nube | Sube lo local |
| La nube no cambió | Sube solo si hay cambios locales |
| Cambió la nube y lo local no | Baja lo de la nube |
| Cambiaron los dos | Fusiona, aplica y sube |

Al fusionar, las listas se unen y en marcas, notas y nombre gana lo local. Consecuencia: algo borrado de una lista en un celular puede reaparecer si hubo cambios en los dos a la vez.

El usuario puede tocar cosas mientras se sincroniza: `gaia-sucio` solo se borra si los ajustes no cambiaron durante la subida.

### Partidas: una fila por partida

Tabla `partidas` (`id`, `user_id`, `datos`). El `id` es un UUID creado en el celular.

1. Borra en la nube las partidas de `gaia-borradas`.
2. Baja las de la nube. Si una partida ya se había subido (`gaia-subidas`) y no está más en la nube, se borró desde otro celular: la quita del historial local.
3. Agrega las que faltan en el celular y sube las que faltan en la nube.

Las partidas se comparan solo por `id`: **editar una partida ya subida no se sincroniza**. Si algún día se pueden editar, hay que cambiar esto. Para borrar una, llamá a `registrarBorrada(id)` antes de sacarla de `historial`; si no, vuelve a bajar.

Las partidas nuevas se suben salteando las que ya existen. Si un `id` es de otra cuenta (pasa al restaurar un respaldo ajeno), `subirPartidas` la guarda con un `id` nuevo y anota el anterior en `origen`, para no duplicarla si se restaura otra vez.

`gaia-subidas` tiene que listar solo partidas que están de verdad en la nube: una anotada de más se borra del celular en la próxima sincronización. Por eso restaurar un respaldo la vacía. Al restaurar con cuenta, las partidas de la nube no se borran: se suman a las del respaldo.

Dentro de `sync.js` se escribe con `localStorage.setItem` y no con `guardar()`, para no disparar otra sincronización.

### Partidas compartidas terminadas

`copiarCompartidas` (`compartidas.js`) agrega al historial las partidas compartidas terminadas donde jugó la cuenta. El anfitrión que no jugó no la recibe. Desde ahí son partidas comunes, con el campo `compartida` (el `id` de la original).

- El `id` de la copia sale de la partida y la cuenta (`idDeCopia`), porque `partidas` no admite el mismo `id` en dos cuentas. Así es distinto para cada jugador e igual en todos sus celulares.
- `gaia-copiadas` evita que una copia borrada reaparezca. Se anota recién cuando la copia ya está en la nube, y al fusionar o bajar ajustes solo se suma, nunca se saca. No va en el respaldo a propósito: restaurar uno viejo la achicaría y volverían las borradas.
- Si falla, no frena el resto de la sincronización: se reintenta en la próxima.

### Cuentas

- Al abrir sin sesión guardada aparece la bienvenida. Con sesión se entra directo. Quien entra como invitado la vuelve a ver la próxima vez que abra la app, pero no si se recarga (`gaia-invitado`, en `sessionStorage`).
- La sesión la guarda y la renueva `supabase.js` en localStorage (`sb-…-auth-token`). Sin internet y con la sesión vencida, `getSession()` responde que no hay ninguna: para saber si la persona ya inició sesión, usá `haySesionGuardada()`.
- La app nunca guarda contraseñas. Para que el navegador ofrezca hacerlo, los campos de `vistaEntrar` necesitan sus `name` y `autocomplete`, y el formulario tiene que desaparecer al entrar.
- Si alguien entra con otra cuenta en un celular con datos ajenos, `entrarSeguro` pide permiso antes de reemplazarlos.
- Al cerrar sesión se intenta sincronizar y después se borran los datos locales (`CLAVES_LOCALES`).

### La base de datos

El SQL (tablas, funciones y permisos) se administra en Supabase. La copia está en `supabase/estructura.sql`: hay que actualizarla cada vez que cambie la base, y se puede comparar con el resultado de `supabase/exportar-esquema.sql`. La app usa:

- Tablas: `ajustes`, `partidas` y `profiles` (`nombre`, `codigo`). El perfil lo crea un trigger al registrarse el usuario.
- `amistades`: la app no puede leerla ni escribirla directamente, solo con las funciones.
- Funciones: `mis_amistades`, `buscar_por_codigo`, `enviar_solicitud`, `responder_solicitud`, `quitar_amistad` y `ludoteca_de`.
- Partidas compartidas (`supabase/partidas-compartidas.sql`): las funciones `crear_partida_compartida`, `mis_partidas_compartidas`, `avanzar_ronda`, `terminar_partida` y `cancelar_partida` (las tres últimas, solo el anfitrión), y las tablas `partidas_compartidas` y `participantes` (solo lectura) y `puntos` (leer, agregar y borrar). Borrar un punto sin permiso no da error: devuelve cero filas. El tablero escucha los cambios con Supabase Realtime: al conectarse, al volver a la app y al recuperar internet vuelve a leer todo, porque los avisos perdidos no se reenvían. Los avisos de borrado traen solo el `id` y no se pueden filtrar por partida. `mostrarTab` llama a `cerrarTablero` para dejar de escuchar. Sin internet (`t.sinRed`) el tablero avisa, bloquea la carga y reintenta cada `PAUSA_REINTENTO`; no guarda puntos pendientes.

Como la clave de la app es pública, la privacidad depende de los permisos por fila (RLS) de Supabase. `profiles` se consulta sin filtrar por usuario, porque RLS devuelve solo el perfil propio. Las funciones son `security definer` (se saltean RLS): cada una tiene que controlar `auth.uid()` por su cuenta. Si un cambio necesita tocar la base, pasame el SQL para que lo ejecute en Supabase.
