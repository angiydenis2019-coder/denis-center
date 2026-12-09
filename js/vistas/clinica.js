// HISTORIA CLÍNICA (rubros de salud)
//   #/clinica/<pacienteId>        antecedentes, evoluciones, consentimientos
//   #/consentimiento/<pacienteId> firma del consentimiento de datos
// Las evoluciones y los consentimientos no se pueden modificar ni borrar
// (lo controla la base de datos). Para corregir se agrega una corrección.
import { sb } from '../supabase.js';
import { ic } from '../iconos.js';
import { esc, fecha, fechaHora, nombreCompleto, mensajeError, aInputFecha, deInputFecha } from '../util.js';
import { negocio } from '../negocio.js';
import { padFirma } from './taller.js';
import { rubro } from '../rubros.js';
import { vigentes, ESTADOS, nombreCara } from './odontograma.js';

export const VERSION_CONSENTIMIENTO = '1.0';

const sinSenal = (app) => {
  app.innerHTML = `<div class="tarjeta"><p class="error">La historia clínica necesita señal: se guarda directamente en la base de datos, no en el celular.</p>
    <div class="botones"><button class="btn" type="button" onclick="location.reload()">Reintentar</button></div></div>`;
};

async function cargarPaciente(id) {
  const { data, error } = await sb.from('clientes').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('No se encontró el paciente.');
  return data;
}

const anotar = (clienteId, accion) => sb.from('salud_registro').insert({ cliente_id: clienteId, accion }).then(() => {}, () => {});

const edad = (f) => {
  if (!f) return null;
  const n = new Date(f + 'T12:00:00'), h = new Date();
  let a = h.getFullYear() - n.getFullYear();
  if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
};

