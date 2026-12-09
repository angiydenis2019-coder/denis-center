-- 20_odontograma.sql — Odontograma por paciente (numeración FDI).
-- Cada marca se agrega y no se modifica ni se borra; para quitar una marca
-- se agrega otra que la anula (anula_id). Colores según la convención:
-- rojo = a realizar / patología, azul = existente / realizado.

create table if not exists public.salud_odontograma (
  id          uuid primary key default gen_random_uuid(),
  negocio_id  uuid not null default public.mi_negocio() references public.negocios(id),
  cliente_id  uuid not null references public.clientes(id) on delete restrict,
  pieza       smallint not null check (
                ((pieza / 10) between 1 and 4 and (pieza % 10) between 1 and 8) or
                ((pieza / 10) between 5 and 8 and (pieza % 10) between 1 and 5)),
  cara        text check (cara in ('O', 'M', 'D', 'V', 'L')),
  estado      text not null check (estado in ('caries', 'obturacion', 'sellante', 'fractura',
                'ausente', 'extraccion', 'corona', 'endodoncia', 'implante', 'protesis', 'otro')),
  tipo        text not null default 'realizar' check (tipo in ('realizar', 'existente')),
  nota        text check (length(nota) <= 500),
  anula_id    uuid references public.salud_odontograma(id) on delete restrict,
  fecha       timestamptz not null default now(),
  creado_en   timestamptz not null default now(),
  creado_por  uuid default auth.uid()
);
create index if not exists salud_odontograma_paciente on public.salud_odontograma (cliente_id, creado_en);

drop trigger if exists t_salud_odontograma_solo_agregar on public.salud_odontograma;
create trigger t_salud_odontograma_solo_agregar before update or delete on public.salud_odontograma
  for each row execute function public.salud_solo_agregar();

-- El registro de accesos ahora también anota el odontograma
alter table public.salud_registro drop constraint if exists salud_registro_accion_check;
alter table public.salud_registro add constraint salud_registro_accion_check
  check (accion in ('ver', 'evolucion', 'antecedentes', 'consentimiento', 'copia', 'odontograma'));

create or replace function public.salud_anotar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.salud_registro (negocio_id, cliente_id, usuario_id, accion)
  values (new.negocio_id, new.cliente_id, auth.uid(),
          case tg_table_name when 'salud_evoluciones' then 'evolucion'
                             when 'salud_consentimientos' then 'consentimiento'
                             when 'salud_odontograma' then 'odontograma'
                             else 'antecedentes' end);
  return new;
end $$;

drop trigger if exists t_salud_odontograma_anotar on public.salud_odontograma;
create trigger t_salud_odontograma_anotar after insert on public.salud_odontograma
  for each row execute function public.salud_anotar();

-- Comprueba que la marca/evolución a la que se refiere es del mismo paciente.
-- (Arregla la regla de 19_salud.sql, que comparaba mal y rechazaba las correcciones.)
create or replace function public.salud_mismo_paciente(p_tabla text, p_ref uuid, p_cliente uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare ok boolean;
begin
  if p_ref is null then return true; end if;
  if p_tabla = 'evoluciones' then
    select exists (select 1 from public.salud_evoluciones e where e.id = p_ref and e.cliente_id = p_cliente
                   and e.negocio_id = public.mi_negocio()) into ok;
  else
    select exists (select 1 from public.salud_odontograma o where o.id = p_ref and o.cliente_id = p_cliente
                   and o.negocio_id = public.mi_negocio()) into ok;
  end if;
  return ok;
end $$;
revoke all on function public.salud_mismo_paciente(text, uuid, uuid) from public, anon;
grant execute on function public.salud_mismo_paciente(text, uuid, uuid) to authenticated;

drop policy if exists salud_evoluciones_crear on public.salud_evoluciones;
create policy salud_evoluciones_crear on public.salud_evoluciones for insert to authenticated
  with check (negocio_id = public.mi_negocio() and public.paciente_mio(cliente_id)
              and public.salud_mismo_paciente('evoluciones', corrige_id, cliente_id));

alter table public.salud_odontograma enable row level security;
drop policy if exists salud_odontograma_ver on public.salud_odontograma;
drop policy if exists salud_odontograma_crear on public.salud_odontograma;
create policy salud_odontograma_ver on public.salud_odontograma for select to authenticated
  using (negocio_id = public.mi_negocio());
create policy salud_odontograma_crear on public.salud_odontograma for insert to authenticated
  with check (negocio_id = public.mi_negocio() and public.paciente_mio(cliente_id)
              and public.salud_mismo_paciente('odontograma', anula_id, cliente_id));

revoke all on public.salud_odontograma from anon;
grant select, insert on public.salud_odontograma to authenticated;
