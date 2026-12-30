# Partidas compartidas: diseño para construir en la app

Base de datos lista y probada: `supabase/partidas-compartidas.sql` (ejecutar una vez en el SQL Editor de Supabase, después de `estructura.sql`).

## Reglas (decididas por Martín)
- Cualquier participante carga puntos a cualquier jugador. Cada carga guarda quién la hizo.
- Cada uno deshace las suyas; el anfitrión deshace cualquiera.
- Solo el anfitrión pasa de ronda, termina o cancela.
- En vivo (Supabase Realtime). Requiere internet durante la partida compartida.
- Las partidas de una sola persona siguen funcionando offline, igual que hoy. No tocarlas.
- Invitados sin cuenta: otro les carga los puntos.

## Lo que ofrece la base (todo por `supabase.rpc` o lectura directa)
- `crear_partida_compartida(p_juego, p_gana 'mas'|'menos', p_limite, p_jugadores jsonb)` -> uuid.
  `p_jugadores` = `[{"user_id":"..."}, {"nombre":"Leo"}]`; el orden es el número de jugador. Solo se puede invitar a amigos aceptados.
- `avanzar_ronda(p_partida)` -> nueva ronda. `terminar_partida(p_partida)`. `cancelar_partida(p_partida)` (solo en curso).
- `mis_partidas_compartidas()` -> lista con juego, estado, ronda, anfitrión.
- Leer: tablas `partidas_compartidas`, `participantes`, `puntos` (solo las partidas donde participo).
- Cargar punto: `insert into puntos (id, partida, jugador, ronda, n)`. El `id` lo genera la app (uuid) para poder mostrarlo al instante. `cargado_por` lo pone el servidor.
- Deshacer: `delete from puntos where id = ...`.
- Total de un jugador = suma de `n` de sus filas en `puntos`. Se puede cargar en la ronda actual o corregir una anterior, nunca una futura. En una partida terminada no se puede tocar nada.

## Etapas para Claude Code
1. **Lista y creación.** En la pestaña Partida, botón "Partida compartida" (solo con sesión iniciada). Formulario como el actual, pero los amigos con cuenta salen de `amistades` y los invitados son solo un nombre. Pantalla "Mis partidas compartidas" con `mis_partidas_compartidas()`.
2. **Tablero en vivo.** Pantalla que carga participantes + puntos y calcula totales por jugador y ronda. Reusar la rueda y el campo Sumar/Restar del anotador. Mostrar quién cargó cada punto. Cada carga se ve de inmediato en el teléfono de quien la hace y luego se confirma.
3. **Tiempo real.** Suscribirse a cambios de `puntos` (INSERT y DELETE) y de `partidas_compartidas` (UPDATE: ronda o estado) filtrando por la partida. Al volver a la app o recuperar internet, volver a leer todo (el tiempo real no recupera lo perdido).
4. **Deshacer y anfitrión.** Lista de últimos movimientos con "deshacer" propio; el anfitrión ve ese botón en todos. Botones de pasar de ronda, terminar y cancelar solo para el anfitrión.
5. **Al terminar.** Cuando el estado pasa a `terminada`, cada participante con cuenta guarda una copia en su historial local (mismo formato que hoy; el `id` se calcula con el de la partida compartida y la cuenta, porque la tabla `partidas` no admite el mismo `id` en dos cuentas) y se sincroniza como cualquier partida. Los invitados sin cuenta no tienen historial propio.
6. **Sin internet.** Mostrar un aviso claro y bloquear la carga; no guardar puntos pendientes.

## Cuidados
- Subir la versión en `sw.js` y `app.js` en cada entrega.
- Nada de claves en el repo.
- Probar con dos teléfonos (o dos navegadores con cuentas distintas) antes de dar por terminada cada etapa.
- Borrar un punto en tiempo real: el aviso de DELETE llega sin los datos de la fila (solo el `id`), así que buscar por `id` en la lista local.
