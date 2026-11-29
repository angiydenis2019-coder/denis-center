// Consultas: chat entre los técnicos (con o sin cuenta) y el administrador
import { sb } from '../supabase.js';
import { esc } from '../util.js';
import { ic } from '../iconos.js';
import { CONTACTO_EMAIL } from '../terminos.js';
import { estadoAvisos, activarAvisos } from '../avisos.js';

const CLAVE_TOKEN = 'dc_consulta_token';
const leerToken = () => { try { return localStorage.getItem(CLAVE_TOKEN); } catch { return null; } };
const guardarToken = (t) => { try { localStorage.setItem(CLAVE_TOKEN, t); } catch { /* nada */ } };

const avisar = (mensajeId) => sb.functions.invoke('avisos', { body: { accion: 'consulta', mensaje_id: mensajeId } }).catch(() => {});

function cuando(iso) {
  const d = new Date(iso), hoy = new Date();
  const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return d.toDateString() === hoy.toDateString() ? hora : `${d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })} ${hora}`;
}

// Globitos del chat. "mio" = el que mira la pantalla
function burbujas(mensajes, soyAdmin, vacio) {
  if (!mensajes.length) return `<p class="vacio">${vacio}</p>`;
  return mensajes.map((m) => {
    const mio = m.de_admin === soyAdmin;
    return `<div class="burbuja ${mio ? 'mia' : 'otra'}"><div class="texto">${esc(m.texto).replace(/\n/g, '<br>')}</div><div class="hora">${cuando(m.creado_en)}</div></div>`;
  }).join('');
}

function cajaEscribir(placeholder) {
  return `<form class="chat-escribir" autocomplete="off">
    <textarea name="texto" rows="2" maxlength="2000" required placeholder="${esc(placeholder)}" aria-label="Mensaje"></textarea>
    <button class="btn" type="submit" aria-label="Enviar">${ic('enviar', 22)}</button>
  </form>
  <p class="msg error" hidden></p>`;
}

function errorLindo(e) {
  const m = e?.message || String(e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'No hay señal. Probá de nuevo cuando tengas internet.';
  if (/consulta_|function/i.test(m) && /not find|does not exist|schema cache/i.test(m)) return 'Las consultas todavía no están activadas.';
  return m;
}

// Mantiene la conversación al día mientras la pantalla está abierta
function refrescoAutomatico(app, fn, ms = 15000) {
  const marca = location.hash;
  const t = setInterval(() => {
    if (location.hash !== marca || !document.body.contains(app.firstElementChild)) { clearInterval(t); return; }
    if (document.visibilityState === 'visible' && navigator.onLine) fn();
  }, ms);
}

function bajarAlFinal(app) {
  const ult = app.querySelector('.chat .burbuja:last-child');
  ult?.scrollIntoView({ block: 'end' });
}

function enviarCon(app, alEnviar) {
  const form = app.querySelector('.chat-escribir');
  const err = app.querySelector('.chat-escribir + .msg');
  const area = form.querySelector('textarea');
  area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit(); });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const texto = area.value.trim();
    if (!texto) return;
    const b = form.querySelector('button[type=submit]'); b.disabled = true; err.hidden = true;
    try {
      await alEnviar(texto);
      area.value = '';
    } catch (e) { err.hidden = false; err.textContent = errorLindo(e); }
    b.disabled = false;
  });
}

// Tarjeta para activar los avisos (así suena cuando te responden)
async function cajaAvisos(app, texto) {
  const caja = app.querySelector('#caja-avisos-chat');
  if (!caja) return;
  let estado; try { estado = await estadoAvisos(); } catch { estado = 'no-soportado'; }
  if (estado !== 'apagados') { caja.hidden = true; return; }
  caja.hidden = false;
  caja.innerHTML = `<div class="fila" style="gap:12px"><span>🔔 ${texto}</span>
    <button class="btn secundario" type="button" style="flex:none">Activar</button></div>`;
  caja.querySelector('button').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await activarAvisos(); caja.innerHTML = '✔ Listo, te va a sonar el celular cuando te respondan.'; }
    catch (er) { caja.innerHTML = `<span class="error">${esc(er.message)}</span>`; }
  });
}

