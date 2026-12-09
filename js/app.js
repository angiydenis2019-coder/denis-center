// DC — arranque, sesión y navegación entre pantallas
import { sb, configurado } from './supabase.js';
import { vistaLogin } from './vistas/login.js';
import { vistaInicio } from './vistas/inicio.js';
import { vistaClientes, vistaClienteFicha, vistaClienteFormulario } from './vistas/clientes.js';
import { vistaEquipoFicha, vistaEquipoFormulario } from './vistas/equipos.js';
import { vistaTrabajoDetalle, vistaTrabajoFormulario } from './vistas/trabajos.js';
import { vistaAjustes } from './vistas/ajustes.js';
import { vistaAgenda } from './vistas/agenda.js';
import { vistaPrecios } from './vistas/precios.js';
import { vistaResumen } from './vistas/resumen.js';
import { vistaPresupuestos, vistaPresupuestoDetalle, vistaPresupuestoFormulario } from './vistas/presupuestos.js';
import { vistaPresupuestoDoc } from './vistas/presupuesto-doc.js';
import { vistaGestion } from './vistas/gestion.js';
import { cargarNegocio, negocio, negocioSuspendido, debeCambiarClave, esSuperadmin, logoNegocio, olvidarNegocio } from './negocio.js';
import { vistaSuspendida, vistaCambiarClave, vistaOlvideClave } from './vistas/cuenta.js';
import { vistaAdmin } from './vistas/admin.js';
import { vistaTerminos } from './vistas/terminos.js';
import { vistaInvitacion } from './vistas/invitacion.js';
import { VERSION_TERMINOS } from './terminos.js';
import { miPerfil, esMultinegocio } from './negocio.js';
import { iniciarSincronizacion, prepararSalida, pedirSincronizacion } from './sincronizar.js';
import { esc } from './util.js';
import { siguienteTema, temaActual, aplicarTema } from './tema.js';
import { aplicarFiestas } from './fiestas.js';
import { aplicarRubro, esSalud, rubro } from './rubros.js';
import { vistaHistoria, vistaConsentimiento } from './vistas/clinica.js';
import { vistaOdontograma } from './vistas/odontograma.js';
import { vistaTarjetaFiestas } from './vistas/tarjeta-fiestas.js';
import { iniciarDictado } from './dictado.js';
import { vistaPapelera } from './vistas/papelera.js';
import { vistaRecibo } from './vistas/recibo.js';
import { vistaAyuda, vistaConsultaPublica, vistaConsultasAdmin } from './vistas/consultas.js';
import { vistaTaller, vistaTallerCondiciones, vistaRecepcionNueva, vistaRecepcion, vistaRecepcionComprobante } from './vistas/taller.js';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const btnSalir = document.getElementById('btn-salir');
const btnTema = document.getElementById('btn-tema');
const btnRecargar = document.getElementById('btn-recargar');

// Botón Actualizar: busca versión nueva de la app y recarga la pantalla
btnRecargar.addEventListener('click', async () => {
  btnRecargar.classList.add('girando');
  btnRecargar.disabled = true;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg && navigator.onLine) await Promise.race([reg.update(), new Promise((ok) => setTimeout(ok, 3000))]);
  } catch { /* sin señal: recarga igual */ }
  location.reload();
});
const fab = document.getElementById('fab');
let sesion = null;
let negocioCargado = null; // promesa de carga de los datos del negocio
let recuperandoClave = false; // entró con el enlace de "olvidé mi contraseña" del correo

