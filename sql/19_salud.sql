-- 19_salud.sql — Historia clínica para rubros de salud (odontología primero).
-- Reglas:
--   * Cada negocio ve SOLO sus pacientes. El superadministrador tampoco ve
--     las historias clínicas de otros (las políticas usan solo mi_negocio()).
--   * Las evoluciones y los consentimientos NO se pueden modificar ni borrar
--     (Ley 26.529 art. 15 y 18): para corregir se agrega una corrección.
--   * Los antecedentes se pueden actualizar, pero cada cambio queda guardado.
--   * Un paciente con historia clínica no se puede borrar de la base.

-- Datos del paciente (sirven para cualquier rubro de salud)
alter table public.clientes add column if not exists obra_social text;
alter table public.clientes add column if not exists nro_afiliado text;
alter table public.clientes add column if not exists fecha_nacimiento date;

-- Matrícula del profesional (sale en el consentimiento y en las copias)
alter table public.negocios add column if not exists matricula text;

-- ---------------------------------------------------------------------
-- Antecedentes (uno por paciente)
-- ---------------------------------------------------------------------
create table if not exists public.salud_antecedentes (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null default public.mi_negocio() references public.negocios(id),
  cliente_id      uuid not null unique references public.clientes(id) on delete restrict,
  alergias        text,
  medicacion      text,
  enfermedades    text,
  otros           text,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid default auth.uid()
);

-- Cada versión anterior de los antecedentes queda guardada acá
create table if not exists public.salud_antecedentes_historial (
  id            bigint generated always as identity primary key,
  negocio_id    uuid not null references public.negocios(id),
  cliente_id    uuid not null references public.clientes(id) on delete restrict,
  datos         jsonb not null,
  guardado_en   timestamptz not null default now(),
  guardado_por  uuid default auth.uid()
);

create or replace function public.salud_antecedentes_guardar_historial()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Los antecedentes no se pueden borrar';
  end if;
  if new.negocio_id <> old.negocio_id or new.cliente_id <> old.cliente_id then
    raise exception 'No se puede cambiar el paciente de los antecedentes';
  end if;
  insert into public.salud_antecedentes_historial (negocio_id, cliente_id, datos)
  values (old.negocio_id, old.cliente_id, to_jsonb(old));
  new.actualizado_en := now();
  new.actualizado_por := auth.uid();
  return new;
end $$;

drop trigger if exists t_salud_antecedentes on public.salud_antecedentes;
create trigger t_salud_antecedentes before update or delete on public.salud_antecedentes
  for each row execute function public.salud_antecedentes_guardar_historial();

-- ---------------------------------------------------------------------
-- Evoluciones (lo que se hizo en cada visita). Solo se agregan.
-- ---------------------------------------------------------------------
create table if not exists public.salud_evoluciones (
  id           uuid primary key default gen_random_uuid(),
  negocio_id   uuid not null default public.mi_negocio() references public.negocios(id),
  cliente_id   uuid not null references public.clientes(id) on delete restrict,
  trabajo_id   uuid references public.trabajos(id) on delete restrict,
  fecha        timestamptz not null default now(),
  pieza        text,
  texto        text not null check (length(trim(texto)) > 0 and length(texto) <= 5000),
  corrige_id   uuid references public.salud_evoluciones(id) on delete restrict,
  profesional  text,
  creado_en    timestamptz not null default now(),
  creado_por   uuid default auth.uid()
);
create index if not exists salud_evoluciones_paciente on public.salud_evoluciones (cliente_id, fecha desc);

-- ---------------------------------------------------------------------
-- Consentimientos firmados. Solo se agregan.
-- ---------------------------------------------------------------------
create table if not exists public.salud_consentimientos (
  id           uuid primary key default gen_random_uuid(),
  negocio_id   uuid not null default public.mi_negocio() references public.negocios(id),
  cliente_id   uuid not null references public.clientes(id) on delete restrict,
  tipo         text not null default 'datos' check (tipo in ('datos', 'tratamiento')),
  version      text not null,
  texto        text not null,
  firma        text not null check (length(firma) < 400000),
  aclaracion   text,
  firmado_en   timestamptz not null default now(),
  creado_por   uuid default auth.uid()
);
create index if not exists salud_consentimientos_paciente on public.salud_consentimientos (cliente_id, firmado_en desc);

-- ---------------------------------------------------------------------
-- Registro de accesos y cambios
-- ---------------------------------------------------------------------
create table if not exists public.salud_registro (
  id          bigint generated always as identity primary key,
  negocio_id  uuid not null default public.mi_negocio() references public.negocios(id),
  cliente_id  uuid references public.clientes(id) on delete restrict,
  usuario_id  uuid default auth.uid(),
  accion      text not null check (accion in ('ver', 'evolucion', 'antecedentes', 'consentimiento', 'copia')),
  en          timestamptz not null default now()
);
create index if not exists salud_registro_paciente on public.salud_registro (cliente_id, en desc);

-- Las tablas que solo se agregan: nadie modifica ni borra, ni siquiera con la clave de servicio
create or replace function public.salud_solo_agregar()
returns trigger language plpgsql as $$
begin
  raise exception 'Este registro de la historia clínica no se puede modificar ni borrar. Para corregir, agregá una corrección.';
