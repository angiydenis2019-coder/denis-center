// EQUIPOS EN EL TALLER (opcional, dentro de Gestión)
//   Orden de recepción firmada por el cliente, aviso de "listo", recordatorios,
//   cargo por guarda y modelo de carta documento para equipos que no retiran.
//   #/taller  #/taller-condiciones  #/recepcion-nueva  #/recepcion/<id>  #/recepcion/<id>/carta
import { sb } from '../supabase.js';
import { ic } from '../iconos.js';
import { negocio, cargarNegocio, guardarNegocio, actualizarNegocioLocal } from '../negocio.js';
import { esc, pesos, fecha, fechaHora, nombreCompleto, descEquipo, linkWhatsApp, mensajeError } from '../util.js';
import { cargarLogo, renglones } from './recibo.js';

const DIA = 24 * 3600 * 1000;
const hoy0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const numeroOrden = (r) => 'N° ' + String(r.numero || 0).padStart(4, '0');

// ---------------------------------------------------------------------
// Plazos y condiciones
// ---------------------------------------------------------------------
export function plazos(n = negocio()) {
  return {
    gratis: Number(n.recepcion_dias_gratis ?? 30),
    guarda: Number(n.recepcion_guarda_dia ?? 0),
    carta: Number(n.recepcion_dias_carta ?? 60),
  };
}

export function condicionesPorDefecto(p = plazos()) {
  return [
    'Antes de reparar se informa el presupuesto. No se hace ningún trabajo sin la aprobación del cliente.',
    'Cuando el equipo esté listo, se avisa por WhatsApp o llamada al teléfono de esta orden.',
    p.guarda > 0
      ? `El cliente tiene ${p.gratis} días desde el aviso para retirarlo sin cargo. Desde el día ${p.gratis + 1} se cobran ${pesos(p.guarda)} por día en concepto de guarda.`
      : `El cliente tiene ${p.gratis} días desde el aviso para retirarlo.`,
    'El equipo se entrega al pagar la reparación (derecho de retención, art. 2587 del Código Civil y Comercial).',
    `Si a los ${p.carta} días del aviso no fue retirado, se intimará por carta documento y se podrá iniciar el cobro judicial de la reparación${p.guarda > 0 ? ' y la guarda' : ''}.`,
    'La garantía del trabajo es la que figura en el comprobante de pago.',
  ];
}

function condicionesActuales() {
  const propias = (negocio().recepcion_condiciones || '').trim();
  return propias ? propias.split('\n').map((l) => l.trim()).filter(Boolean) : condicionesPorDefecto();
}

// Estado de un equipo según los días desde el aviso
export function situacion(r, ahora = new Date()) {
  if (r.retirado_en) return { paso: 'retirado', texto: 'Retirado', clase: 'pagado', dias: 0, guardaDias: 0, guarda: 0 };
  if (!r.avisado_en) return { paso: 'taller', texto: 'En reparación', clase: 'agendado', dias: 0, guardaDias: 0, guarda: 0 };
  const dias = Math.max(0, Math.floor((ahora - new Date(r.avisado_en)) / DIA));
  const guardaDias = Math.max(0, dias - Number(r.dias_gratis || 0));
  const guarda = guardaDias * Number(r.guarda_dia || 0);
  if (dias >= Number(r.dias_carta || 60)) return { paso: 'carta', texto: `Día ${dias}`, clase: 'vencida', dias, guardaDias, guarda };
  if (dias > Number(r.dias_gratis || 0)) return { paso: 'recordatorio', texto: `Día ${dias}`, clase: 'parcial', dias, guardaDias, guarda };
  return { paso: 'aviso', texto: `Día ${dias}`, clase: 'pagado', dias, guardaDias, guarda };
}

function pasos(s, r) {
  const hechos = { aviso: !!r.avisado_en, recordatorio: !!r.recordatorio_en, carta: !!r.carta_en };
  const actual = { aviso: s.paso === 'aviso', recordatorio: s.paso === 'recordatorio', carta: s.paso === 'carta' };
  const uno = (k, t) => `<div class="paso ${hechos[k] ? 'hecho' : ''} ${actual[k] && !hechos[k] ? 'actual' : ''}"><span></span>${t}${hechos[k] ? ' ✓' : ''}</div>`;
  return `<div class="pasos">${uno('aviso', 'Aviso')}${uno('recordatorio', 'Recordatorio')}${uno('carta', 'Carta documento')}</div>`;
}