// Rutas: #/nombre/param1/param2 (ver tabla abajo)
const rutas = {
  'inicio':         () => vistaInicio(app),
  'clientes':       () => vistaClientes(app),
  'cliente':        (id) => vistaClienteFicha(app, id),
  'cliente-nuevo':  (extra) => vistaClienteFormulario(app, null, extra === 'compartido'),
  'cliente-editar': (id) => vistaClienteFormulario(app, id),
  'equipo':         (id) => vistaEquipoFicha(app, id),
  'equipo-nuevo':   (clienteId) => vistaEquipoFormulario(app, { clienteId }),
  'equipo-editar':  (id) => vistaEquipoFormulario(app, { id }),
  'trabajo':        (id) => vistaTrabajoDetalle(app, id),
  'trabajo-nuevo':  (clienteId, equipoId) => vistaTrabajoFormulario(app, { clienteId, equipoId }),
  'ajustes':        () => vistaAjustes(app),
  'agenda':         () => vistaAgenda(app),
  'precios':        () => vistaPrecios(app),
  'resumen':        () => vistaResumen(app),
  'gestion':        () => vistaGestion(app),
  'presupuestos':   () => vistaPresupuestos(app),
  'papelera':       () => vistaPapelera(app),
  'recibo':         (id) => vistaRecibo(app, id),
  'admin':          () => vistaAdmin(app),
  'ayuda':          () => (esSuperadmin() ? vistaConsultasAdmin(app) : vistaAyuda(app)),
  'consultas':      (id) => vistaConsultasAdmin(app, id),
  'taller':         () => vistaTaller(app),
  'tarjeta-fiestas': () => vistaTarjetaFiestas(app),
  'clinica':        (id) => vistaHistoria(app, id),
  'consentimiento': (id) => vistaConsentimiento(app, id),
  'odontograma':    (id) => vistaOdontograma(app, id),
  'taller-condiciones': () => vistaTallerCondiciones(app),
  'recepcion-nueva': (clienteId) => vistaRecepcionNueva(app, clienteId),
  'recepcion':      (id, extra) => (extra === 'comprobante' ? vistaRecepcionComprobante(app, id) : vistaRecepcion(app, id, extra)),
  'cambiar-clave':  () => vistaCambiarClave(app, { voluntario: true }),
  'terminos':       () => vistaTerminos(app),
  'presupuesto':    (id) => vistaPresupuestoDetalle(app, id),
  'presupuesto-doc': (id) => vistaPresupuestoDoc(app, id),
  'presupuesto-nuevo': (clienteId, equipoId) => vistaPresupuestoFormulario(app, { clienteId, equipoId }),
  'presupuesto-editar': (id) => vistaPresupuestoFormulario(app, { id }),
  'trabajo-editar': (id, extra) => vistaTrabajoFormulario(app, { id, completar: extra === 'completar' }),
};

