-- 18_rubros.sql — Cada negocio tiene un RUBRO (técnico, odontología, …).
-- El rubro lo elige SOLO el superadministrador. Los negocios que ya existen
-- quedan como 'tecnico' y no notan ningún cambio.

alter table public.negocios
  add column if not exists rubro text not null default 'tecnico';

alter table public.negocios drop constraint if exists negocios_rubro_valido;
alter table public.negocios add constraint negocios_rubro_valido check (rubro in (
  'tecnico', 'odontologia', 'psicologia', 'kinesiologia', 'medicina', 'nutricion',
  'peluqueria', 'barberia', 'estetica', 'maquillaje', 'unas', 'masajes', 'otro'));

-- Nadie cambia su propio rubro desde la app: solo el superadministrador
create or replace function public.proteger_rubro()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rubro is distinct from old.rubro and not public.es_superadmin() then
    raise exception 'El rubro solo lo puede cambiar el administrador de DC';
  end if;
  return new;
end $$;

drop trigger if exists t_proteger_rubro on public.negocios;
create trigger t_proteger_rubro before update on public.negocios
  for each row execute function public.proteger_rubro();

create or replace function public.admin_set_rubro(p_negocio uuid, p_rubro text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_superadmin() then raise exception 'Solo el superadministrador'; end if;
  update public.negocios set rubro = p_rubro where id = p_negocio;
end $$;
revoke all on function public.admin_set_rubro(uuid, text) from public, anon;
grant execute on function public.admin_set_rubro(uuid, text) to authenticated;

-- El listado del panel ahora también devuelve el rubro
drop function if exists public.admin_negocios();
create function public.admin_negocios()
 returns table(id uuid, nombre text, tecnico text, telefono text, activo boolean, creado_en timestamptz,
   usuario_id uuid, email text, ultimo_ingreso timestamptz, debe_cambiar_clave boolean,
   clientes bigint, trabajos bigint, presupuestos bigint, fotos bigint, es_mio boolean,
   terminos_version text, terminos_aceptados_en timestamptz, apellido text, nombre_tecnico text,
   localidad text, rubro text)
 language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not public.es_superadmin() then
    raise exception 'Solo el superadministrador puede ver esto';
  end if;
  return query
  select n.id, n.nombre, n.tecnico, n.telefono, n.activo, n.creado_en,
         p.id, p.email, u.last_sign_in_at, p.debe_cambiar_clave,
         (select count(*) from public.clientes c where c.negocio_id = n.id and not c.eliminado),
         (select count(*) from public.trabajos t where t.negocio_id = n.id and not t.eliminado),
         (select count(*) from public.presupuestos x where x.negocio_id = n.id and not x.eliminado),
         (select count(*) from public.fotos f where f.negocio_id = n.id and not f.eliminado),
         n.id = public.mi_negocio_id(),
         p.terminos_version, p.terminos_aceptados_en,
         n.admin_apellido, n.admin_nombre, n.localidad, n.rubro
  from public.negocios n
  left join lateral (
    select pp.id, pp.email, pp.debe_cambiar_clave, pp.terminos_version, pp.terminos_aceptados_en
    from public.perfiles pp
    where pp.negocio_id = n.id and pp.rol = 'admin' order by pp.creado_en limit 1
  ) p on true
  left join auth.users u on u.id = p.id
  order by (n.id = public.mi_negocio_id()) desc, lower(coalesce(n.admin_apellido, n.tecnico, n.nombre));
end $function$;
revoke all on function public.admin_negocios() from public, anon;
grant execute on function public.admin_negocios() to authenticated;
