-- =====================================================================
--  DC — Consultas: mensajes de técnicos (con o sin cuenta) al administrador
--  Pegar completo en: Supabase > SQL Editor > New query > Run
--  Se puede ejecutar más de una vez sin problema.
-- =====================================================================
begin;

-- Una conversación por técnico con cuenta, o una por persona sin cuenta (con su "token")
create table if not exists public.consultas (
  id               uuid primary key default gen_random_uuid(),
  usuario_id       uuid unique references public.perfiles(id) on delete set null,
  nombre           text not null,
  contacto         text,
  token            uuid not null unique default gen_random_uuid(),
  sin_leer_admin   int not null default 0,
  sin_leer_usuario int not null default 0,
  ultimo_mensaje   timestamptz not null default now(),
  creado_en        timestamptz not null default now()
);

create table if not exists public.consultas_mensajes (
  id           uuid primary key default gen_random_uuid(),
  consulta_id  uuid not null references public.consultas(id) on delete cascade,
  de_admin     boolean not null default false,
  texto        text not null check (char_length(texto) between 1 and 2000),
  avisado_en   timestamptz,
  creado_en    timestamptz not null default now()
);
create index if not exists consultas_mensajes_c on public.consultas_mensajes (consulta_id, creado_en);

-- Nadie las lee directo: todo pasa por las funciones de abajo
alter table public.consultas enable row level security;
alter table public.consultas_mensajes enable row level security;
revoke all on public.consultas, public.consultas_mensajes from anon, authenticated;

