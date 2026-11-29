-- =====================================================================
--  DC — Equipos en el taller: orden de recepción firmada, avisos,
--       recordatorios y carta documento para equipos que no retiran.
--  Pegar completo en: Supabase > SQL Editor > New query > Run
--  Se puede ejecutar más de una vez sin problema.
-- =====================================================================
begin;

-- Plazos y condiciones de cada negocio (los edita cada técnico)
alter table public.negocios add column if not exists recepcion_dias_gratis int  not null default 30;
alter table public.negocios add column if not exists recepcion_guarda_dia  numeric(12,2) not null default 0;
alter table public.negocios add column if not exists recepcion_dias_carta  int  not null default 60;
alter table public.negocios add column if not exists recepcion_condiciones text;
do $$ begin
  alter table public.negocios add constraint negocios_recepcion_plazos
    check (recepcion_dias_gratis between 0 and 365 and recepcion_dias_carta between 1 and 730 and recepcion_guarda_dia >= 0);
exception when duplicate_object then null; end $$;
grant update (recepcion_dias_gratis, recepcion_guarda_dia, recepcion_dias_carta, recepcion_condiciones)
  on public.negocios to authenticated;

-- Equipos que el cliente deja en el taller
create table if not exists public.recepciones (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null default public.mi_negocio() references public.negocios(id),
  numero          int,
  cliente_id      uuid not null references public.clientes(id),
  equipo_id       uuid references public.equipos(id),
  equipo_texto    text not null check (char_length(equipo_texto) between 1 and 200),
  falla           text,
  estado_ingreso  text,
  sena            numeric(12,2) not null default 0 check (sena >= 0),
  fecha_estimada  date,
  condiciones     text not null,                  -- copia de las condiciones que firmó
  guarda_dia      numeric(12,2) not null default 0,
  dias_gratis     int not null default 30,
  dias_carta      int not null default 60,
  firma           text,                           -- imagen de la firma (data:image/png;base64,…)
  firmado_en      timestamptz,
  trabajo_id      uuid references public.trabajos(id),
  monto           numeric(12,2),                  -- lo que se cobra por la reparación (si no hay trabajo vinculado)
  avisado_en      timestamptz,                    -- se le avisó que está listo
  recordatorio_en timestamptz,
  carta_en        date,                           -- fecha de envío de la carta documento
  retirado_en     timestamptz,
  notas           text,
  tecnico_id      uuid default auth.uid() references public.perfiles(id),
  eliminado       boolean not null default false,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  check (firma is null or char_length(firma) < 400000)
);
create index if not exists recepciones_negocio on public.recepciones (negocio_id, creado_en desc);

alter table public.recepciones enable row level security;
drop policy if exists recepciones_ver on public.recepciones;
drop policy if exists recepciones_crear on public.recepciones;
drop policy if exists recepciones_editar on public.recepciones;
create policy recepciones_ver on public.recepciones for select to authenticated using (negocio_id = public.mi_negocio());
create policy recepciones_crear on public.recepciones for insert to authenticated with check (negocio_id = public.mi_negocio());
create policy recepciones_editar on public.recepciones for update to authenticated
  using (negocio_id = public.mi_negocio()) with check (negocio_id = public.mi_negocio());
revoke all on public.recepciones from anon;
grant select, insert, update on public.recepciones to authenticated;

drop trigger if exists t_recepciones on public.recepciones;
create trigger t_recepciones before update on public.recepciones for each row execute function public.tocar_actualizado();

-- Número de orden correlativo por negocio (cada técnico empieza en 1)
create or replace function public.recepcion_numero()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.numero is null then
    perform pg_advisory_xact_lock(hashtext('recepcion' || new.negocio_id::text));
    select coalesce(max(numero), 0) + 1 into new.numero from public.recepciones where negocio_id = new.negocio_id;
  end if;
  return new;
end $$;
drop trigger if exists t_recepcion_numero on public.recepciones;
create trigger t_recepcion_numero before insert on public.recepciones
  for each row execute function public.recepcion_numero();

commit;