// ---------------------------------------------------------------------
// LISTA  #/taller
// ---------------------------------------------------------------------
export async function vistaTaller(app) {
  const filtro = sessionStorage.getItem('dc_taller_filtro') || 'listos';
  app.innerHTML = `
    <p class="miga"><a href="#/gestion">← Gestión</a></p>
    <h1>Equipos en el taller</h1>
    <p class="sub">Para cuando el cliente deja el equipo en tu taller: orden firmada, aviso de listo y, si no lo retira, recordatorio y carta documento.</p>
    <div class="botones">
      <a class="btn" href="#/recepcion-nueva">${ic('mas', 18)} Recibir equipo</a>
      <a class="btn secundario" href="#/taller-condiciones">${ic('editar', 18)} Condiciones y plazos</a>
    </div>
    <div class="chips-filtro" role="group" aria-label="Filtrar">
      <button class="chip-filtro" data-f="taller">En reparación</button>
      <button class="chip-filtro" data-f="listos">Listos sin retirar</button>
      <button class="chip-filtro" data-f="retirados">Retirados</button>
    </div>
    <div id="lista"><p class="vacio">Cargando…</p></div>`;

  const { data, error } = await sb.from('recepciones').select('*').eq('eliminado', false).order('creado_en', { ascending: false }).limit(300);
  const lista = app.querySelector('#lista');
  if (error) {
    lista.innerHTML = `<p class="error">${/recepciones/.test(error.message) ? 'Falta activar esta función en la base de datos (sql/16_recepciones.sql).' : esc(mensajeError(error))}</p>`;
    return;
  }
  const ids = [...new Set(data.map((r) => r.cliente_id))];
  const { data: cls } = ids.length ? await sb.from('clientes').select('id, nombre, apellido, telefono').in('id', ids) : { data: [] };
  const cli = Object.fromEntries((cls || []).map((c) => [c.id, c]));

  const grupos = {
    taller: data.filter((r) => !r.retirado_en && !r.avisado_en),
    listos: data.filter((r) => !r.retirado_en && r.avisado_en).sort((a, b) => new Date(a.avisado_en) - new Date(b.avisado_en)),
    retirados: data.filter((r) => r.retirado_en),
  };
  app.querySelectorAll('[data-f]').forEach((b) => { b.textContent += ` (${grupos[b.dataset.f].length})`; });

  const pintar = (f) => {
    sessionStorage.setItem('dc_taller_filtro', f);
    app.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('activo', b.dataset.f === f));
    const rs = grupos[f];
    lista.innerHTML = rs.length ? rs.map((r) => {
      const c = cli[r.cliente_id] || {};
      const s = situacion(r);
      return `<a class="tarjeta" href="#/recepcion/${esc(r.id)}">
        <div class="fila"><span class="titulo">${esc(nombreCompleto(c) || 'Cliente')}</span><span class="etiqueta ${s.clase}">${esc(s.texto)}</span></div>
        <div class="sub">${esc(r.equipo_texto)} · Orden ${numeroOrden(r)}</div>
        ${f === 'listos' ? pasos(s, r) : ''}
        ${f === 'listos' && s.guarda > 0 ? `<div class="sub">Guarda acumulada: <b>${pesos(s.guarda)}</b> (${s.guardaDias} días)</div>` : ''}
        ${f === 'listos' && s.paso === 'recordatorio' && !r.recordatorio_en ? '<div class="sub" style="color:var(--naranja)">Toca mandarle un recordatorio.</div>' : ''}
        ${f === 'listos' && s.paso === 'carta' && !r.carta_en ? '<div class="sub" style="color:var(--rojo)">Corresponde intimarlo por carta documento.</div>' : ''}
        ${f === 'retirados' ? `<div class="sub">Retirado el ${esc(fecha(r.retirado_en))}</div>` : ''}
      </a>`;
    }).join('') : `<p class="vacio">${{ taller: 'No hay equipos en reparación.', listos: 'No hay equipos listos esperando que los retiren.', retirados: 'Todavía no hay equipos retirados.' }[f]}</p>`;
  };
  app.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => pintar(b.dataset.f)));
  pintar(filtro);
}

// ---------------------------------------------------------------------
// CONDICIONES Y PLAZOS  #/taller-condiciones
// ---------------------------------------------------------------------
export async function vistaTallerCondiciones(app) {
  await cargarNegocio().catch(() => {});
  const n = negocio();
  const p = plazos(n);
  app.innerHTML = `
    <p class="miga"><a href="#/taller">← Equipos en el taller</a></p>
    <h1>Condiciones y plazos</h1>
    <form id="f-cond" class="tarjeta">
      <label for="c-gratis">Días sin cargo después del aviso</label>
      <input id="c-gratis" name="gratis" type="number" min="0" max="365" inputmode="numeric" value="${p.gratis}" required>
      <label for="c-guarda">Cargo por día de guarda después de ese plazo ($)</label>
      <input id="c-guarda" name="guarda" type="number" min="0" step="1" inputmode="numeric" value="${p.guarda || ''}" placeholder="0 = sin cargo">
      <label for="c-carta">A los cuántos días del aviso sugerir la carta documento</label>
      <input id="c-carta" name="carta" type="number" min="1" max="730" inputmode="numeric" value="${p.carta}" required>
      <label for="c-texto">Condiciones que firma el cliente <span class="ayuda">— una por renglón</span></label>
      <textarea id="c-texto" name="texto" rows="9">${esc(condicionesActuales().join('\n'))}</textarea>
      <button type="button" class="btn-texto" id="c-reset">Volver al texto sugerido (con los plazos de arriba)</button>
      <p class="sub">Los cambios valen para las órdenes nuevas. Cada orden guarda las condiciones que firmó el cliente.</p>
      <p class="msg" hidden></p>
      <div class="botones"><button class="btn" type="submit">Guardar</button></div>
    </form>
    <div class="tarjeta banner">⚖️ Las condiciones sugeridas siguen la ley argentina (retención del art. 2587 del Código Civil y Comercial), pero no reemplazan a un abogado. Si vas a cobrar montos altos, que un abogado de tu zona las lea una vez.</div>`;

  const f = app.querySelector('#f-cond');
  const msg = f.querySelector('.msg');
  f.querySelector('#c-reset').addEventListener('click', () => {
    f.texto.value = condicionesPorDefecto({ gratis: Number(f.gratis.value) || 0, guarda: Number(f.guarda.value) || 0, carta: Number(f.carta.value) || 60 }).join('\n');
  });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nuevos = { gratis: Number(f.gratis.value) || 0, guarda: Number(f.guarda.value) || 0, carta: Number(f.carta.value) || 60 };
    const texto = f.texto.value.trim();
    const sugerido = condicionesPorDefecto(nuevos).join('\n');
    const cambios = {
      recepcion_dias_gratis: nuevos.gratis,
      recepcion_guarda_dia: nuevos.guarda,
      recepcion_dias_carta: nuevos.carta,
      // Si es el texto sugerido no se guarda: así se actualiza solo cuando cambian los plazos
      recepcion_condiciones: texto && texto !== sugerido && texto !== condicionesPorDefecto(p).join('\n') ? texto : null,
    };
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    try {
      const { error } = await guardarNegocio(cambios);
      if (error) throw error;
      actualizarNegocioLocal(cambios);
      msg.hidden = false; msg.className = 'msg ok'; msg.textContent = '✔ Guardado.';
    } catch (e) { msg.hidden = false; msg.className = 'msg error'; msg.textContent = mensajeError(e); }
    b.disabled = false;
  });
}