-- ---------------------------------------------------------------------
-- Enviar un mensaje (técnico con cuenta, o persona sin cuenta)
--   Con cuenta: va a su única conversación.
--   Sin cuenta: la primera vez manda nombre y contacto; después, el token.
-- ---------------------------------------------------------------------
create or replace function public.consulta_enviar(
  p_texto text, p_token uuid default null, p_nombre text default null, p_contacto text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_c public.consultas%rowtype;
  v_texto text := btrim(coalesce(p_texto, ''));
  v_nombre text;
  v_id uuid;
begin
  if v_texto = '' then raise exception 'Escribí tu consulta'; end if;
  if char_length(v_texto) > 2000 then raise exception 'El mensaje es muy largo (máximo 2000 letras)'; end if;

  if auth.uid() is not null then
    select * into v_c from public.consultas where usuario_id = auth.uid();
    if not found then
      select coalesce(nullif(btrim(coalesce(n.admin_apellido, '') || ', ' || coalesce(n.admin_nombre, ''), ','), ''), p.nombre, p.email)
             || coalesce(' (' || n.nombre || ')', '')
        into v_nombre
        from public.perfiles p left join public.negocios n on n.id = p.negocio_id
       where p.id = auth.uid();
      insert into public.consultas (usuario_id, nombre, contacto)
      values (auth.uid(), coalesce(v_nombre, 'Técnico'), (select email from public.perfiles where id = auth.uid()))
      returning * into v_c;
    end if;
  elsif p_token is not null then
    select * into v_c from public.consultas where token = p_token and usuario_id is null;
    if not found then raise exception 'No se encontró la conversación'; end if;
  else
    if char_length(btrim(coalesce(p_nombre, ''))) < 2 then raise exception 'Escribí tu nombre'; end if;
    if char_length(btrim(coalesce(p_contacto, ''))) < 6 then raise exception 'Dejá un correo o un celular para responderte'; end if;
    -- Límite contra mensajes basura: no más de 20 conversaciones nuevas sin cuenta por hora
    if (select count(*) from public.consultas where usuario_id is null and creado_en > now() - interval '1 hour') >= 20 then
      raise exception 'Hay muchas consultas en este momento. Probá de nuevo en un rato.';
    end if;
    insert into public.consultas (nombre, contacto)
    values (left(btrim(p_nombre), 80), left(btrim(p_contacto), 120))
    returning * into v_c;
  end if;

  -- Límite por conversación: 30 mensajes por hora
  if (select count(*) from public.consultas_mensajes
       where consulta_id = v_c.id and not de_admin and creado_en > now() - interval '1 hour') >= 30 then
    raise exception 'Mandaste muchos mensajes seguidos. Esperá un rato, por favor.';
  end if;

  insert into public.consultas_mensajes (consulta_id, texto) values (v_c.id, v_texto) returning id into v_id;
  update public.consultas set sin_leer_admin = sin_leer_admin + 1, ultimo_mensaje = now() where id = v_c.id;
  return json_build_object('token', case when v_c.usuario_id is null then v_c.token end, 'mensaje_id', v_id);
end $$;

-- Ver la conversación propia (con cuenta) o la de un token (sin cuenta)
create or replace function public.consulta_ver(p_token uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_c public.consultas%rowtype;
begin
  if auth.uid() is not null then
    select * into v_c from public.consultas where usuario_id = auth.uid();
  elsif p_token is not null then
    select * into v_c from public.consultas where token = p_token and usuario_id is null;
  end if;
  if not found or v_c.id is null then return json_build_object('mensajes', '[]'::json); end if;
  update public.consultas set sin_leer_usuario = 0 where id = v_c.id;
  return json_build_object(
    'nombre', v_c.nombre,
    'mensajes', coalesce((select json_agg(json_build_object('de_admin', m.de_admin, 'texto', m.texto, 'creado_en', m.creado_en) order by m.creado_en)
                          from public.consultas_mensajes m where m.consulta_id = v_c.id), '[]'::json));
end $$;

-- Respuestas sin leer del técnico (para el globito)
create or replace function public.consulta_sin_leer()
returns int language sql security definer set search_path = public stable as $$
  select coalesce((select sin_leer_usuario from public.consultas where usuario_id = auth.uid()), 0);
$$;

-- ---------------------------------------------------------------------
-- Administrador
-- ---------------------------------------------------------------------
create or replace function public.admin_consultas()
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.es_superadmin() then raise exception 'Solo el superadministrador'; end if;
  return coalesce((select json_agg(x order by x.ultimo_mensaje desc) from (
    select c.id, c.nombre, c.contacto, c.usuario_id is not null as con_cuenta, c.sin_leer_admin, c.ultimo_mensaje,
           (select m.texto from public.consultas_mensajes m where m.consulta_id = c.id order by m.creado_en desc limit 1) as ultimo_texto,
           (select m.de_admin from public.consultas_mensajes m where m.consulta_id = c.id order by m.creado_en desc limit 1) as ultimo_de_admin
      from public.consultas c) x), '[]'::json);
end $$;

create or replace function public.admin_consulta_ver(p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_c public.consultas%rowtype;
begin
  if not public.es_superadmin() then raise exception 'Solo el superadministrador'; end if;
  select * into v_c from public.consultas where id = p_id;
  if not found then raise exception 'No se encontró la conversación'; end if;
  update public.consultas set sin_leer_admin = 0 where id = p_id;
  return json_build_object(
    'id', v_c.id, 'nombre', v_c.nombre, 'contacto', v_c.contacto, 'con_cuenta', v_c.usuario_id is not null,
    'mensajes', coalesce((select json_agg(json_build_object('de_admin', m.de_admin, 'texto', m.texto, 'creado_en', m.creado_en) order by m.creado_en)
                          from public.consultas_mensajes m where m.consulta_id = p_id), '[]'::json));
end $$;

create or replace function public.admin_consulta_responder(p_id uuid, p_texto text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_texto text := btrim(coalesce(p_texto, ''));
begin
  if not public.es_superadmin() then raise exception 'Solo el superadministrador'; end if;
  if v_texto = '' then raise exception 'Escribí la respuesta'; end if;
  insert into public.consultas_mensajes (consulta_id, de_admin, texto) values (p_id, true, left(v_texto, 2000)) returning id into v_id;
  update public.consultas set sin_leer_usuario = sin_leer_usuario + 1, sin_leer_admin = 0, ultimo_mensaje = now() where id = p_id;
  return v_id;
end $$;

create or replace function public.admin_consultas_sin_leer()
returns int language sql security definer set search_path = public stable as $$
  select case when public.es_superadmin() then coalesce((select sum(sin_leer_admin)::int from public.consultas), 0) else 0 end;
$$;

create or replace function public.admin_consulta_borrar(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_superadmin() then raise exception 'Solo el superadministrador'; end if;
  delete from public.consultas where id = p_id;
end $$;

-- Permisos
revoke execute on function public.consulta_enviar(text, uuid, text, text) from public;
revoke execute on function public.consulta_ver(uuid) from public;
revoke execute on function public.consulta_sin_leer() from public, anon;
revoke execute on function public.admin_consultas() from public, anon;
revoke execute on function public.admin_consulta_ver(uuid) from public, anon;
revoke execute on function public.admin_consulta_responder(uuid, text) from public, anon;
revoke execute on function public.admin_consultas_sin_leer() from public, anon;
revoke execute on function public.admin_consulta_borrar(uuid) from public, anon;
grant execute on function public.consulta_enviar(text, uuid, text, text) to anon, authenticated;
grant execute on function public.consulta_ver(uuid) to anon, authenticated;
grant execute on function public.consulta_sin_leer() to authenticated;
grant execute on function public.admin_consultas() to authenticated;
grant execute on function public.admin_consulta_ver(uuid) to authenticated;
grant execute on function public.admin_consulta_responder(uuid, text) to authenticated;
grant execute on function public.admin_consultas_sin_leer() to authenticated;
grant execute on function public.admin_consulta_borrar(uuid) to authenticated;

commit;