// ---------------------------------------------------------------------
// HISTORIA CLÍNICA
// ---------------------------------------------------------------------
export async function vistaHistoria(app, clienteId) {
  if (!navigator.onLine) return sinSenal(app);
  const c = await cargarPaciente(clienteId);
  const odonto = rubro() === 'odontologia';
  const [ant, evo, con, odo] = await Promise.all([
    sb.from('salud_antecedentes').select('*').eq('cliente_id', clienteId).maybeSingle(),
    sb.from('salud_evoluciones').select('*').eq('cliente_id', clienteId).order('fecha', { ascending: false }),
    sb.from('salud_consentimientos').select('id, tipo, version, firmado_en, aclaracion').eq('cliente_id', clienteId).order('firmado_en', { ascending: false }),
    odonto ? sb.from('salud_odontograma').select('*').eq('cliente_id', clienteId).order('creado_en', { ascending: true }) : Promise.resolve({ data: [] }),
  ]);
  const err = ant.error || evo.error || con.error;
  if (err) {
    app.innerHTML = `<div class="tarjeta"><p class="error">${esc(/salud_|does not exist|schema cache/i.test(err.message) ? 'Falta ejecutar sql/19_salud.sql en Supabase.' : mensajeError(err))}</p></div>`;
    return;
  }
  anotar(clienteId, 'ver');
  const a = ant.data || {};
  const evoluciones = evo.data || [];
  const consentimientos = con.data || [];
  const conDatos = consentimientos.find((x) => x.tipo === 'datos');
  const principales = evoluciones.filter((e) => !e.corrige_id);
  const correcciones = (id) => evoluciones.filter((e) => e.corrige_id === id).sort((x, y) => x.creado_en.localeCompare(y.creado_en));
  const anios = edad(c.fecha_nacimiento);
  const marcasOdo = vigentes(odo.data || []);
  const aRealizar = marcasOdo.filter((m) => m.tipo === 'realizar').length;

  app.innerHTML = `
    <p class="miga"><a href="#/cliente/${esc(c.id)}">← ${esc(nombreCompleto(c))}</a></p>
    <h1>${ic('documento', 22)} Historia clínica</h1>
    <div class="tarjeta">
      <div class="dato"><b>Paciente</b> ${esc(c.apellido ? `${c.apellido}, ${c.nombre}` : c.nombre)}</div>
      ${c.dni ? `<div class="dato"><b>DNI</b> ${esc(c.dni)}</div>` : ''}
      ${c.fecha_nacimiento ? `<div class="dato"><b>Nacimiento</b> ${esc(fecha(c.fecha_nacimiento))}${anios != null ? ` (${anios} años)` : ''}</div>` : ''}
      ${c.obra_social ? `<div class="dato"><b>Obra social</b> ${esc(c.obra_social)}${c.nro_afiliado ? ' · N° ' + esc(c.nro_afiliado) : ''}</div>` : ''}
      <p class="sub" style="margin-bottom:0"><a href="#/cliente-editar/${esc(c.id)}">${ic('editar', 14)} Editar datos del paciente</a></p>
    </div>

    ${conDatos
      ? `<p class="sub">${ic('check', 16)} Consentimiento de datos firmado el ${esc(fecha(conDatos.firmado_en))}</p>`
      : `<a class="tarjeta banner aviso-consent" href="#/consentimiento/${esc(c.id)}">${ic('escudo', 18)} <b>Falta el consentimiento firmado</b> para guardar sus datos de salud. Tocá acá para que lo firme. <span>›</span></a>`}

    ${a.alergias ? `<div class="tarjeta alerta-alergia">${ic('alerta', 18)} <b>Alergias:</b> ${esc(a.alergias)}</div>` : ''}

    ${odonto ? `<a class="tarjeta enlace-clinica" href="#/odontograma/${esc(c.id)}"><span class="ico">${ic('check', 24)}</span><span><b>Odontograma</b><span class="sub">${marcasOdo.length ? `${marcasOdo.length} marca${marcasOdo.length === 1 ? '' : 's'}${aRealizar ? ` · ${aRealizar} a realizar` : ''}` : 'Sin marcas todavía'}</span></span><span>›</span></a>` : ''}

    <h2>Antecedentes</h2>
    <div class="tarjeta" id="caja-ant">
      ${ant.data ? `
        ${[['Alergias', a.alergias], ['Medicación', a.medicacion], ['Enfermedades y antecedentes', a.enfermedades], ['Otros', a.otros]]
          .map(([t, v]) => `<div class="dato"><b>${t}</b> ${v ? esc(v) : '<span class="sub">—</span>'}</div>`).join('')}
        <p class="sub" style="margin-bottom:0">Actualizado el ${esc(fechaHora(a.actualizado_en))}</p>`
      : '<p class="vacio" style="margin:0">Todavía no se cargaron antecedentes.</p>'}
      <details id="det-ant" ${ant.data ? '' : 'open'}>
        <summary>${ic('editar', 16)} ${ant.data ? 'Actualizar antecedentes' : 'Cargar antecedentes'}</summary>
        <form id="f-ant">
          <label for="a-alergias">Alergias <span class="ayuda">— medicamentos, anestesia, látex…</span></label>
          <textarea id="a-alergias" name="alergias" rows="2" maxlength="1000">${esc(a.alergias || '')}</textarea>
          <label for="a-medicacion">Medicación que toma</label>
          <textarea id="a-medicacion" name="medicacion" rows="2" maxlength="1000">${esc(a.medicacion || '')}</textarea>
          <label for="a-enfermedades">Enfermedades y antecedentes <span class="ayuda">— diabetes, presión, problemas de coagulación, cirugías…</span></label>
          <textarea id="a-enfermedades" name="enfermedades" rows="3" maxlength="2000">${esc(a.enfermedades || '')}</textarea>
          <label for="a-otros">Otros <span class="ayuda">— embarazo, hábitos, observaciones</span></label>
          <textarea id="a-otros" name="otros" rows="2" maxlength="2000">${esc(a.otros || '')}</textarea>
          ${ant.data ? '<p class="ayuda">La versión anterior queda guardada.</p>' : ''}
          <div class="botones"><button class="btn" type="submit">Guardar antecedentes</button></div>
          <p class="msg error" hidden></p>
        </form>
      </details>
    </div>

    <h2>Evoluciones</h2>
    <form id="f-evo" class="tarjeta">
      <h3 style="margin-top:0">${ic('mas', 18)} Nueva evolución</h3>
      <div class="dos-col">
        <div><label for="e-fecha">Fecha y hora</label>
          <input id="e-fecha" name="fecha" type="datetime-local" required value="${esc(aInputFecha(new Date().toISOString()))}"></div>
        <div><label for="e-pieza">${rubro() === 'odontologia' ? 'Pieza(s)' : 'Zona'} <span class="ayuda">— opcional</span></label>
          <input id="e-pieza" name="pieza" maxlength="60" placeholder="${rubro() === 'odontologia' ? 'ej: 16 o 21-22' : ''}" autocomplete="off"></div>
      </div>
      <label for="e-texto">Qué se hizo <span class="ayuda">— diagnóstico, tratamiento, indicaciones</span></label>
      <textarea id="e-texto" name="texto" rows="4" maxlength="5000" required></textarea>
      <p class="ayuda">Una vez guardada no se puede modificar ni borrar. Si te equivocás, agregás una corrección.</p>
      <div class="botones"><button class="btn" type="submit">Guardar evolución</button></div>
      <p class="msg error" hidden></p>
    </form>
    <div id="lista-evo">
      ${principales.length ? principales.map((e) => `
        <div class="tarjeta evolucion" data-evo="${esc(e.id)}">
          <div class="fila"><b>${esc(fechaHora(e.fecha))}</b>${e.pieza ? `<span class="etiqueta-estado rubro">${rubro() === 'odontologia' ? 'Pieza ' : ''}${esc(e.pieza)}</span>` : ''}</div>
          <p class="texto-evo">${esc(e.texto)}</p>
          ${correcciones(e.id).map((k) => `<div class="correccion"><b>Corrección del ${esc(fechaHora(k.creado_en))}:</b> ${esc(k.texto)}</div>`).join('')}
          <p class="sub" style="margin:4px 0 0">${esc(e.profesional || '')}${e.profesional ? ' · ' : ''}cargada el ${esc(fechaHora(e.creado_en))}</p>
          <details class="corregir"><summary>Agregar corrección</summary>
            <form class="f-corr"><textarea name="texto" rows="2" maxlength="2000" required placeholder="Qué hay que corregir o aclarar"></textarea>
              <div class="botones"><button class="btn secundario" type="submit">Guardar corrección</button></div><p class="msg error" hidden></p></form>
          </details>
        </div>`).join('') : '<p class="vacio">Sin evoluciones todavía.</p>'}
    </div>

    <h2>Consentimientos</h2>
    <div class="tarjeta">
      ${consentimientos.length ? consentimientos.map((x) => `
        <div class="fila linea"><span>${x.tipo === 'datos' ? 'Datos personales y de salud' : 'Tratamiento'} · v${esc(x.version)}</span><span class="sub">${esc(fecha(x.firmado_en))}</span></div>`).join('')
        : '<p class="vacio" style="margin:0">Ninguno firmado.</p>'}
      <div class="botones"><a class="btn secundario" href="#/consentimiento/${esc(c.id)}">${ic('escudo', 18)} ${conDatos ? 'Firmar de nuevo' : 'Firmar consentimiento'}</a></div>
    </div>

    <div class="botones">
      <button class="btn secundario" type="button" id="b-copia">${ic('documento', 18)} Copia para el paciente (PDF)</button>
    </div>
    <p class="msg sub" id="msg-copia" hidden></p>`;

  const recargar = () => vistaHistoria(app, clienteId);
  const mostrarError = (form, e) => { const m = form.querySelector('.msg'); m.hidden = false; m.textContent = mensajeError(e); };

  // Antecedentes
  const fAnt = app.querySelector('#f-ant');
  fAnt.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(['alergias', 'medicacion', 'enfermedades', 'otros'].map((k) => [k, fAnt[k].value.trim() || null]));
    const b = fAnt.querySelector('button[type=submit]'); b.disabled = true;
    const { error } = ant.data
      ? await sb.from('salud_antecedentes').update(d).eq('id', a.id)
      : await sb.from('salud_antecedentes').insert({ id: crypto.randomUUID(), cliente_id: clienteId, ...d });
    if (error) { b.disabled = false; return mostrarError(fAnt, error); }
    recargar();
  });

  // Nueva evolución
  const fEvo = app.querySelector('#f-evo');
  fEvo.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const texto = fEvo.texto.value.trim();
    if (!texto) return;
    if (!confirm('¿Guardar la evolución? Después no se puede modificar ni borrar.')) return;
    const b = fEvo.querySelector('button[type=submit]'); b.disabled = true;
    const { error } = await sb.from('salud_evoluciones').insert({
      id: crypto.randomUUID(), cliente_id: clienteId, fecha: deInputFecha(fEvo.fecha.value) || new Date().toISOString(),
      pieza: fEvo.pieza.value.trim() || null, texto, profesional: negocio().tecnico || null,
    });
    if (error) { b.disabled = false; return mostrarError(fEvo, error); }
    recargar();
  });

  // Correcciones
  app.querySelectorAll('.evolucion').forEach((caja) => {
    const f = caja.querySelector('.f-corr');
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const texto = f.texto.value.trim(); if (!texto) return;
      const orig = evoluciones.find((x) => x.id === caja.dataset.evo);
      const b = f.querySelector('button[type=submit]'); b.disabled = true;
      const { error } = await sb.from('salud_evoluciones').insert({
        id: crypto.randomUUID(), cliente_id: clienteId, fecha: orig.fecha, pieza: orig.pieza, texto, corrige_id: orig.id,
        profesional: negocio().tecnico || null,
      });
      if (error) { b.disabled = false; return mostrarError(f, error); }
      recargar();
    });
  });

  // Copia para el paciente (Ley 26.529, art. 14)
  app.querySelector('#b-copia').addEventListener('click', async (e) => {
    const m = app.querySelector('#msg-copia');
    const b = e.currentTarget; b.disabled = true;
    try {
      await pdfHistoria({ c, a: ant.data, evoluciones, consentimientos, correcciones, principales, marcasOdo: odonto ? marcasOdo : null });
      anotar(clienteId, 'copia');
    } catch (err) {
      console.error(err);
      m.hidden = false; m.textContent = 'No se pudo armar el PDF (hace falta señal).';
    }
    b.disabled = false;
  });
}