// ---------------------------------------------------------------------
// RECIBIR EQUIPO  #/recepcion-nueva[/clienteId]
// ---------------------------------------------------------------------
export async function vistaRecepcionNueva(app, clienteId) {
  await cargarNegocio().catch(() => {});
  const { data: clientes, error } = await sb.from('clientes').select('id, nombre, apellido, dni, telefono')
    .eq('eliminado', false).order('apellido').limit(2000);
  if (error) throw error;
  const condiciones = condicionesActuales();
  const p = plazos();
  const manana = new Date(Date.now() + 3 * DIA).toISOString().slice(0, 10);

  app.innerHTML = `
    <p class="miga"><a href="#/taller">← Equipos en el taller</a></p>
    <h1>Recibir equipo</h1>
    <form id="f-rec" class="tarjeta" autocomplete="off">
      <label for="r-cli">Cliente *</label>
      <select id="r-cli" name="cliente_id" required>
        <option value="">— Elegí un cliente —</option>
        ${clientes.map((c) => `<option value="${esc(c.id)}" ${c.id === clienteId ? 'selected' : ''}>${esc([c.apellido, c.nombre].filter(Boolean).join(', '))}${c.dni ? ' · ' + esc(c.dni) : ''}</option>`).join('')}
      </select>
      <p class="sub" style="margin-top:4px"><a href="#/cliente-nuevo">+ Cargar cliente nuevo</a> y después volvé acá.</p>
      <label for="r-eq">Equipo *</label>
      <select id="r-eq" name="equipo_id"><option value="">— Elegí primero el cliente —</option></select>
      <div id="r-eqtxt-caja" hidden style="margin-top:8px"><input id="r-eqtxt" name="equipo_texto" maxlength="200" placeholder="Ej: Lavarropas Drean Next 8.14" aria-label="Qué equipo deja"></div>
      <label for="r-falla">Falla que cuenta el cliente</label>
      <textarea id="r-falla" name="falla" rows="2"></textarea>
      <label for="r-estado">Cómo lo deja <span class="ayuda">— accesorios, golpes, rayones</span></label>
      <input id="r-estado" name="estado_ingreso" maxlength="300">
      <div class="dos-col">
        <div><label for="r-sena">Seña ($)</label><input id="r-sena" name="sena" type="number" min="0" step="1" inputmode="numeric" placeholder="0"></div>
        <div><label for="r-fecha">Listo aprox.</label><input id="r-fecha" name="fecha_estimada" type="date" value="${manana}"></div>
      </div>

      <h3 style="margin:18px 0 6px">Condiciones</h3>
      <ol class="condiciones">${condiciones.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>
      <p class="sub" style="margin-top:0"><a href="#/taller-condiciones">Cambiar condiciones y plazos</a></p>

      <h3 style="margin:18px 0 6px">Firma del cliente</h3>
      <p class="sub" style="margin:0 0 6px">Que firme con el dedo en el recuadro.</p>
      <div class="firma-caja"><canvas id="r-firma" aria-label="Recuadro para firmar"></canvas>
        <button type="button" class="btn-texto" id="r-borrar">Borrar</button></div>
      <label class="fila" style="font-weight:500; gap:10px; justify-content:flex-start; cursor:pointer; margin-top:10px">
        <input type="checkbox" name="acepta" style="width:22px;height:22px;flex:none" required>
        <span>El cliente leyó y acepta las condiciones.</span>
      </label>
      <p class="msg error" hidden></p>
      <div class="botones"><button class="btn ancho" type="submit">${ic('check', 18)} Guardar orden</button></div>
    </form>`;

  const f = app.querySelector('#f-rec');
  const selEq = f.equipo_id, txtEq = f.equipo_texto, cajaEq = app.querySelector('#r-eqtxt-caja');
  let equipos = [];
  const cargarEquipos = async () => {
    const id = f.cliente_id.value;
    if (!id) { selEq.innerHTML = '<option value="">— Elegí primero el cliente —</option>'; cajaEq.hidden = true; return; }
    const { data } = await sb.from('equipos').select('*').eq('cliente_id', id).eq('eliminado', false);
    equipos = data || [];
    selEq.innerHTML = equipos.map((e) => `<option value="${esc(e.id)}">${esc(descEquipo(e) || 'Equipo')}</option>`).join('')
      + '<option value="otro">Otro equipo (escribirlo)</option>';
    selEq.value = equipos[0]?.id || 'otro';
    cajaEq.hidden = selEq.value !== 'otro';
  };
  f.cliente_id.addEventListener('change', cargarEquipos);
  selEq.addEventListener('change', () => { cajaEq.hidden = selEq.value !== 'otro'; if (!cajaEq.hidden) txtEq.focus(); });
  if (clienteId) await cargarEquipos();

  const firma = padFirma(app.querySelector('#r-firma'));
  app.querySelector('#r-borrar').addEventListener('click', () => firma.borrar());

  const err = f.querySelector('.msg');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    err.hidden = true;
    const eqSel = equipos.find((e) => e.id === selEq.value);
    const equipoTexto = eqSel ? descEquipo(eqSel) : txtEq.value.trim();
    if (!equipoTexto) { err.hidden = false; err.textContent = 'Escribí qué equipo deja.'; return; }
    if (firma.vacia()) { err.hidden = false; err.textContent = 'Falta la firma del cliente.'; return; }
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    const fila = {
      id: crypto.randomUUID(),
      cliente_id: f.cliente_id.value,
      equipo_id: eqSel?.id || null,
      equipo_texto: equipoTexto,
      falla: f.falla.value.trim() || null,
      estado_ingreso: f.estado_ingreso.value.trim() || null,
      sena: Number(f.sena.value) || 0,
      fecha_estimada: f.fecha_estimada.value || null,
      condiciones: condiciones.join('\n'),
      guarda_dia: p.guarda, dias_gratis: p.gratis, dias_carta: p.carta,
      firma: firma.imagen(), firmado_en: new Date().toISOString(),
    };
    const { error: e } = await sb.from('recepciones').insert(fila);
    if (e) { err.hidden = false; err.textContent = mensajeError(e); b.disabled = false; return; }
    location.hash = `#/recepcion/${fila.id}/nueva`;
  });
}

