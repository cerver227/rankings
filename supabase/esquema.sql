-- =====================================================================
--  Mis Rankings — base de datos en Supabase
--  Cómo usarlo: Supabase > SQL Editor > New query > pegar TODO esto > Run.
--  ANTES de correrlo, cambiá TU_EMAIL@gmail.com (abajo) por tu email de Google.
--  Se puede volver a correr sin romper nada.
-- =====================================================================

-- ---------- Quién puede entrar ----------
create table if not exists public.autorizados (
  email   text primary key,
  creado  timestamptz not null default now()
);
insert into public.autorizados (email) values ('TU_EMAIL@gmail.com') on conflict do nothing;

-- Si alguien que no está en la lista intenta entrar con Google, se le niega la cuenta.
create or replace function public.al_crear_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.autorizados where lower(email) = lower(new.email)) then
    raise exception 'EMAIL_NO_AUTORIZADO';
  end if;
  return new;
end $$;
drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.al_crear_usuario();

-- ---------- Lo puntuado ----------
-- Una tabla para todas las secciones (comidas, películas, ...).
-- Lo común va en columnas; lo propio de cada sección (lugar, precio, director...) va en "datos".
create table if not exists public.items (
  id           text primary key,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  seccion      text not null,                 -- 'comidas', 'peliculas', ...
  titulo       text not null default '',      -- el plato, la película...
  puntaje      numeric(3,1) check (puntaje between 0 and 10),
  fecha        date,
  fotos        text[] not null default '{}',  -- rutas en el depósito "fotos" (sin .jpg)
  notas        text not null default '',
  etiquetas    text[] not null default '{}',
  datos        jsonb not null default '{}',
  borrado      boolean not null default false,
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now()
);
create index if not exists items_user_sec on public.items (user_id, seccion);

create or replace function public.marcar_actualizado() returns trigger
language plpgsql as $$
begin
  new.actualizado := now();
  return new;
end $$;
drop trigger if exists items_actualizado on public.items;
create trigger items_actualizado before insert or update on public.items
  for each row execute function public.marcar_actualizado();

-- ---------- Seguridad: cada uno ve y toca solo lo suyo ----------
alter table public.autorizados enable row level security;
alter table public.items       enable row level security;
revoke all on public.autorizados, public.items from anon;
grant select, insert, update, delete on public.items to authenticated;

drop policy if exists items_propios on public.items;
create policy items_propios on public.items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Fotos (depósito privado) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- Cada uno solo puede ver/subir/borrar fotos dentro de su propia carpeta (su id de usuario)
drop policy if exists fotos_ver    on storage.objects;
drop policy if exists fotos_subir  on storage.objects;
drop policy if exists fotos_editar on storage.objects;
drop policy if exists fotos_borrar on storage.objects;
create policy fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy fotos_editar on storage.objects for update to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Anti-pausa ----------
-- La GitHub Action llama a esto cada 3 días para que Supabase (plan gratis) no pause el proyecto.
create or replace function public.ping() returns text
language sql stable as $$ select 'ok'::text $$;
grant execute on function public.ping() to anon, authenticated;

-- ---------- Tope de usos de la IA ----------
-- Cada carga con IA deja una fila; la función cargar-ia no llama a OpenAI si se pasó del tope.
create table if not exists public.uso_ia (
  id       bigserial primary key,
  user_id  uuid not null,
  creado   timestamptz not null default now()
);
create index if not exists uso_ia_user on public.uso_ia (user_id, creado);
alter table public.uso_ia enable row level security;
revoke all on public.uso_ia from anon, authenticated;