async function pdfHistoria({ c, a, consentimientos, correcciones, principales, marcasOdo }) {
  const n = negocio();
  const { jsPDF } = await import('https://esm.sh/jspdf@2.5.1');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 20;
  const linea = (txt, { negrita = false, tam = 10.5, sangria = 0 } = {}) => {
    pdf.setFont('helvetica', negrita ? 'bold' : 'normal'); pdf.setFontSize(tam);
    for (const l of pdf.splitTextToSize(String(txt), 170 - sangria)) {
      if (y > 280) { pdf.addPage(); y = 20; }
      pdf.text(l, 20 + sangria, y); y += tam * 0.5;
    }
  };
  linea('Historia clínica — copia para el paciente', { negrita: true, tam: 15 }); y += 2;
  linea(`${n.nombre}${n.tecnico ? ' · ' + n.tecnico : ''}${n.matricula ? ' · Mat. ' + n.matricula : ''}`);
  if (n.direccion || n.telefono) linea([n.direccion, n.telefono].filter(Boolean).join(' · '));
  linea(`Emitida el ${fechaHora(new Date().toISOString())}`); y += 4;
  linea('Paciente', { negrita: true, tam: 12 });
  linea(`${c.apellido ? `${c.apellido}, ${c.nombre}` : c.nombre}${c.dni ? ' · DNI ' + c.dni : ''}`);
  if (c.fecha_nacimiento) linea(`Fecha de nacimiento: ${fecha(c.fecha_nacimiento)}`);
  if (c.obra_social) linea(`Obra social: ${c.obra_social}${c.nro_afiliado ? ' · N° ' + c.nro_afiliado : ''}`);
  y += 4;
  linea('Antecedentes', { negrita: true, tam: 12 });
  if (a) {
    for (const [t, v] of [['Alergias', a.alergias], ['Medicación', a.medicacion], ['Enfermedades y antecedentes', a.enfermedades], ['Otros', a.otros]]) linea(`${t}: ${v || '—'}`);
  } else linea('Sin antecedentes cargados.');
  if (marcasOdo) {
    y += 4;
    linea('Odontograma', { negrita: true, tam: 12 });
    if (!marcasOdo.length) linea('Sin marcas.');
    for (const m of [...marcasOdo].sort((x, z) => x.pieza - z.pieza)) {
      linea(`Pieza ${m.pieza}: ${ESTADOS[m.estado]?.nombre || m.estado}${m.cara ? ' (' + nombreCara(m.pieza, m.cara) + ')' : ''} — ${m.tipo === 'realizar' ? 'a realizar' : 'existente'}${m.nota ? ' — ' + m.nota : ''}`);
    }
  }
  y += 4;
  linea('Evoluciones', { negrita: true, tam: 12 });
  if (!principales.length) linea('Sin evoluciones.');
  for (const e of [...principales].reverse()) {
    y += 1;
    linea(`${fechaHora(e.fecha)}${e.pieza ? ' · ' + e.pieza : ''}${e.profesional ? ' · ' + e.profesional : ''}`, { negrita: true });
    linea(e.texto, { sangria: 4 });
    for (const k of correcciones(e.id)) linea(`Corrección del ${fechaHora(k.creado_en)}: ${k.texto}`, { sangria: 4 });
  }
  y += 4;
  linea('Consentimientos firmados', { negrita: true, tam: 12 });
  if (!consentimientos.length) linea('Ninguno.');
  for (const x of consentimientos) linea(`${x.tipo === 'datos' ? 'Datos personales y de salud' : 'Tratamiento'} (v${x.version}) — ${fecha(x.firmado_en)}`);
  const nombre = `historia-clinica-${(c.apellido || c.nombre || 'paciente').toLowerCase().replace(/\s+/g, '-')}.pdf`;
  const blob = pdf.output('blob');
  const archivo = new File([blob], nombre, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: 'Historia clínica' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = nombre;
  document.body.appendChild(link); link.click(); link.remove();
}

// ---------------------------------------------------------------------
// CONSENTIMIENTO
// ---------------------------------------------------------------------
export function textoConsentimiento(c, n = negocio(), { whatsapp = true } = {}) {
  const paciente = nombreCompleto(c) || '__________';
  const prof = `${n.tecnico || '__________'}${n.matricula ? ` (matrícula ${n.matricula})` : ''}`;
  const atencion = rubro() === 'odontologia' ? 'odontológica' : 'profesional';
  return `CONSENTIMIENTO PARA EL TRATAMIENTO DE DATOS PERSONALES Y DE SALUD

Yo, ${paciente}${c.dni ? `, DNI ${c.dni}` : ''}, autorizo a ${prof}, a cargo de ${n.nombre || '__________'}${n.direccion ? `, con domicilio en ${n.direccion}` : ''}, a registrar y guardar mis datos personales y de salud (datos de contacto, antecedentes, historia clínica, fotos y radiografías) con la única finalidad de mi atención ${atencion}, la administración de turnos y cobros, y el cumplimiento de sus obligaciones legales.

1. Responsable. El/la profesional nombrado/a es responsable de mis datos y está obligado/a al secreto profesional. Los datos se guardan en la aplicación DC, cuyo administrador actúa solo como prestador del servicio, por cuenta del profesional, con deber de confidencialidad y sin poder usarlos para otro fin (Ley 25.326, arts. 10 y 25).

2. Servidores en el exterior. La aplicación guarda los datos en servidores del proveedor Supabase ubicados en los Estados Unidos, país que no figura entre los considerados con protección adecuada por la Argentina. Presto mi consentimiento expreso para esa transferencia internacional (Ley 25.326, art. 12, y Decreto 1558/2001).

3. Comunicaciones. ${whatsapp
    ? `Autorizo que me envíen recordatorios de turnos, presupuestos y comprobantes por WhatsApp${c.telefono ? ` al número ${c.telefono}` : ''}.`
    : 'NO autorizo el envío de mensajes por WhatsApp.'}

4. Conservación. La historia clínica se conserva por un mínimo de diez (10) años desde la última atención (Ley 26.529, art. 18). Sus registros no se borran: las correcciones se agregan.

5. Mis derechos. Puedo pedir en cualquier momento el acceso a mis datos y una copia de mi historia clínica, y su rectificación o actualización; y la supresión de los datos que no sea obligatorio conservar. El acceso es gratuito en intervalos no menores a seis meses, salvo que acredite un interés legítimo (Ley 25.326, art. 14; Ley 26.529, art. 14).

6. Carácter de los datos. Dar mis datos de salud es voluntario, pero sin ellos el/la profesional puede no estar en condiciones de atenderme de forma segura.

La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.`;
}

export async function vistaConsentimiento(app, clienteId) {
  if (!navigator.onLine) return sinSenal(app);
  const c = await cargarPaciente(clienteId);
  const pintarTexto = (wa) => textoConsentimiento(c, negocio(), { whatsapp: wa });

  app.innerHTML = `
    <p class="miga"><a href="#/clinica/${esc(c.id)}">← Historia clínica</a></p>
    <h1>${ic('escudo', 22)} Consentimiento</h1>
    <p class="sub">Dale el celular al paciente para que lo lea y firme con el dedo.${negocio().matricula ? '' : ` Te falta cargar tu <a href="#/ajustes">matrícula en Ajustes</a>.`}</p>
    <form id="f-cons" class="tarjeta">
      <div class="texto-legal" id="t-cons" data-sin-traducir>${esc(pintarTexto(true))}</div>
      <label class="fila" style="font-weight:500; gap:10px; justify-content:flex-start; cursor:pointer; margin-top:12px">
        <input type="checkbox" name="whatsapp" checked style="width:22px;height:22px;flex:none">
        <span>Acepta recibir mensajes por WhatsApp</span>
      </label>
      <label for="c-aclaracion">Firma de <span class="ayuda">— si es menor de edad, firma la madre, el padre o el tutor: poné su nombre y vínculo</span></label>
      <input id="c-aclaracion" name="aclaracion" required maxlength="120" value="${esc(nombreCompleto(c))}">
      <h3 style="margin:16px 0 6px">Firma</h3>
      <div class="firma-caja"><canvas id="c-firma" aria-label="Recuadro para firmar"></canvas>
        <button type="button" class="btn-texto" id="c-borrar">Borrar</button></div>
      <label class="fila" style="font-weight:500; gap:10px; justify-content:flex-start; cursor:pointer; margin-top:10px">
        <input type="checkbox" name="acepta" required style="width:22px;height:22px;flex:none">
        <span>Leí y acepto este consentimiento.</span>
      </label>
      <div class="botones"><button class="btn" type="submit">${ic('check', 18)} Guardar consentimiento firmado</button></div>
      <p class="msg error" hidden></p>
    </form>`;

  const form = app.querySelector('#f-cons');
  const caja = app.querySelector('#t-cons');
  form.whatsapp.addEventListener('change', () => { caja.textContent = pintarTexto(form.whatsapp.checked); });
  const pad = padFirma(app.querySelector('#c-firma'));
  app.querySelector('#c-borrar').addEventListener('click', () => pad.borrar());
  const msg = form.querySelector('.msg');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    msg.hidden = true;
    if (pad.vacia()) { msg.hidden = false; msg.textContent = 'Falta la firma.'; return; }
    const b = form.querySelector('button[type=submit]'); b.disabled = true;
    const { error } = await sb.from('salud_consentimientos').insert({
      id: crypto.randomUUID(), cliente_id: c.id, tipo: 'datos', version: VERSION_CONSENTIMIENTO,
      texto: pintarTexto(form.whatsapp.checked), firma: pad.imagen(), aclaracion: form.aclaracion.value.trim(),
    });
    if (error) { b.disabled = false; msg.hidden = false; msg.textContent = mensajeError(error); return; }
    location.hash = `#/clinica/${c.id}`;
  });
}