// Recuadro para firmar con el dedo
export function padFirma(canvas) {
  const ctx = canvas.getContext('2d');
  let trazos = 0, dibujando = false, ult = null;
  const ajustar = () => {
    const r = canvas.getBoundingClientRect();
    const k = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * k); canvas.height = Math.round(r.height * k);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b2e5c';
    trazos = 0;
  };
  ajustar();
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); dibujando = true; ult = pos(e); });
  canvas.addEventListener('pointermove', (e) => {
    if (!dibujando) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(ult.x, ult.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ult = p; trazos++;
  });
  const fin = () => { dibujando = false; };
  canvas.addEventListener('pointerup', fin); canvas.addEventListener('pointercancel', fin);
  return {
    vacia: () => trazos < 5,
    borrar: () => ajustar(),
    imagen: () => {
      // Se guarda chica y en PNG para no ocupar lugar
      const out = document.createElement('canvas');
      const w = 500, h = Math.round(500 * canvas.height / canvas.width);
      out.width = w; out.height = h;
      out.getContext('2d').drawImage(canvas, 0, 0, w, h);
      return out.toDataURL('image/png');
    },
  };
}

// ---------------------------------------------------------------------
// DETALLE  #/recepcion/<id>   (y /carta)
// ---------------------------------------------------------------------
async function cargarRecepcion(id) {
  const { data: r, error } = await sb.from('recepciones').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!r) return null;
  const { data: c } = await sb.from('clientes').select('*').eq('id', r.cliente_id).maybeSingle();
  return { r, c: c || {} };
}

