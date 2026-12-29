-- ============================================================================
-- Gaia Games: partidas compartidas
-- ----------------------------------------------------------------------------
-- Requiere haber ejecutado antes estructura.sql (perfiles y amistades).
-- Se puede ejecutar más de una vez sin romper nada. Supabase va a mostrar el
-- cartel "destructive operations" por las líneas "drop policy if exists":
-- solo vuelven a crear políticas iguales, es seguro.
--
-- Reglas de la partida compartida:
--   * La crea un anfitrión e invita a amigos con cuenta (aceptados) y a
--     invitados sin cuenta (solo un nombre).
--   * Cualquier participante puede cargar puntos a cualquier jugador. Cada
--     carga guarda quién la hizo. Cada uno puede deshacer las suyas y el
--     anfitrión puede deshacer cualquiera.
--   * Solo el anfitrión pasa de ronda, termina o cancela la partida.
--   * Solo los participantes ven la partida. Al terminar, la app copia la
--     partida al historial de cada participante.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------
create table if not exists public.partidas_compartidas (
  id uuid primary key default gen_random_uuid(),
  anfitrion uuid not null references auth.users(id) on delete cascade,
  juego text not null check (char_length(juego) between 1 and 80),
  gana text not null default 'mas' check (gana in ('mas', 'menos')),
  limite integer check (limite is null or limite > 0),
  ronda integer not null default 1 check (ronda between 1 and 200),
  estado text not null default 'en_curso' check (estado in ('en_curso', 'terminada')),
  creada timestamptz not null default now(),
  terminada timestamptz
);
create index if not exists partidas_compartidas_anfitrion_idx on public.partidas_compartidas (anfitrion);

-- "posicion" es el número de jugador dentro de la partida (0, 1, 2...)
create table if not exists public.participantes (
  partida uuid not null references public.partidas_compartidas(id) on delete cascade,
  posicion integer not null check (posicion between 0 and 11),
  user_id uuid references auth.users(id) on delete set null,   -- null = invitado sin cuenta
  nombre text not null check (char_length(nombre) between 1 and 40),
  primary key (partida, posicion)
);
create unique index if not exists participantes_usuario_unico
  on public.participantes (partida, user_id) where user_id is not null;
create index if not exists participantes_user_idx on public.participantes (user_id);

-- Cada carga de puntos es una fila (solo se agregan o se borran, nunca se editan)
create table if not exists public.puntos (
  id uuid primary key default gen_random_uuid(),
  partida uuid not null,
  jugador integer not null,
  ronda integer not null check (ronda between 1 and 200),
  n integer not null check (n <> 0 and n between -100000 and 100000),
  cargado_por uuid default auth.uid() references auth.users(id) on delete set null,
  creado timestamptz not null default now(),
  foreign key (partida, jugador) references public.participantes(partida, posicion) on delete cascade
);
create index if not exists puntos_partida_idx on public.puntos (partida);

-- ---------------------------------------------------------------------------
-- Funciones de apoyo para las reglas de acceso
-- ---------------------------------------------------------------------------
create or replace function public.es_anfitrion(p_partida uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partidas_compartidas c
                 where c.id = p_partida and c.anfitrion = (select auth.uid()));
$$;