// ---------------------------------------------------------------------
// TÉCNICO CON CUENTA: #/ayuda
// ---------------------------------------------------------------------
export async function vistaAyuda(app) {
  app.innerHTML = `
    <p class="miga"><a href="#/ajustes">← Ajustes</a></p>
    <h1>Consultas y ayuda</h1>
    <p class="sub">Escribile a Denis por cualquier duda o problema con la app. Te responde acá mismo.</p>
    <div id="caja-avisos-chat" class="tarjeta banner" hidden></div>
    <div class="chat tarjeta" id="chat"><p class="vacio">Cargando…</p></div>
    ${cajaEscribir('Escribí tu consulta…')}`;
  const chat = app.querySelector('#chat');
  let cantidad = -1;
  const cargar = async () => {
    const { data, error } = await sb.rpc('consulta_ver');
    if (error) { chat.innerHTML = `<p class="error">${esc(errorLindo(error))}</p>`; return; }
    if (data.mensajes.length === cantidad) return;
    cantidad = data.mensajes.length;
    chat.innerHTML = burbujas(data.mensajes, false, 'Todavía no escribiste ninguna consulta. ¡Preguntá lo que necesites!');
    bajarAlFinal(app);
  };
  await cargar();
  cajaAvisos(app, 'Activá los avisos para que te suene el celular cuando te respondan.');
  enviarCon(app, async (texto) => {
    const { data, error } = await sb.rpc('consulta_enviar', { p_texto: texto });
    if (error) throw error;
    avisar(data.mensaje_id);
    await cargar();
  });
  refrescoAutomatico(app, cargar);
}

// ---------------------------------------------------------------------
// SIN CUENTA (o antes de registrarse): #/consulta — página pública
// ---------------------------------------------------------------------
export async function vistaConsultaPublica(app) {
  const token = leerToken();
  if (!token) {
    app.innerHTML = `
      <div class="tarjeta">
        <h1>Hacé tu consulta</h1>
        <p class="sub" style="margin-top:0">¿Querés usar DC o tenés alguna duda? Escribinos y te respondemos lo antes posible.</p>
        <form id="f-consulta">
          <label for="cq-nombre">Tu nombre *</label>
          <input id="cq-nombre" name="nombre" required maxlength="80" autocomplete="name" autocapitalize="words">
          <label for="cq-contacto">Correo o celular * <span class="ayuda">— para responderte</span></label>
          <input id="cq-contacto" name="contacto" required maxlength="120" autocomplete="email">
          <label for="cq-texto">Tu consulta *</label>
          <textarea id="cq-texto" name="texto" rows="4" maxlength="2000" required></textarea>
          <p class="msg error" hidden></p>
          <div class="botones"><button class="btn ancho" type="submit">${ic('enviar', 18)} Enviar consulta</button></div>
        </form>
        <p class="sub" style="margin-bottom:0">También podés escribir a <b>${esc(CONTACTO_EMAIL)}</b>.</p>
      </div>
      <p style="text-align:center"><a href="#/">← Volver a ingresar</a></p>`;
    const f = app.querySelector('#f-consulta');
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const b = f.querySelector('button'); b.disabled = true;
      const err = f.querySelector('.msg'); err.hidden = true;
      const { data, error } = await sb.rpc('consulta_enviar', {
        p_texto: f.texto.value, p_nombre: f.nombre.value, p_contacto: f.contacto.value,
      });
      if (error) { err.hidden = false; err.textContent = errorLindo(error); b.disabled = false; return; }
      guardarToken(data.token);
      avisar(data.mensaje_id);
      vistaConsultaPublica(app);
    });
    return;
  }

  app.innerHTML = `
    <h1>Tu consulta</h1>
    <p class="sub">Las respuestas aparecen en esta página. Entrá de nuevo desde el mismo celular para verlas; también te podemos responder por correo o WhatsApp.</p>
    <div class="chat tarjeta" id="chat"><p class="vacio">Cargando…</p></div>
    ${cajaEscribir('Escribí otro mensaje…')}
    <p style="text-align:center"><a href="#/">← Volver a ingresar</a></p>`;
  const chat = app.querySelector('#chat');
  let cantidad = -1;
  const cargar = async () => {
    const { data, error } = await sb.rpc('consulta_ver', { p_token: token });
    if (error) { chat.innerHTML = `<p class="error">${esc(errorLindo(error))}</p>`; return; }
    if (data.mensajes.length === cantidad) return;
    cantidad = data.mensajes.length;
    chat.innerHTML = burbujas(data.mensajes, false, 'Sin mensajes.');
    bajarAlFinal(app);
  };
  await cargar();
  enviarCon(app, async (texto) => {
    const { data, error } = await sb.rpc('consulta_enviar', { p_texto: texto, p_token: token });
    if (error) throw error;
    avisar(data.mensaje_id);
    await cargar();
  });
  refrescoAutomatico(app, cargar, 20000);
}

// ---------------------------------------------------------------------
// ADMINISTRADOR: #/consultas  y  #/consultas/<id>
// ---------------------------------------------------------------------
function enlaceContacto(contacto) {
  if (!contacto) return '';
  if (contacto.includes('@')) return `<a class="btn secundario" href="mailto:${esc(contacto)}">✉️ Correo</a>`;
  const num = contacto.replace(/\D/g, '');
  if (num.length >= 8) return `<a class="btn secundario" href="https://wa.me/${num.startsWith('54') ? num : '549' + num}" target="_blank" rel="noopener">${ic('chat', 18)} WhatsApp</a>`;
  return '';
}