export async function vistaRecepcion(app, id, extra) {
  await cargarNegocio().catch(() => {});
  if (extra === 'carta') return vistaCarta(app, id);
  const d = await cargarRecepcion(id);
  if (!d) { app.innerHTML = '<p class="vacio">Orden no encontrada.</p>'; return; }
  const { r, c } = d;
  const s = situacion(r);
  const n = negocio();
  const nombre = nombreCompleto(c);
  const monto = Number(r.monto || 0);
  const deuda = monto + s.guarda;

  const msjListo = `Hola ${c.nombre || ''}, tu ${r.equipo_texto} ya está listo (orden ${numeroOrden(r)}).`
    + (monto ? ` El total de la reparación es ${pesos(monto)}.` : '')
    + ` Podés pasar a retirarlo. ${n.nombre ? '— ' + n.nombre : ''}`;
  const msjRecordatorio = `Hola ${c.nombre || ''}, te recuerdo que tu ${r.equipo_texto} está listo desde el ${fecha(r.avisado_en)} (orden ${numeroOrden(r)}).`
    + (r.guarda_dia > 0 ? ` Según lo firmado, desde el día ${Number(r.dias_gratis) + 1} corren ${pesos(r.guarda_dia)} por día de guarda${s.guarda > 0 ? ` (hoy suman ${pesos(s.guarda)})` : ''}.` : '')
    + ' ¿Cuándo pasás a buscarlo?';

  app.innerHTML = `
    <p class="miga"><a href="#/taller">← Equipos en el taller</a></p>
    <h1>${esc(nombre || 'Cliente')}</h1>
    <div class="etiquetas"><span class="etiqueta ${s.clase}">${esc(s.paso === 'taller' ? 'En reparación' : s.paso === 'retirado' ? 'Retirado' : 'Listo · ' + s.texto)}</span>
      <span class="sub">Orden ${numeroOrden(r)} · ${esc(fechaHora(r.creado_en))}</span></div>
    ${extra === 'nueva' ? '<div class="tarjeta banner ok">✔ Orden guardada. Mandale el comprobante al cliente.</div>' : ''}

    <div class="tarjeta">
      <div class="dato"><b>Equipo</b> ${esc(r.equipo_texto)}</div>
      ${r.falla ? `<div class="dato"><b>Falla</b> ${esc(r.falla)}</div>` : ''}
      ${r.estado_ingreso ? `<div class="dato"><b>Cómo lo dejó</b> ${esc(r.estado_ingreso)}</div>` : ''}
      ${Number(r.sena) ? `<div class="dato"><b>Seña</b> ${pesos(r.sena)}</div>` : ''}
      ${r.fecha_estimada ? `<div class="dato"><b>Listo aprox.</b> ${esc(fecha(r.fecha_estimada))}</div>` : ''}
      ${r.avisado_en ? `<div class="dato"><b>Aviso de listo</b> ${esc(fecha(r.avisado_en))}</div>` : ''}
      ${r.recordatorio_en ? `<div class="dato"><b>Recordatorio</b> ${esc(fecha(r.recordatorio_en))}</div>` : ''}
      ${r.carta_en ? `<div class="dato"><b>Carta documento</b> enviada el ${esc(fecha(r.carta_en))}</div>` : ''}
      ${r.retirado_en ? `<div class="dato"><b>Retirado</b> ${esc(fecha(r.retirado_en))}</div>` : ''}
    </div>

    <div class="botones"><a class="btn secundario" href="#/recepcion/${esc(r.id)}/comprobante">${ic('documento', 18)} Comprobante para el cliente</a></div>

    ${!r.retirado_en ? `
    <h2>Cobro</h2>
    <form id="f-monto" class="tarjeta">
      <label for="m-monto">Total de la reparación ($)</label>
      <div class="fila" style="gap:8px"><input id="m-monto" name="monto" type="number" min="0" step="1" inputmode="numeric" value="${monto || ''}" placeholder="Lo que cobrás por el arreglo" style="flex:1">
        <button class="btn secundario" type="submit" style="flex:none">Guardar</button></div>
      ${s.guarda > 0 ? `<div class="fila" style="margin-top:10px"><span>Guarda (${s.guardaDias} días × ${pesos(r.guarda_dia)})</span><b>${pesos(s.guarda)}</b></div>
        <div class="fila"><span><b>Total a cobrar hoy</b></span><b>${pesos(deuda)}</b></div>` : ''}
    </form>

    <h2>Pasos</h2>
    ${r.avisado_en ? pasos(s, r) : ''}
    <div class="tarjeta">
      ${!r.avisado_en ? `
        <p style="margin-top:0">Cuando termines la reparación, avisale que está listo. Desde ese día se cuentan los plazos.</p>
        <div class="botones">${c.telefono ? `<a class="btn whatsapp" id="b-avisar" href="${esc(linkWhatsApp(c.telefono, msjListo))}" target="_blank" rel="noopener">${ic('chat', 18)} Avisar que está listo</a>` : ''}
          <button class="btn secundario" type="button" id="b-avisado">Ya le avisé${c.telefono ? ' por otro medio' : ''}</button></div>`
      : `
        ${s.paso === 'aviso' ? `<p style="margin-top:0">Le avisaste el ${esc(fecha(r.avisado_en))}. Tiene ${Math.max(0, Number(r.dias_gratis) - s.dias)} días más sin cargo.</p>` : ''}
        ${s.paso !== 'aviso' ? `<p style="margin-top:0">Pasaron <b>${s.dias} días</b> desde el aviso.</p>` : ''}
        <div class="botones">
          ${c.telefono ? `<a class="btn ${s.paso === 'recordatorio' ? 'whatsapp' : 'secundario'}" id="b-record" href="${esc(linkWhatsApp(c.telefono, msjRecordatorio))}" target="_blank" rel="noopener">${ic('chat', 18)} Mandar recordatorio</a>` : ''}
          <a class="btn ${s.paso === 'carta' ? '' : 'secundario'}" href="#/recepcion/${esc(r.id)}/carta">${ic('documento', 18)} Carta documento</a>
        </div>`}
    </div>
    <div class="botones"><button class="btn ancho verde" type="button" id="b-retirado">${ic('check', 18)} El cliente lo retiró</button></div>` : ''}

    ${r.firma ? `<h2>Firma del cliente</h2><div class="tarjeta"><img src="${esc(r.firma)}" alt="Firma de ${esc(nombre)}" style="max-width:100%;height:auto;display:block">
      <div class="sub">Firmó el ${esc(fechaHora(r.firmado_en))} y aceptó estas condiciones:</div>
      <ol class="condiciones">${String(r.condiciones).split('\n').filter(Boolean).map((l) => `<li>${esc(l)}</li>`).join('')}</ol></div>` : ''}

    <div class="botones" style="justify-content:center; margin-top:20px"><button class="btn-texto peligro" type="button" id="b-borrar">${ic('basura', 16)} Eliminar orden</button></div>`;

  const actualizar = async (cambios) => {
    const { error } = await sb.from('recepciones').update(cambios).eq('id', r.id);
    if (error) { alert(mensajeError(error)); return false; }
    return true;
  };
  const recargar = () => vistaRecepcion(app, id);

  app.querySelector('#f-monto')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (await actualizar({ monto: Number(ev.target.monto.value) || null })) recargar();
  });
  app.querySelector('#b-avisar')?.addEventListener('click', () => { actualizar({ avisado_en: new Date().toISOString() }).then(() => setTimeout(recargar, 600)); });
  app.querySelector('#b-avisado')?.addEventListener('click', async () => { if (await actualizar({ avisado_en: new Date().toISOString() })) recargar(); });
  app.querySelector('#b-record')?.addEventListener('click', () => { actualizar({ recordatorio_en: new Date().toISOString() }).then(() => setTimeout(recargar, 600)); });
  app.querySelector('#b-retirado')?.addEventListener('click', async () => {
    if (!confirm('¿Marcar que el cliente retiró el equipo?')) return;
    if (await actualizar({ retirado_en: new Date().toISOString() })) recargar();
  });
  app.querySelector('#b-borrar').addEventListener('click', async () => {
    if (!confirm('¿Eliminar esta orden de recepción?')) return;
    if (await actualizar({ eliminado: true })) location.hash = '#/taller';
  });
}