create or replace function public.es_participante(p_partida uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.es_anfitrion(p_partida)
      or exists (select 1 from public.participantes p
                 where p.partida = p_partida and p.user_id = (select auth.uid()));
$$;

create or replace function public.partida_abierta(p_partida uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partidas_compartidas c
                 where c.id = p_partida and c.estado = 'en_curso');
$$;

-- Se puede anotar en la ronda actual o en una anterior (para corregir), nunca en una futura
create or replace function public.puede_anotar(p_partida uuid, p_ronda integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.es_participante(p_partida)
     and exists (select 1 from public.partidas_compartidas c
                 where c.id = p_partida and c.estado = 'en_curso' and p_ronda between 1 and c.ronda);
$$;

-- ---------------------------------------------------------------------------
-- Permisos y reglas de acceso (RLS)
-- ---------------------------------------------------------------------------
alter table public.partidas_compartidas enable row level security;
alter table public.participantes enable row level security;
alter table public.puntos enable row level security;

revoke all on public.partidas_compartidas, public.participantes, public.puntos from anon, authenticated;
grant select on public.partidas_compartidas, public.participantes, public.puntos to authenticated;
grant insert (id, partida, jugador, ronda, n), delete on public.puntos to authenticated;

drop policy if exists "veo mis partidas" on public.partidas_compartidas;
create policy "veo mis partidas" on public.partidas_compartidas
  for select to authenticated using (public.es_participante(id));

drop policy if exists "veo los participantes" on public.participantes;
create policy "veo los participantes" on public.participantes
  for select to authenticated using (public.es_participante(partida));

drop policy if exists "veo los puntos" on public.puntos;
create policy "veo los puntos" on public.puntos
  for select to authenticated using (public.es_participante(partida));

drop policy if exists "anoto puntos" on public.puntos;
create policy "anoto puntos" on public.puntos
  for insert to authenticated
  with check (cargado_por = (select auth.uid()) and public.puede_anotar(partida, ronda));

drop policy if exists "deshago puntos" on public.puntos;
create policy "deshago puntos" on public.puntos
  for delete to authenticated
  using (public.partida_abierta(partida)
         and (cargado_por = (select auth.uid()) or public.es_anfitrion(partida)));

-- ---------------------------------------------------------------------------
-- Acciones (la app las llama con supabase.rpc)
-- ---------------------------------------------------------------------------

-- p_jugadores: [{"user_id": "<uuid>"}, {"nombre": "Leo"}, ...]
-- El orden de la lista es el número de jugador. Los amigos con cuenta toman
-- su nombre del perfil; los invitados llevan solo "nombre".
create or replace function public.crear_partida_compartida(
  p_juego text, p_gana text, p_limite integer, p_jugadores jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := (select auth.uid());
  nueva uuid;
  j jsonb;
  i integer := 0;
  uid uuid;
  nom text;
  cant integer;
begin
  if yo is null then raise exception 'sin_sesion'; end if;
  if jsonb_typeof(p_jugadores) is distinct from 'array' then raise exception 'jugadores_invalidos'; end if;
  cant := jsonb_array_length(p_jugadores);
  if cant < 1 or cant > 12 then raise exception 'cantidad_invalida'; end if;

  insert into public.partidas_compartidas (anfitrion, juego, gana, limite)
  values (yo, trim(p_juego), p_gana, p_limite)
  returning id into nueva;

  for j in select * from jsonb_array_elements(p_jugadores) loop
    uid := nullif(j ->> 'user_id', '')::uuid;
    if uid is not null then
      if uid <> yo and not exists (
        select 1 from public.amistades a
        where a.estado = 'aceptada'
          and ((a.solicitante = yo and a.destinatario = uid) or (a.solicitante = uid and a.destinatario = yo))
      ) then raise exception 'no_es_amigo'; end if;
      select p.nombre into nom from public.profiles p where p.id = uid;
      if nom is null then raise exception 'usuario_inexistente'; end if;
    else
      nom := trim(j ->> 'nombre');
    end if;
    if nom is null or nom = '' then raise exception 'nombre_invalido'; end if;
    insert into public.participantes (partida, posicion, user_id, nombre)
    values (nueva, i, uid, left(nom, 40));
    i := i + 1;
  end loop;
  return nueva;
end;
$$;

create or replace function public.avanzar_ronda(p_partida uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r integer;
begin
  update public.partidas_compartidas set ronda = ronda + 1
  where id = p_partida and anfitrion = (select auth.uid()) and estado = 'en_curso' and ronda < 200
  returning ronda into r;
  if r is null then raise exception 'no_permitido'; end if;
  return r;
end;
$$;

create or replace function public.terminar_partida(p_partida uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.partidas_compartidas set estado = 'terminada', terminada = now()
  where id = p_partida and anfitrion = (select auth.uid()) and estado = 'en_curso';
  if not found then raise exception 'no_permitido'; end if;
end;
$$;

-- Solo se puede cancelar una partida en curso; las terminadas quedan registradas
create or replace function public.cancelar_partida(p_partida uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.partidas_compartidas
  where id = p_partida and anfitrion = (select auth.uid()) and estado = 'en_curso';
  if not found then raise exception 'no_permitido'; end if;
end;
$$;

-- Lista para la pantalla de partidas: incluye el nombre del anfitrión
create or replace function public.mis_partidas_compartidas()
returns table (id uuid, juego text, estado text, ronda integer, creada timestamptz,
               anfitrion_nombre text, soy_anfitrion boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.juego, c.estado, c.ronda, c.creada, p.nombre, c.anfitrion = (select auth.uid())
  from public.partidas_compartidas c
  join public.profiles p on p.id = c.anfitrion
  where public.es_participante(c.id)
  order by c.creada desc;
$$;

revoke execute on function
  public.es_anfitrion(uuid), public.es_participante(uuid), public.partida_abierta(uuid),
  public.puede_anotar(uuid, integer), public.crear_partida_compartida(text, text, integer, jsonb),
  public.avanzar_ronda(uuid), public.terminar_partida(uuid), public.cancelar_partida(uuid),
  public.mis_partidas_compartidas()
  from public, anon;
grant execute on function
  public.es_anfitrion(uuid), public.es_participante(uuid), public.partida_abierta(uuid),
  public.puede_anotar(uuid, integer), public.crear_partida_compartida(text, text, integer, jsonb),
  public.avanzar_ronda(uuid), public.terminar_partida(uuid), public.cancelar_partida(uuid),
  public.mis_partidas_compartidas()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Tiempo real: la app se entera al instante de cada punto y cambio de ronda
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'puntos') then
      alter publication supabase_realtime add table public.puntos;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'partidas_compartidas') then
      alter publication supabase_realtime add table public.partidas_compartidas;
    end if;
  end if;
end $$;