create or replace function public.usar_ia(max_dia int, max_mes int) returns text
language plpgsql security definer set search_path = public as $$
declare n_dia int; n_mes int;
begin
  if auth.uid() is null then return 'sin_usuario'; end if;
  if not exists (select 1 from public.autorizados where lower(email) = lower(auth.jwt() ->> 'email')) then
    return 'no_autorizado';
  end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select count(*) into n_dia from public.uso_ia
    where user_id = auth.uid() and creado > now() - interval '24 hours';
  select count(*) into n_mes from public.uso_ia
    where user_id = auth.uid()
      and creado >= (date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires');
  if n_dia >= max_dia then return 'dia'; end if;
  if n_mes >= max_mes then return 'mes'; end if;
  insert into public.uso_ia (user_id) values (auth.uid());
  return 'ok';
end $$;
revoke all on function public.usar_ia(int, int) from public, anon;
grant execute on function public.usar_ia(int, int) to authenticated;

-- =====================================================================
--  Amigos y comidas compartidas
-- =====================================================================

-- Tope de IA propio de cada usuario (si está vacío, usa el de la función)
alter table public.autorizados add column if not exists max_dia int;
alter table public.autorizados add column if not exists max_mes int;

-- Perfil visible para los demás usuarios de la app (nombre y foto de Google)
create table if not exists public.perfiles (
  user_id  uuid primary key default auth.uid() references auth.users on delete cascade,
  email    text not null default '',
  nombre   text not null default '',
  avatar   text not null default '',
  actualizado timestamptz not null default now()
);
alter table public.perfiles enable row level security;
revoke all on public.perfiles from anon;
grant select, insert, update on public.perfiles to authenticated;
drop policy if exists perfiles_ver on public.perfiles;
drop policy if exists perfiles_propio_ins on public.perfiles;
drop policy if exists perfiles_propio_upd on public.perfiles;
create policy perfiles_ver on public.perfiles for select to authenticated using (true);
create policy perfiles_propio_ins on public.perfiles for insert to authenticated with check (user_id = auth.uid());
create policy perfiles_propio_upd on public.perfiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Una comida compartida forma un "grupo": cada uno tiene su propia reseña con el mismo grupo
alter table public.items add column if not exists grupo text;
create index if not exists items_grupo on public.items (grupo) where grupo is not null;

-- Invitaciones: "te comparto esta comida para que la puntúes"
create table if not exists public.compartidos (
  id       bigserial primary key,
  item_id  text not null references public.items (id) on delete cascade,
  de       uuid not null default auth.uid() references auth.users on delete cascade,
  para     uuid not null references auth.users on delete cascade,
  estado   text not null default 'pendiente' check (estado in ('pendiente', 'hecho', 'descartado')),
  creado   timestamptz not null default now(),
  unique (item_id, para)
);
alter table public.compartidos enable row level security;
revoke all on public.compartidos from anon;
grant select, insert, update, delete on public.compartidos to authenticated;
grant usage on sequence public.compartidos_id_seq to authenticated;
drop policy if exists comp_ver on public.compartidos;
drop policy if exists comp_crear on public.compartidos;
drop policy if exists comp_responder on public.compartidos;
drop policy if exists comp_borrar on public.compartidos;
create policy comp_ver on public.compartidos for select to authenticated using (de = auth.uid() or para = auth.uid());
create policy comp_crear on public.compartidos for insert to authenticated
  with check (de = auth.uid() and para <> auth.uid()
    and exists (select 1 from public.items i where i.id = item_id and i.user_id = auth.uid()));
create policy comp_responder on public.compartidos for update to authenticated
  using (para = auth.uid() or de = auth.uid()) with check (para = auth.uid() or de = auth.uid());
create policy comp_borrar on public.compartidos for delete to authenticated using (de = auth.uid() or para = auth.uid());

-- Grupos en los que participo (función aparte para no hacer una política recursiva)
create or replace function public.mis_grupos() returns setof text
language sql stable security definer set search_path = public as $$
  select distinct grupo from public.items where user_id = auth.uid() and grupo is not null
$$;
revoke all on function public.mis_grupos() from public, anon;
grant execute on function public.mis_grupos() to authenticated;

-- Además de lo propio, se puede VER (no tocar): lo que te compartieron y las reseñas de tus grupos
drop policy if exists items_ver_amigos on public.items;
create policy items_ver_amigos on public.items for select to authenticated using (
  grupo in (select public.mis_grupos())
  or id in (select c.item_id from public.compartidos c where c.para = auth.uid())
);

-- Fotos: también se ven las de las comidas que podés ver
drop policy if exists fotos_ver on storage.objects;
create policy fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.items i
               where i.id = (storage.foldername(name))[2] and i.user_id::text = (storage.foldername(name))[1])
  ));