// ---------------------------------------------------------------------
// CARTA DOCUMENTO  #/recepcion/<id>/carta
// ---------------------------------------------------------------------
const fechaLarga = (d) => new Date(d).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });

export function textoCarta(r, c, n, ahora = new Date()) {
  const s = situacion(r, ahora);
  const sr = c.sexo === 'F' ? 'Sra.' : 'Sr./Sra.';
  const lugar = (n.direccion || '').split(',').slice(-2).join(',').trim() || '[LOCALIDAD]';
  const partes = [
    `${lugar.split(',')[0]}, ${fechaLarga(ahora)}.`,
    '',
    `${sr} ${nombreCompleto(c) || '[NOMBRE DEL CLIENTE]'}${c.dni ? `, DNI ${c.dni}` : ''}${c.direccion ? `, con domicilio en ${c.direccion}` : ', con domicilio en [DOMICILIO DEL CLIENTE]'}.`,
    '',
    `Por la presente lo/la intimo para que, en el plazo de diez (10) días hábiles de recibida, retire el equipo ${r.equipo_texto} que dejó para su reparación el ${fecha(r.creado_en)} (orden de recepción ${numeroOrden(r)}), previo pago de ${Number(r.monto) ? `la suma de ${pesos(r.monto)} por la reparación realizada` : 'la reparación realizada'}`
      + (s.guarda > 0 ? ` y de ${pesos(s.guarda)} en concepto de gastos de guarda devengados a la fecha, conforme a las condiciones que aceptó y firmó, más los que se sigan devengando a razón de ${pesos(r.guarda_dia)} diarios hasta su retiro.` : ', conforme a las condiciones que aceptó y firmó.'),
    '',
    `La reparación fue terminada y se le avisó que el equipo estaba listo el ${fecha(r.avisado_en)}. Conforme al art. 2587 del Código Civil y Comercial de la Nación, el equipo permanecerá en mi poder hasta la cancelación de lo adeudado.`,
    '',
    'Vencido el plazo sin respuesta, iniciaré las acciones judiciales correspondientes para el cobro de lo adeudado, con costas a su cargo. Queda Ud. debidamente notificado/a.',
    '',
    `${n.tecnico || '[TU NOMBRE]'}, DNI [TU DNI], con domicilio en ${n.direccion || '[TU DOMICILIO]'}.`,
  ];
  return partes.join('\n');
}

