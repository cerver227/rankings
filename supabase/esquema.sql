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