end $$;

do $$
declare t text;
begin
  foreach t in array array['salud_evoluciones', 'salud_consentimientos', 'salud_registro', 'salud_antecedentes_historial'] loop
    execute format('drop trigger if exists t_%1$s_solo_agregar on public.%1$s', t);
    execute format('create trigger t_%1$s_solo_agregar before update or delete on public.%1$s for each row execute function public.salud_solo_agregar()', t);
  end loop;
end $$;

-- Al agregar una evolución, antecedentes o consentimiento se anota en el registro
create or replace function public.salud_anotar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.salud_registro (negocio_id, cliente_id, usuario_id, accion)
  values (new.negocio_id, new.cliente_id, auth.uid(),
          case tg_table_name when 'salud_evoluciones' then 'evolucion'
                             when 'salud_consentimientos' then 'consentimiento'
                             else 'antecedentes' end);
  return new;
end $$;

drop trigger if exists t_salud_evoluciones_anotar on public.salud_evoluciones;
create trigger t_salud_evoluciones_anotar after insert on public.salud_evoluciones
  for each row execute function public.salud_anotar();
drop trigger if exists t_salud_consentimientos_anotar on public.salud_consentimientos;
create trigger t_salud_consentimientos_anotar after insert on public.salud_consentimientos
  for each row execute function public.salud_anotar();
drop trigger if exists t_salud_antecedentes_anotar on public.salud_antecedentes;
create trigger t_salud_antecedentes_anotar after insert or update on public.salud_antecedentes
  for each row execute function public.salud_anotar();

-- ---------------------------------------------------------------------
-- Seguridad por fila: solo el propio negocio, y el paciente tiene que ser suyo
-- ---------------------------------------------------------------------
alter table public.salud_antecedentes enable row level security;
alter table public.salud_antecedentes_historial enable row level security;
alter table public.salud_evoluciones enable row level security;
alter table public.salud_consentimientos enable row level security;
alter table public.salud_registro enable row level security;

create or replace function public.paciente_mio(p_cliente uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clientes c where c.id = p_cliente and c.negocio_id = public.mi_negocio());
$$;

drop policy if exists salud_antecedentes_ver on public.salud_antecedentes;
drop policy if exists salud_antecedentes_crear on public.salud_antecedentes;
drop policy if exists salud_antecedentes_editar on public.salud_antecedentes;
create policy salud_antecedentes_ver on public.salud_antecedentes for select to authenticated
  using (negocio_id = public.mi_negocio());
create policy salud_antecedentes_crear on public.salud_antecedentes for insert to authenticated
  with check (negocio_id = public.mi_negocio() and public.paciente_mio(cliente_id));
create policy salud_antecedentes_editar on public.salud_antecedentes for update to authenticated
  using (negocio_id = public.mi_negocio()) with check (negocio_id = public.mi_negocio());

drop policy if exists salud_antecedentes_historial_ver on public.salud_antecedentes_historial;
create policy salud_antecedentes_historial_ver on public.salud_antecedentes_historial for select to authenticated
  using (negocio_id = public.mi_negocio());

drop policy if exists salud_evoluciones_ver on public.salud_evoluciones;
drop policy if exists salud_evoluciones_crear on public.salud_evoluciones;
create policy salud_evoluciones_ver on public.salud_evoluciones for select to authenticated
  using (negocio_id = public.mi_negocio());
create policy salud_evoluciones_crear on public.salud_evoluciones for insert to authenticated
  with check (negocio_id = public.mi_negocio() and public.paciente_mio(cliente_id)
              and (corrige_id is null or exists (select 1 from public.salud_evoluciones e
                   where e.id = corrige_id and e.cliente_id = salud_evoluciones.cliente_id)));

drop policy if exists salud_consentimientos_ver on public.salud_consentimientos;
drop policy if exists salud_consentimientos_crear on public.salud_consentimientos;
create policy salud_consentimientos_ver on public.salud_consentimientos for select to authenticated
  using (negocio_id = public.mi_negocio());
create policy salud_consentimientos_crear on public.salud_consentimientos for insert to authenticated
  with check (negocio_id = public.mi_negocio() and public.paciente_mio(cliente_id));

drop policy if exists salud_registro_ver on public.salud_registro;
drop policy if exists salud_registro_crear on public.salud_registro;
create policy salud_registro_ver on public.salud_registro for select to authenticated
  using (negocio_id = public.mi_negocio());
create policy salud_registro_crear on public.salud_registro for insert to authenticated
  with check (negocio_id = public.mi_negocio() and accion in ('ver', 'copia')
              and (cliente_id is null or public.paciente_mio(cliente_id)));

revoke all on public.salud_antecedentes, public.salud_antecedentes_historial, public.salud_evoluciones,
  public.salud_consentimientos, public.salud_registro from anon;
grant select, insert, update on public.salud_antecedentes to authenticated;
grant select on public.salud_antecedentes_historial to authenticated;
grant select, insert on public.salud_evoluciones, public.salud_consentimientos, public.salud_registro to authenticated;
revoke all on function public.paciente_mio(uuid) from public, anon;
grant execute on function public.paciente_mio(uuid) to authenticated;