-- Tope de IA con valores por usuario
create or replace function public.usar_ia(max_dia int, max_mes int) returns text
language plpgsql security definer set search_path = public as $$
declare n_dia int; n_mes int; a record;
begin
  if auth.uid() is null then return 'sin_usuario'; end if;
  select * into a from public.autorizados where lower(email) = lower(auth.jwt() ->> 'email');
  if not found then return 'no_autorizado'; end if;
  max_dia := coalesce(a.max_dia, max_dia);
  max_mes := coalesce(a.max_mes, max_mes);
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select count(*) into n_dia from public.uso_ia
    where user_id = auth.uid() and creado > now() - interval '24 hours';
  select count(*) into n_mes from public.uso_ia
    where user_id = auth.uid()
      and creado >= (date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires');
  if n_dia >= max_dia then return 'dia'; end if;
  if n_mes >= max_mes then return 'mes'; end if;
  insert into public.uso_ia (user_id) values (auth.uid());
  return 'ok';
end $$;
revoke all on function public.usar_ia(int, int) from public, anon;
grant execute on function public.usar_ia(int, int) to authenticated;

-- =====================================================================
--  Grupos de amigos y quién ve cada comida
-- =====================================================================
-- Cada comida tiene "ver": 'yo' (privada), 'grupos' (todos mis grupos) o 'g:<id>' (un grupo)
alter table public.items add column if not exists ver text not null default 'yo';
-- Cada comida es su propia "salida"; quien suma su reseña a la misma salida comparte el grupo
update public.items set grupo = id where grupo is null;

create table if not exists public.grupos_amigos (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  creado_por  uuid not null default auth.uid() references auth.users on delete cascade,
  creado      timestamptz not null default now()
);
create table if not exists public.grupo_miembros (
  grupo_id  uuid not null references public.grupos_amigos on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  creado    timestamptz not null default now(),
  primary key (grupo_id, user_id)
);

-- Funciones aparte para no hacer políticas recursivas
create or replace function public.mis_equipos() returns setof uuid
language sql stable security definer set search_path = public as $$
  select grupo_id from public.grupo_miembros where user_id = auth.uid()
$$;
create or replace function public.mis_companeros() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct m2.user_id from public.grupo_miembros m1
  join public.grupo_miembros m2 on m2.grupo_id = m1.grupo_id
  where m1.user_id = auth.uid()
$$;
revoke all on function public.mis_equipos() from public, anon;
revoke all on function public.mis_companeros() from public, anon;
grant execute on function public.mis_equipos() to authenticated;
grant execute on function public.mis_companeros() to authenticated;

alter table public.grupos_amigos  enable row level security;
alter table public.grupo_miembros enable row level security;
revoke all on public.grupos_amigos, public.grupo_miembros from anon;
grant select, insert, update, delete on public.grupos_amigos, public.grupo_miembros to authenticated;

drop policy if exists ga_ver on public.grupos_amigos;
drop policy if exists ga_crear on public.grupos_amigos;
drop policy if exists ga_editar on public.grupos_amigos;
drop policy if exists ga_borrar on public.grupos_amigos;
create policy ga_ver on public.grupos_amigos for select to authenticated
  using (id in (select public.mis_equipos()) or creado_por = auth.uid());
create policy ga_crear on public.grupos_amigos for insert to authenticated with check (creado_por = auth.uid());
create policy ga_editar on public.grupos_amigos for update to authenticated
  using (id in (select public.mis_equipos())) with check (id in (select public.mis_equipos()));
create policy ga_borrar on public.grupos_amigos for delete to authenticated using (creado_por = auth.uid());

drop policy if exists gm_ver on public.grupo_miembros;
drop policy if exists gm_sumar on public.grupo_miembros;
drop policy if exists gm_salir on public.grupo_miembros;
create policy gm_ver on public.grupo_miembros for select to authenticated
  using (grupo_id in (select public.mis_equipos()));
-- Cualquiera del grupo puede sumar gente; el que lo crea se suma solo al principio
create policy gm_sumar on public.grupo_miembros for insert to authenticated with check (
  grupo_id in (select public.mis_equipos())
  or exists (select 1 from public.grupos_amigos g where g.id = grupo_id and g.creado_por = auth.uid()));
-- Salir uno mismo, o que el creador saque a alguien
create policy gm_salir on public.grupo_miembros for delete to authenticated using (
  user_id = auth.uid()
  or exists (select 1 from public.grupos_amigos g where g.id = grupo_id and g.creado_por = auth.uid()));

-- Ver (no tocar) las comidas que los de mis grupos dejaron visibles
drop policy if exists items_ver_grupos on public.items;
create policy items_ver_grupos on public.items for select to authenticated using (
  (ver = 'grupos' and user_id in (select public.mis_companeros()))
  or ver in (select 'g:' || x::text from public.mis_equipos() x)
);

-- =====================================================================
--  Invitaciones: cualquier usuario puede invitar a un amigo por mail
-- =====================================================================
create table if not exists public.invitaciones (
  id        bigserial primary key,
  email     text not null,
  de        uuid not null default auth.uid() references auth.users on delete cascade,
  grupo_id  uuid references public.grupos_amigos on delete set null,
  usada     boolean not null default false,
  creado    timestamptz not null default now()
);
alter table public.invitaciones enable row level security;
revoke all on public.invitaciones from anon;
grant select, delete on public.invitaciones to authenticated;
drop policy if exists inv_ver on public.invitaciones;
drop policy if exists inv_borrar on public.invitaciones;
create policy inv_ver on public.invitaciones for select to authenticated using (de = auth.uid());
create policy inv_borrar on public.invitaciones for delete to authenticated using (de = auth.uid() and not usada);

-- Da acceso al mail (con tope de IA chico) y, si ya tiene cuenta, lo suma al grupo enseguida
create or replace function public.invitar(p_email text, p_grupo uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email)); u uuid;
begin
  if auth.uid() is null then return 'sin_usuario'; end if;
  if not exists (select 1 from public.autorizados where lower(email) = lower(auth.jwt() ->> 'email')) then return 'no_autorizado'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return 'mail_invalido'; end if;
  if p_grupo is not null and p_grupo not in (select public.mis_equipos()) then return 'grupo_ajeno'; end if;
  if (select count(*) from public.invitaciones where de = auth.uid()) >= 30 then return 'tope'; end if;
  insert into public.autorizados (email, max_dia, max_mes) values (e, 10, 60) on conflict do nothing;
  select id into u from auth.users where lower(email) = e;
  if u is not null then
    if p_grupo is not null then insert into public.grupo_miembros (grupo_id, user_id) values (p_grupo, u) on conflict do nothing; end if;
    insert into public.invitaciones (email, grupo_id, usada) values (e, p_grupo, true);
    return 'ya_tenia_cuenta';
  end if;
  insert into public.invitaciones (email, grupo_id) values (e, p_grupo);
  return 'ok';
end $$;
revoke all on function public.invitar(text, uuid) from public, anon;
grant execute on function public.invitar(text, uuid) to authenticated;

-- Al crear la cuenta: solo si está autorizado; y lo suma a los grupos a los que lo invitaron
create or replace function public.al_crear_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.autorizados where lower(email) = lower(new.email)) then
    raise exception 'EMAIL_NO_AUTORIZADO';
  end if;
  insert into public.grupo_miembros (grupo_id, user_id)
    select distinct grupo_id, new.id from public.invitaciones
    where lower(email) = lower(new.email) and grupo_id is not null and not usada
  on conflict do nothing;
  update public.invitaciones set usada = true where lower(email) = lower(new.email);
  return new;
end $$;