async function vistaCarta(app, id) {
  const d = await cargarRecepcion(id);
  if (!d) { app.innerHTML = '<p class="vacio">Orden no encontrada.</p>'; return; }
  const { r, c } = d;
  const n = negocio();
  if (!r.avisado_en) {
    app.innerHTML = `<p class="miga"><a href="#/recepcion/${esc(r.id)}">← Volver a la orden</a></p>
      <p class="vacio">Primero avisale al cliente que el equipo está listo: los plazos se cuentan desde ese aviso.</p>`;
    return;
  }
  app.innerHTML = `
    <p class="miga"><a href="#/recepcion/${esc(r.id)}">← Volver a la orden</a></p>
    <h1>Carta documento</h1>
    <p class="sub">Revisá el texto y completá lo que está entre corchetes. Se puede editar acá mismo.</p>
    <textarea id="carta" rows="22" style="width:100%; box-sizing:border-box; font-size:.95rem; line-height:1.5">${esc(textoCarta(r, c, n))}</textarea>
    <div class="botones">
      <button class="btn" type="button" id="b-copiar">${ic('copiar', 18)} Copiar texto</button>
      <button class="btn secundario" type="button" id="b-pdf">${ic('descargar', 18)} Descargar PDF</button>
    </div>
    <p class="msg sub" hidden></p>
    <div class="tarjeta">
      <h3 style="margin-top:0">Cómo mandarla</h3>
      <ol style="margin:0; padding-left:20px; line-height:1.5">
        <li>Llevá el texto impreso a una sucursal del Correo Argentino y pedí una <b>carta documento</b>.</li>
        <li>Guardá el comprobante del envío.</li>
        <li>Cargá acá la fecha en que la mandaste.</li>
      </ol>
      <form id="f-carta" class="fila" style="gap:8px; margin-top:12px">
        <input type="date" name="fecha" value="${esc(r.carta_en || new Date().toISOString().slice(0, 10))}" style="flex:1" aria-label="Fecha de envío">
        <button class="btn secundario" type="submit" style="flex:none">${r.carta_en ? 'Cambiar fecha' : 'La mandé'}</button>
      </form>
    </div>
    <div class="tarjeta banner">⚖️ Es un modelo orientativo. Si el monto es alto o el cliente responde rechazando la deuda, consultá con un abogado antes de seguir.</div>`;

  const area = app.querySelector('#carta');
  const msg = app.querySelector('.msg');
  const decir = (t) => { msg.hidden = false; msg.textContent = t; };
  app.querySelector('#b-copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(area.value); decir('✔ Texto copiado.'); }
    catch { area.select(); document.execCommand?.('copy'); decir('✔ Texto copiado.'); }
  });
  app.querySelector('#b-pdf').addEventListener('click', async () => {
    try {
      const { jsPDF } = await import('https://esm.sh/jspdf@2.5.1');
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(11);
      const lineas = pdf.splitTextToSize(area.value, 170);
      let y = 25;
      for (const l of lineas) { if (y > 280) { pdf.addPage(); y = 25; } pdf.text(l, 20, y); y += 6; }
      const nombre = `carta-documento-${(c.apellido || c.nombre || 'cliente').toLowerCase().replace(/\s+/g, '-')}.pdf`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(pdf.output('blob')); a.download = nombre;
      document.body.appendChild(a); a.click(); a.remove();
    } catch { decir('No se pudo armar el PDF (hace falta señal la primera vez). Usá "Copiar texto".'); }
  });
  app.querySelector('#f-carta').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const { error } = await sb.from('recepciones').update({ carta_en: ev.target.fecha.value || null }).eq('id', r.id);
    if (error) decir(mensajeError(error)); else location.hash = `#/recepcion/${r.id}`;
  });
}

// ---------------------------------------------------------------------
// COMPROBANTE PARA EL CLIENTE  #/recepcion/<id>/comprobante
// ---------------------------------------------------------------------
const ANCHO = 1240, M = 80;
const NAVY = '#0b2e5c', AZUL = '#1f7be6', TEXTO = '#12233d', GRIS = '#5a6b82', FONDO = '#f2f6fb';
const TIT = "'Montserrat', 'Inter', system-ui, sans-serif", CUE = "'Inter', system-ui, sans-serif";

function cargarImagen(src) {
  return new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}

