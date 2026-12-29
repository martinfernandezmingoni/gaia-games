-- ============================================================================
-- Gaia Games: estructura de la base de datos en Supabase
-- ----------------------------------------------------------------------------
-- Este archivo es una COPIA de lo que está configurado en Supabase.
-- Se puede ejecutar completo más de una vez sin romper nada.
-- Para aplicarlo: Supabase -> SQL Editor -> New query -> pegar -> Run.
--
-- NO guardar acá claves ni contraseñas. La "publishable key" va en cuenta.js
-- (es pública a propósito) y la "secret key" no se usa en la app.
--
-- Ajustes que se hacen desde el panel, no con SQL:
--   * Authentication -> Providers -> Email: "Confirm email" desactivado.
--   * Authentication -> URL Configuration -> Site URL:
--     https://martinfernandezmingoni.github.io/gaia-games/
-- ============================================================================

grant usage on schema public to authenticated;

-- ---------------------------------------------------------------------------
-- 1) Perfiles: nombre y código de amigo de cada usuario
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  codigo text not null unique default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
  creado timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "ver mi perfil" on public.profiles;
create policy "ver mi perfil" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "editar mi perfil" on public.profiles;
create policy "editar mi perfil" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select, update on public.profiles to authenticated;

-- El perfil se crea solo cuando alguien se registra
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, nombre)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'nombre'), ''), split_part(new.email, '@', 1)));
  return new;
end;
$$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.crear_perfil();

-- Solo si hay usuarios creados antes del disparador y sin perfil (se ejecuta sin riesgo):
insert into public.profiles (id, nombre)
select id, coalesce(nullif(trim(raw_user_meta_data->>'nombre'), ''), split_part(email, '@', 1))
from auth.users
where id not in (select id from public.profiles);

-- ---------------------------------------------------------------------------
-- 2) Sincronización: ajustes (marcas, amigos sin cuenta, notas) y partidas
-- ---------------------------------------------------------------------------
create table if not exists public.ajustes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  datos jsonb not null default '{}',
  actualizado timestamptz not null default now()
);

create table if not exists public.partidas (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  datos jsonb not null,
  creado timestamptz not null default now()
);
create index if not exists partidas_user_id_idx on public.partidas (user_id);

alter table public.ajustes enable row level security;
alter table public.partidas enable row level security;

drop policy if exists "mis ajustes" on public.ajustes;
create policy "mis ajustes" on public.ajustes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "mis partidas" on public.partidas;
create policy "mis partidas" on public.partidas for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.ajustes, public.partidas to authenticated;

-- Supabase da estos permisos de más al crear las tablas. La app no los usa y "truncate" se saltea RLS.
revoke truncate, references, trigger
  on public.ajustes, public.partidas, public.profiles
  from anon, authenticated;

-- "actualizado" lo pone siempre el servidor: la app lo usa para detectar cambios
create or replace function public.tocar_actualizado() returns trigger
language plpgsql set search_path = '' as $$
begin new.actualizado = now(); return new; end;
$$;

drop trigger if exists ajustes_actualizado on public.ajustes;
create trigger ajustes_actualizado before insert or update on public.ajustes
  for each row execute function public.tocar_actualizado();

-- ---------------------------------------------------------------------------
-- 3) Amistades con cuenta
--    La tabla no se toca directo (sin permisos): todo pasa por las funciones.
--    Un amigo solo puede ver las "marcas" de ludoteca de otro, nunca sus
--    notas, partidas ni amigos sin cuenta.
-- ---------------------------------------------------------------------------
create table if not exists public.amistades (
  solicitante uuid not null references auth.users(id) on delete cascade,
  destinatario uuid not null references auth.users(id) on delete cascade,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aceptada')),
  creada timestamptz not null default now(),
  primary key (solicitante, destinatario),
  check (solicitante <> destinatario)
);
create unique index if not exists amistades_par
  on public.amistades (least(solicitante, destinatario), greatest(solicitante, destinatario));

alter table public.amistades enable row level security;
revoke all on public.amistades from anon, authenticated;

create or replace function public.buscar_por_codigo(cod text)
returns table (nombre text)
language sql stable security definer set search_path = '' as $$
  select p.nombre from public.profiles p
  where p.codigo = upper(trim(cod)) and p.id <> (select auth.uid());
$$;

create or replace function public.enviar_solicitud(cod text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := (select auth.uid());
  otro uuid;
  fila public.amistades;
begin
  if yo is null then return 'sin_sesion'; end if;
  select id into otro from public.profiles where codigo = upper(trim(cod));
  if otro is null then return 'no_existe'; end if;
  if otro = yo then return 'uno_mismo'; end if;
  select * into fila from public.amistades
    where (solicitante = yo and destinatario = otro) or (solicitante = otro and destinatario = yo);
  if found then
    if fila.estado = 'aceptada' then return 'ya_amigos'; end if;
    if fila.solicitante = yo then return 'ya_enviada'; end if;
    update public.amistades set estado = 'aceptada' where solicitante = otro and destinatario = yo;
    return 'aceptada';
  end if;
  insert into public.amistades (solicitante, destinatario) values (yo, otro);
  return 'enviada';
end;
$$;

create or replace function public.responder_solicitud(de uuid, aceptar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare yo uuid := (select auth.uid());
begin
  if aceptar then
    update public.amistades set estado = 'aceptada'
      where solicitante = de and destinatario = yo and estado = 'pendiente';
  else
    delete from public.amistades
      where solicitante = de and destinatario = yo and estado = 'pendiente';
  end if;
end;
$$;

create or replace function public.quitar_amistad(otro uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare yo uuid := (select auth.uid());
begin
  delete from public.amistades
    where (solicitante = yo and destinatario = otro) or (solicitante = otro and destinatario = yo);
end;
$$;

create or replace function public.mis_amistades()
returns table (otro uuid, nombre text, estado text, enviada boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nombre, a.estado, a.solicitante = (select auth.uid())
  from public.amistades a
  join public.profiles p
    on p.id = case when a.solicitante = (select auth.uid()) then a.destinatario else a.solicitante end
  where a.solicitante = (select auth.uid()) or a.destinatario = (select auth.uid());
$$;

create or replace function public.ludoteca_de(amigo uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nombre', p.nombre, 'marcas', coalesce(a.datos -> 'marcas', '{}'::jsonb))
  from public.profiles p
  left join public.ajustes a on a.user_id = p.id
  where p.id = amigo
    and exists (
      select 1 from public.amistades f
      where f.estado = 'aceptada'
        and ((f.solicitante = (select auth.uid()) and f.destinatario = amigo)
          or (f.solicitante = amigo and f.destinatario = (select auth.uid())))
    );
$$;

revoke execute on function
  public.buscar_por_codigo(text), public.enviar_solicitud(text),
  public.responder_solicitud(uuid, boolean), public.quitar_amistad(uuid),
  public.mis_amistades(), public.ludoteca_de(uuid)
  from public, anon;
grant execute on function
  public.buscar_por_codigo(text), public.enviar_solicitud(text),
  public.responder_solicitud(uuid, boolean), public.quitar_amistad(uuid),
  public.mis_amistades(), public.ludoteca_de(uuid)
  to authenticated;
