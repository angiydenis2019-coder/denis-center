import { sb, usuarioActual } from '../supabase.js';
import { cargarIndice, filtrar, tarjetaCliente } from '../buscar.js';
import { montarRecordatorios } from '../recordatorios.js';
import { montarPresupuestosInicio } from './presupuestos.js';
import { cargarNegocio } from '../negocio.js';
import { montarClima } from '../clima.js';
import { tiene } from '../rubros.js';
import { esc, pesos, fechaHora, fecha, etiquetaCobro } from '../util.js';
import { ic } from '../iconos.js';
import { fiestasActivas, saludoFiestas, cuentaFiestas, decorarHero } from '../fiestas.js';

const horaCorta = (iso) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export async function vistaInicio(app) {
  // Perfil: avisar si el usuario todavía no fue activado
  const user = await usuarioActual();
  const { data: perfil } = await sb.from('perfiles').select('nombre, rol, activo').eq('id', user.id).maybeSingle();
  if (!perfil?.activo) {
    app.innerHTML = `<div class="tarjeta"><h1>Usuario pendiente</h1>
      <p>Tu usuario todavía no fue activado. Pedile al administrador que lo active.</p></div>`;
    return;
  }

  const [turnos, deudas, clientes] = await Promise.all([
    sb.from('trabajos_resumen')
      .select('id, fecha_turno, falla_reportada, cliente_id, cliente_nombre, cliente_apellido, equipo_tipo, equipo_marca')
      .eq('estado', 'agendado').order('fecha_turno', { ascending: true, nullsFirst: false }).limit(30),
    sb.from('trabajos_resumen')
      .select('id, fecha_realizado, cliente_id, cliente_nombre, cliente_apellido, total, saldo, estado_cobro')
      .eq('estado', 'realizado').gt('saldo', 0).order('fecha_realizado', { ascending: true }),
    sb.from('clientes').select('id', { count: 'exact', head: true }).eq('eliminado', false),
  ]);
  for (const r of [turnos, deudas, clientes]) if (r.error) throw r.error;

  const hoy = new Date().toDateString();
  const turnosHoy = turnos.data.filter((t) => t.fecha_turno && new Date(t.fecha_turno).toDateString() === hoy);
  const totalDeuda = deudas.data.reduce((s, d) => s + Number(d.saldo), 0);

  const fiestas = fiestasActivas();
  app.innerHTML = `
    <div class="hero">
      <p class="fecha-hoy">${esc(new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^\w/, (c) => c.toUpperCase()))}</p>
      <h1>${fiestas ? esc(saludoFiestas(perfil.nombre)) : `Hola, ${esc(perfil.nombre)}`}</h1>
      ${fiestas && cuentaFiestas() ? `<p class="chip-fiestas">${ic('arbol', 16)} <span>${cuentaFiestas()}</span></p>` : ''}
      <div id="clima" data-mod="clima"></div>
      <input class="buscador" id="buscar-inicio" type="search" placeholder="Buscar cliente, DNI, teléfono${tiene('equipos') ? ' o equipo' : ''}" autocomplete="off" aria-label="Buscar cliente">
    </div>
    <div id="resultados" hidden></div>
    <div id="tablero">
    <div class="resumen dos flota">
      <a class="tarjeta" href="#/agenda"><div class="sub">Turnos hoy</div><div class="numero">${turnosHoy.length}</div>
        <div class="detalle">${turnos.data.length} pendiente${turnos.data.length === 1 ? '' : 's'} ›</div></a>
      <a class="tarjeta" href="#/resumen"><div class="sub">Te deben</div><div class="numero deuda">${pesos(totalDeuda)}</div>
        <div class="detalle">${deudas.data.length} trabajo${deudas.data.length === 1 ? '' : 's'} ›</div></a>
    </div>

    <div class="acciones-rapidas">
      <a class="accion-rapida principal" href="#/trabajo-nuevo"><span class="ico">${ic('herramienta', 28)}</span>Nuevo trabajo</a>
      <a class="accion-rapida" href="#/cliente-nuevo"><span class="ico">${ic('clientes', 28)}</span>Nuevo cliente</a>
      <a class="accion-rapida" href="#/presupuestos"><span class="ico">${ic('documento', 28)}</span>Presupuesto</a>
      <a class="accion-rapida verde" href="#/resumen"><span class="ico">${ic('precio', 28)}</span>Cobrar</a>
    </div>

    ${fiestas ? `<a class="tarjeta tarjeta-fiestas" href="#/tarjeta-fiestas">
      <span class="ico">${ic('regalo', 28)}</span>
      <span class="cuerpo"><b>Saludá a tus clientes</b><span class="sub">Mandales una tarjeta de fiestas con tu logo</span></span>
      <span class="flecha">›</span></a>` : ''}

    <div class="fila"><h2>Próximos turnos</h2><a class="ver-todo" href="#/agenda">Ver agenda ›</a></div>
    ${turnos.data.length ? `<div class="grupo">${turnos.data.slice(0, 8).map((t) => {
      const esHoy = t.fecha_turno && new Date(t.fecha_turno).toDateString() === hoy;
      return `
      <a class="tarjeta fila-turno" href="#/trabajo/${esc(t.id)}">
        <div class="hora">${t.fecha_turno ? `${esHoy ? '<small>Hoy</small>' : `<small>${esc(new Date(t.fecha_turno).toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' }))}</small>`}${esc(horaCorta(t.fecha_turno))}` : '<small>Sin</small>fecha'}</div>
        <div class="cuerpo">
          <div class="titulo">${esc(t.cliente_nombre)} ${esc(t.cliente_apellido)}</div>
          <div class="sub">${esc([t.equipo_tipo, t.equipo_marca].filter(Boolean).join(' '))}${t.falla_reportada ? ' — ' + esc(t.falla_reportada) : ''}</div>
        </div>
        <span class="flecha">›</span>
      </a>`; }).join('')}</div>` : '<p class="vacio">No hay turnos agendados.</p>'}

    <h2>Me deben</h2>
    ${deudas.data.length ? '<div class="grupo">' + deudas.data.map((d) => `
      <a class="tarjeta" href="#/trabajo/${esc(d.id)}">
        <div class="fila">
          <div class="titulo">${esc(d.cliente_nombre)} ${esc(d.cliente_apellido)}</div>
          <strong>${pesos(d.saldo)}</strong>
        </div>
        <div class="sub">Trabajo del ${esc(fecha(d.fecha_realizado))} · total ${pesos(d.total)} ${etiquetaCobro(d.estado_cobro)}</div>
      </a>`).join('') + '</div>' : '<p class="vacio">Nadie te debe nada.</p>'}

    <div id="presupuestos-ini" hidden></div>
    <div id="recordatorios" hidden></div>
    </div>
  `;
  decorarHero(app.querySelector('.hero'));
  if (tiene('clima')) montarClima(app.querySelector('#clima'));
  cargarNegocio().catch(() => {}).finally(() => montarRecordatorios(app.querySelector('#recordatorios')));
  montarPresupuestosInicio(app.querySelector('#presupuestos-ini')).catch(() => {});

  // Buscador: mientras haya texto, muestra resultados en lugar del tablero
  const input = app.querySelector('#buscar-inicio');
  const resultados = app.querySelector('#resultados');
  const tablero = app.querySelector('#tablero');
  let indice = null;
  input.addEventListener('input', async () => {
    const texto = input.value;
    const hay = texto.trim() !== '';
    tablero.hidden = hay;
    resultados.hidden = !hay;
    if (!hay) return;
    if (!indice) {
      resultados.innerHTML = '<p class="vacio">Buscando…</p>';
      try { indice = await cargarIndice(); } catch (err) { resultados.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
    }
    if (input.value !== texto) return; // ya escribió otra cosa
    const res = filtrar(indice, texto).slice(0, 30);
    resultados.innerHTML = res.length
      ? res.map(tarjetaCliente).join('')
      : `<p class="vacio">No se encontró ningún cliente.</p><div class="botones"><a class="btn secundario" href="#/cliente-nuevo">+ Cargar cliente nuevo</a></div>`;
  });
}