export async function dibujarRecepcion(d) {
  await document.fonts?.ready;
  const [logo, firma] = await Promise.all([cargarLogo(d.negocio.logo_url), cargarImagen(d.firma)]);
  const c = document.createElement('canvas'); c.width = ANCHO; c.height = 4200;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, ANCHO, c.height);

  // Encabezado
  const H = 240;
  x.fillStyle = NAVY; x.fillRect(0, 0, ANCHO, H);
  const L = 160, ly = (H - L) / 2;
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(M, ly, L, L, 20); x.fill();
  if (logo) {
    const e = Math.min((L - 18) / logo.width, (L - 18) / logo.height);
    x.drawImage(logo, M + (L - logo.width * e) / 2, ly + (L - logo.height * e) / 2, logo.width * e, logo.height * e);
  }
  x.fillStyle = '#fff'; x.textAlign = 'left';
  x.font = `800 38px ${TIT}`; x.fillText(renglones(x, d.negocio.nombre || 'DC', 460)[0] || '', M + L + 30, 108);
  x.font = `500 26px ${CUE}`;
  [d.negocio.tecnico, d.negocio.telefono && `Tel. ${d.negocio.telefono}`].filter(Boolean).forEach((l, i) => x.fillText(l, M + L + 30, 152 + i * 34));
  x.textAlign = 'right'; x.font = `800 44px ${TIT}`; x.fillText('ORDEN DE RECEPCIÓN', ANCHO - M, 112);
  x.font = `600 30px ${CUE}`; x.fillText(`${d.numero} · ${d.fecha}`, ANCHO - M, 160);

  // Datos
  let y = H + 70;
  x.textAlign = 'left';
  const filas = [['Cliente', d.cliente], d.dni && ['DNI', d.dni], d.telefono && ['Teléfono', d.telefono], ['Equipo', d.equipo],
    d.falla && ['Falla', d.falla], d.estado && ['Cómo lo deja', d.estado], d.sena && ['Seña', d.sena], d.estimada && ['Listo aprox.', d.estimada]].filter(Boolean);
  filas.forEach(([k, v]) => {
    x.fillStyle = GRIS; x.font = `600 28px ${CUE}`; x.fillText(k, M, y);
    x.fillStyle = TEXTO; x.font = `600 30px ${CUE}`;
    const ls = renglones(x, String(v), ANCHO - M * 2 - 260);
    ls.forEach((l, i) => x.fillText(l, M + 260, y + i * 38));
    y += 38 * ls.length + 16;
  });

  // Condiciones
  y += 20;
  const lineas = [];
  x.font = `500 26px ${CUE}`;
  d.condiciones.forEach((cond, i) => renglones(x, `${i + 1}. ${cond}`, ANCHO - M * 2 - 60).forEach((l, j) => lineas.push({ l, sangria: j > 0 })));
  const alto = 90 + lineas.length * 36 + 20;
  x.fillStyle = FONDO; x.beginPath(); x.roundRect(M, y, ANCHO - M * 2, alto, 20); x.fill();
  x.fillStyle = TEXTO; x.font = `800 30px ${TIT}`; x.fillText('Condiciones', M + 30, y + 56);
  x.fillStyle = '#2b3d57'; x.font = `500 26px ${CUE}`;
  lineas.forEach((o, i) => x.fillText(o.l, M + 30 + (o.sangria ? 30 : 0), y + 100 + i * 36));
  y += alto + 60;

  // Firmas
  const mitad = (ANCHO - M * 2 - 60) / 2;
  if (firma) {
    const e = Math.min(mitad / firma.width, 160 / firma.height);
    x.drawImage(firma, M + (mitad - firma.width * e) / 2, y + 160 - firma.height * e, firma.width * e, firma.height * e);
  }
  x.fillStyle = TEXTO; x.font = `600 28px ${CUE}`; x.textAlign = 'center';
  x.fillText(d.negocio.tecnico || d.negocio.nombre || '', M + mitad + 60 + mitad / 2, y + 150);
  x.strokeStyle = '#9aa9bd'; x.lineWidth = 2;
  [M, M + mitad + 60].forEach((px) => { x.beginPath(); x.moveTo(px, y + 175); x.lineTo(px + mitad, y + 175); x.stroke(); });
  x.fillStyle = GRIS; x.font = `500 24px ${CUE}`;
  x.fillText(`Firma del cliente · ${d.firmado}`, M + mitad / 2, y + 212);
  x.fillText('Técnico', M + mitad + 60 + mitad / 2, y + 212);
  y += 280;

  x.fillStyle = AZUL; x.font = `700 28px ${CUE}`; x.fillText('Guardá este comprobante para retirar el equipo.', ANCHO / 2, y); y += 50;
  x.fillStyle = GRIS; x.font = `500 22px ${CUE}`; x.fillText('Generado con DC', ANCHO / 2, y); y += 40;
  x.fillStyle = AZUL; x.fillRect(0, y, ANCHO, 22); y += 22;

  const final = document.createElement('canvas'); final.width = ANCHO; final.height = y;
  final.getContext('2d').drawImage(c, 0, 0);
  return final;
}

export async function vistaRecepcionComprobante(app, id) {
  await cargarNegocio().catch(() => {});
  const d = await cargarRecepcion(id);
  if (!d) { app.innerHTML = '<p class="vacio">Orden no encontrada.</p>'; return; }
  const { r, c } = d;
  const n = negocio();
  app.innerHTML = `
    <p class="miga"><a href="#/recepcion/${esc(r.id)}">← Volver a la orden</a></p>
    <h1>Comprobante para el cliente</h1>
    <div class="recibo-vista"><img id="img-rec" alt="Comprobante de la orden de recepción"></div>
    <div class="botones">
      <button class="btn whatsapp" id="b-comp" type="button">${ic('chat', 18)} Compartir</button>
      <button class="btn secundario" id="b-desc" type="button">${ic('descargar', 18)} Descargar</button>
    </div>
    <p class="sub" id="ayuda">Al tocar <b>Compartir</b>, elegí <b>WhatsApp</b> y después el contacto del cliente.</p>`;
  const canvas = await dibujarRecepcion({
    negocio: n, numero: numeroOrden(r), fecha: fecha(r.creado_en),
    cliente: nombreCompleto(c), dni: c.dni, telefono: c.telefono,
    equipo: r.equipo_texto, falla: r.falla, estado: r.estado_ingreso,
    sena: Number(r.sena) ? pesos(r.sena) : null, estimada: r.fecha_estimada ? fecha(r.fecha_estimada) : null,
    condiciones: String(r.condiciones).split('\n').filter(Boolean), firma: r.firma, firmado: fechaHora(r.firmado_en),
  });
  app.querySelector('#img-rec').src = canvas.toDataURL('image/png');
  const nombre = `orden-${String(r.numero).padStart(4, '0')}-${(c.apellido || c.nombre || '').toLowerCase().replace(/\s+/g, '-')}.png`;
  const archivo = async () => new File([await new Promise((ok) => canvas.toBlob(ok, 'image/png'))], nombre, { type: 'image/png' });
  const bajar = (f) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  app.querySelector('#b-comp').addEventListener('click', async () => {
    const f = await archivo();
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: 'Orden de recepción' }); } catch { /* cancelado */ } }
    else { bajar(f); app.querySelector('#ayuda').textContent = 'Este navegador no permite compartir directo: la imagen se descargó. Adjuntala en WhatsApp desde la galería.'; }
  });
  app.querySelector('#b-desc').addEventListener('click', async () => bajar(await archivo()));
}