export async function vistaConsultasAdmin(app, id) {
  if (id) return conversacionAdmin(app, id);
  app.innerHTML = `
    <p class="miga"><a href="#/ajustes">← Ajustes</a></p>
    <h1>Consultas</h1>
    <p class="sub">Mensajes de técnicos con cuenta y de gente que todavía no se registró.</p>
    <div id="caja-avisos-chat" class="tarjeta banner" hidden></div>
    <div id="lista"><p class="vacio">Cargando…</p></div>`;
  const lista = app.querySelector('#lista');
  const cargar = async () => {
    const { data, error } = await sb.rpc('admin_consultas');
    if (error) { lista.innerHTML = `<p class="error">${esc(errorLindo(error))}</p>`; return; }
    lista.innerHTML = data.length ? `<div class="grupo">${data.map((c) => `
      <a class="tarjeta con-avatar" href="#/consultas/${esc(c.id)}">
        <span class="avatar c${c.con_cuenta ? 0 : 1}" aria-hidden="true">${esc((c.nombre || '?').trim()[0].toUpperCase())}</span>
        <div class="cuerpo">
          <div class="fila"><span class="titulo">${esc(c.nombre)}</span><span class="sub">${cuando(c.ultimo_mensaje)}</span></div>
          <div class="sub recorte">${c.ultimo_de_admin ? 'Vos: ' : ''}${esc(c.ultimo_texto || '')}</div>
          <div class="etiquetas" style="margin:6px 0 0"><span class="etiqueta ${c.con_cuenta ? 'agendado' : 'vencida'}">${c.con_cuenta ? 'Con cuenta' : 'Sin cuenta'}</span>
            ${c.sin_leer_admin ? `<span class="etiqueta debe">${c.sin_leer_admin} sin leer</span>` : ''}</div>
        </div>
        <span class="flecha">›</span>
      </a>`).join('')}</div>` : '<p class="vacio">Todavía no hay consultas.</p>';
  };
  await cargar();
  cajaAvisos(app, 'Activá los avisos para que te suene el celular con cada consulta nueva.');
  refrescoAutomatico(app, cargar, 20000);
}

async function conversacionAdmin(app, id) {
  app.innerHTML = `<p class="miga"><a href="#/consultas">← Consultas</a></p><p class="vacio">Cargando…</p>`;
  let cantidad = -1;
  const pintar = (c) => {
    app.innerHTML = `
      <p class="miga"><a href="#/consultas">← Consultas</a></p>
      <h1>${esc(c.nombre)}</h1>
      <div class="etiquetas"><span class="etiqueta ${c.con_cuenta ? 'agendado' : 'vencida'}">${c.con_cuenta ? 'Con cuenta' : 'Sin cuenta'}</span>
        ${c.contacto ? `<span class="sub">${esc(c.contacto)}</span>` : ''}</div>
      ${!c.con_cuenta ? `<p class="sub">No tiene cuenta: ve tu respuesta si vuelve a abrir la página de consultas. Si es urgente, escribile también por acá:</p>` : ''}
      ${enlaceContacto(c.contacto) ? `<div class="botones">${enlaceContacto(c.contacto)}</div>` : ''}
      <div class="chat tarjeta" id="chat"></div>
      ${cajaEscribir('Escribí tu respuesta…')}
      <div class="botones" style="justify-content:center; margin-top:24px"><button class="btn-texto peligro" type="button" id="btn-borrar">${ic('basura', 16)} Borrar conversación</button></div>`;
    enviarCon(app, async (texto) => {
      const { data, error } = await sb.rpc('admin_consulta_responder', { p_id: id, p_texto: texto });
      if (error) throw error;
      avisar(data);
      await cargar();
    });
    app.querySelector('#btn-borrar').addEventListener('click', async () => {
      if (!confirm('¿Borrar esta conversación? No se puede recuperar.')) return;
      const { error } = await sb.rpc('admin_consulta_borrar', { p_id: id });
      if (!error) location.hash = '#/consultas';
    });
  };
  const cargar = async () => {
    const { data, error } = await sb.rpc('admin_consulta_ver', { p_id: id });
    if (error) { app.innerHTML = `<p class="miga"><a href="#/consultas">← Consultas</a></p><p class="error">${esc(errorLindo(error))}</p>`; return; }
    if (cantidad === -1) pintar(data);
    if (data.mensajes.length === cantidad) return;
    cantidad = data.mensajes.length;
    app.querySelector('#chat').innerHTML = burbujas(data.mensajes, true, 'Sin mensajes.');
    bajarAlFinal(app);
  };
  await cargar();
  refrescoAutomatico(app, cargar);
}