async function navegar() {
  if (!configurado) {
    app.innerHTML = `<div class="tarjeta"><h1>Falta configurar</h1>
      <p>Abrí <b>js/config.js</b> y pegá la URL y la clave pública de tu proyecto de Supabase.</p></div>`;
    return;
  }
  // Formulario de invitación: es público (el técnico todavía no tiene cuenta)
  if (location.hash.startsWith('#/invitacion/')) {
    nav.hidden = true; fab.hidden = true; btnSalir.hidden = true; btnTema.hidden = true;
    document.body.classList.remove('con-fab');
    return vistaInvitacion(app, location.hash.split('/')[2]);
  }
  if (!sesion && location.hash.startsWith('#/olvide-clave')) {
    nav.hidden = true; fab.hidden = true;
    return vistaOlvideClave(app);
  }
  if (recuperandoClave && sesion) {
    nav.hidden = true; fab.hidden = true; document.body.classList.remove('con-fab');
    return vistaCambiarClave(app, { alTerminar: () => { recuperandoClave = false; location.hash = '#/inicio'; navegar(); } });
  }
  // Consultas sin cuenta (o antes de registrarse)
  if (location.hash.startsWith('#/consulta') && !location.hash.startsWith('#/consultas')) {
    if (sesion) { location.hash = '#/ayuda'; return; }
    nav.hidden = true; fab.hidden = true; btnSalir.hidden = true; btnTema.hidden = true;
    document.body.classList.remove('con-fab');
    return vistaConsultaPublica(app);
  }
  if (!sesion && location.hash.startsWith('#/terminos')) {
    nav.hidden = true; fab.hidden = true;
    return vistaTerminos(app);
  }
  if (!sesion) {
    aplicarRubro([]);
    nav.hidden = true; btnSalir.hidden = true; btnTema.hidden = true; fab.hidden = true;
    document.body.classList.remove('con-fab');
    return vistaLogin(app);
  }
  nav.hidden = false; btnSalir.hidden = false; btnTema.hidden = false;
  if (!negocioCargado) negocioCargado = cargarNegocio().catch(() => ({ ok: false }));
  await negocioCargado;
  pintarMarca();
  aplicarRubro([app, nav, document.querySelector('.pie-dc'), fab]);

  // Cuenta suspendida, términos sin aceptar o contraseña provisoria sin cambiar
  const yo = miPerfil();
  const faltanTerminos = esMultinegocio() && yo && !yo.es_superadmin && ('terminos_version' in yo) && yo.terminos_version !== VERSION_TERMINOS;
  if (negocioSuspendido() || faltanTerminos || debeCambiarClave()) {
    nav.hidden = true; fab.hidden = true; document.body.classList.remove('con-fab');
    const seguir = () => { negocioCargado = null; location.hash = '#/inicio'; navegar(); };
    window.scrollTo(0, 0);
    if (negocioSuspendido()) return vistaSuspendida(app);
    if (faltanTerminos) return vistaTerminos(app, { aceptar: true, versionAnterior: yo.terminos_version, alTerminar: seguir });
    return vistaCambiarClave(app, { alTerminar: seguir });
  }
  arrancarSync();

  const [nombre, id, extra] = location.hash.replace(/^#\//, '').split('/');
  let ruta = rutas[nombre] ? nombre : 'inicio';
  if ((ruta === 'admin' || ruta === 'consultas') && !esSuperadmin()) ruta = 'inicio';
  if ((ruta === 'clinica' || ruta === 'consentimiento') && !esSalud()) ruta = 'inicio';
  if (ruta === 'odontograma' && rubro() !== 'odontologia') ruta = 'inicio';
  nav.querySelectorAll('a').forEach((a) => {
    const r = a.dataset.ruta;
    a.classList.toggle('activo', r === ruta || (r === 'clientes' && /^(cliente|equipo|trabajo|recibo|clinica|consentimiento|odontograma)/.test(ruta)) || (r === 'gestion' && /^(presupuesto|precios|resumen|papelera|taller|recepcion)/.test(ruta)) || (r === 'ajustes' && /^(admin|cambiar-clave|terminos)/.test(ruta)));
  });

  fab.hidden = !['inicio', 'agenda', 'clientes', 'cliente', 'equipo'].includes(ruta);
  document.body.classList.toggle('con-fab', !fab.hidden);
  app.innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    await rutas[ruta](id || null, extra || null);
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="tarjeta"><p class="error">Ocurrió un error: ${esc(err.message || err)}</p></div>`;
  }
  window.scrollTo(0, 0);
  if (esSuperadmin()) avisoSolicitudes(ruta);
  else avisoRespuestas(ruta);
}

// Superadministrador: cuántas solicitudes de técnicos esperan aprobación
async function avisoSolicitudes(ruta) {
  if (!navigator.onLine) return;
  const [inv, ped, con] = await Promise.all([
    sb.from('invitaciones').select('id', { count: 'exact', head: true }).eq('estado', 'completada'),
    sb.from('pedidos_clave').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente'),
    sb.rpc('admin_consultas_sin_leer'),
  ]);
  if (inv.error && ped.error && con.error) return;
  const consultas = con.error ? 0 : (con.data || 0);
  const pedidos = (inv.count || 0) + (ped.count || 0);
  const count = pedidos + consultas;
  const enlace = nav.querySelector('a[data-ruta=ajustes]');
  enlace?.querySelector('.globito')?.remove();
  if (count > 0) enlace?.insertAdjacentHTML('beforeend', `<span class="globito" aria-label="${count} solicitudes">${count}</span>`);
  if (ruta === 'inicio' && pedidos > 0 && !app.querySelector('.aviso-solicitudes')) {
    app.insertAdjacentHTML('afterbegin', `<a class="tarjeta banner aviso-solicitudes" href="#/admin">🔔 <b>${pedidos === 1 ? 'Tenés 1 pedido' : `Tenés ${pedidos} pedidos`}</b> de técnicos para revisar <span>›</span></a>`);
  }
  if (ruta === 'inicio' && consultas > 0 && !app.querySelector('.aviso-consultas')) {
    app.insertAdjacentHTML('afterbegin', `<a class="tarjeta banner aviso-consultas" href="#/consultas">💬 <b>${consultas === 1 ? '1 mensaje nuevo' : `${consultas} mensajes nuevos`}</b> en Consultas <span>›</span></a>`);
  }
}

// Técnico: respuestas nuevas a sus consultas
async function avisoRespuestas(ruta) {
  if (!navigator.onLine) return;
  const enlace = nav.querySelector('a[data-ruta=ajustes]');
  if (ruta === 'ayuda') { enlace?.querySelector('.globito')?.remove(); return; }
  const { data, error } = await sb.rpc('consulta_sin_leer');
  enlace?.querySelector('.globito')?.remove();
  if (error || !data) return;
  enlace?.insertAdjacentHTML('beforeend', `<span class="globito" aria-label="${data} respuestas">${data}</span>`);
  if (ruta === 'inicio' && !app.querySelector('.aviso-consultas')) {
    app.insertAdjacentHTML('afterbegin', `<a class="tarjeta banner aviso-consultas" href="#/ayuda">💬 <b>Te respondieron tu consulta</b> <span>›</span></a>`);
  }
}

aplicarTema(temaActual());
aplicarFiestas();
iniciarDictado(app);
btnTema.addEventListener('click', () => {
  const t = siguienteTema();
  btnTema.title = 'Estilo: ' + t.nombre;
  // Si estás en Ajustes, refrescar la selección
  document.querySelectorAll('[data-tema-op]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.temaOp === t.id)));
});

btnSalir.addEventListener('click', async () => {
  if (!(await prepararSalida())) return;
  await sb.auth.signOut();
});

// Encabezado: logo y nombre del negocio de cada técnico
function pintarMarca() {
  const n = negocio();
  const txt = document.querySelector('.marca-txt');
  const img = document.querySelector('.marca-img');
  if (txt) txt.textContent = n.nombre || 'DC';
  if (img) img.src = logoNegocio() || 'iconos/emblema.png';
  document.querySelector('.marca')?.setAttribute('aria-label', `${n.nombre || 'DC'}, ir a Inicio`);
}

// Modo sin señal: al terminar de subir cambios, refresca la pantalla (salvo que estés escribiendo)
let syncIniciada = false;
function arrancarSync() {
  if (syncIniciada) { pedirSincronizacion(); return; }
  syncIniciada = true;
  iniciarSincronizacion({
    alActualizar: () => {
      if (/-(nuevo|editar)/.test(location.hash) || document.activeElement?.matches('input, textarea, select')) return;
      navegar();
    },
  });
}

window.addEventListener('hashchange', navegar);

// Aviso de conexión
const aviso = document.getElementById('aviso-offline');
const actualizarConexion = () => { aviso.hidden = navigator.onLine; };
window.addEventListener('online', actualizarConexion);
window.addEventListener('offline', actualizarConexion);
actualizarConexion();

// Service worker (permite instalar la app y abrirla sin señal)
// Al abrir la app (o volver a ella) busca si hay una versión nueva y, si la hay, recarga sola.
if ('serviceWorker' in navigator) {
  const habiaVersion = !!navigator.serviceWorker.controller;
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (habiaVersion && !recargando) { recargando = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      if (!reg) return;
      reg.update();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update();
      });
    })
    .catch((e) => console.warn('SW no registrado', e));
}

// Arranque
if (configurado) {
  const { data } = await sb.auth.getSession();
  sesion = data.session;
  sb.auth.onAuthStateChange((evento, nueva) => {
    if (evento === 'PASSWORD_RECOVERY') { recuperandoClave = true; sesion = nueva; navegar(); return; }
    const cambio = !!nueva !== !!sesion;
    sesion = nueva;
    if (cambio) {
      negocioCargado = null;
      olvidarNegocio();
      if (sesion && !location.hash) location.hash = '#/inicio';
      navegar();
    }
  });
}
navegar();
