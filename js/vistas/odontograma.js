// ODONTOGRAMA (rubro odontología) — #/odontograma/<pacienteId>
// Numeración FDI. Cada pieza se dibuja con 5 caras (V, L/P, M, D, O).
// Rojo = a realizar / patología · Azul = existente / realizado.
// Las marcas no se borran: "Quitar" agrega una anulación.
import { sb } from '../supabase.js';
import { ic } from '../iconos.js';
import { esc, fechaHora, nombreCompleto, mensajeError } from '../util.js';

export const PERMANENTES = { sup: [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28], inf: [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38] };
export const TEMPORARIOS = { sup: [55, 54, 53, 52, 51, 61, 62, 63, 64, 65], inf: [85, 84, 83, 82, 81, 71, 72, 73, 74, 75] };

export const ESTADOS = {
  caries:     { nombre: 'Caries', cara: true, tipo: 'realizar' },
  obturacion: { nombre: 'Obturación (arreglo)', cara: true, tipo: 'existente' },
  sellante:   { nombre: 'Sellante', cara: true },
  fractura:   { nombre: 'Fractura', cara: true, pieza: true, tipo: 'realizar' },
  ausente:    { nombre: 'Ausente', pieza: true, tipo: 'existente' },
  extraccion: { nombre: 'Extracción indicada', pieza: true, tipo: 'realizar' },
  corona:     { nombre: 'Corona', pieza: true },
  endodoncia: { nombre: 'Endodoncia (conducto)', pieza: true },
  implante:   { nombre: 'Implante', pieza: true, tipo: 'existente' },
  protesis:   { nombre: 'Prótesis', pieza: true },
  otro:       { nombre: 'Otro', cara: true, pieza: true },
};
export const COLOR = { realizar: '#d93025', existente: '#1a56db' };

const cuadrante = (p) => Math.floor(p / 10);
const esSuperior = (p) => [1, 2, 5, 6].includes(cuadrante(p));
const haciaElCentroDerecha = (p) => [1, 4, 5, 8].includes(cuadrante(p)); // lado derecho del paciente: la mesial queda a la derecha del dibujo
export const nombreCara = (p, c) => ({ O: p % 10 <= 3 ? 'Incisal' : 'Oclusal',
  V: 'Vestibular', L: esSuperior(p) ? 'Palatina' : 'Lingual', M: 'Mesial', D: 'Distal' }[c] || 'Pieza entera');

// Qué cara va en cada lugar del dibujo
function carasDibujo(p) {
  const arriba = esSuperior(p) ? 'V' : 'L', abajo = esSuperior(p) ? 'L' : 'V';
  const der = haciaElCentroDerecha(p) ? 'M' : 'D', izq = der === 'M' ? 'D' : 'M';
  return { arriba, abajo, izq, der };
}

// Marcas vigentes (sin anular), en orden
export function vigentes(marcas) {
  const anuladas = new Set(marcas.filter((m) => m.anula_id).map((m) => m.anula_id));
  return marcas.filter((m) => !m.anula_id && !anuladas.has(m.id));
}

// SVG de una pieza (tam = lado del cuadrado)
export function svgPieza(p, marcas, { tam = 40, x = 0, y = 0, sel = null } = {}) {
  const k = tam / 40;
  const P = (pts) => pts.map(([a, b]) => `${x + a * k},${y + b * k}`).join(' ');
  const d = carasDibujo(p);
  const delaPieza = marcas.filter((m) => m.pieza === p);
  const color = (cara) => { const m = [...delaPieza].reverse().find((z) => z.cara === cara); return m ? COLOR[m.tipo] : null; };
  const poly = (cara, pts) => `<polygon data-cara="${cara}" points="${P(pts)}" fill="${color(cara) || 'var(--fondo-tarjeta, #fff)'}" stroke="${sel === cara ? '#f5a623' : '#5b6b80'}" stroke-width="${sel === cara ? 3 : 1}"/>`;
  let s = poly(d.arriba, [[0, 0], [40, 0], [28, 12], [12, 12]])
    + poly(d.abajo, [[0, 40], [40, 40], [28, 28], [12, 28]])
    + poly(d.izq, [[0, 0], [12, 12], [12, 28], [0, 40]])
    + poly(d.der, [[40, 0], [28, 12], [28, 28], [40, 40]])
    + poly('O', [[12, 12], [28, 12], [28, 28], [12, 28]]);
  // Marcas de pieza entera
  for (const m of delaPieza.filter((z) => !z.cara)) {
    const c = COLOR[m.tipo], w = Math.max(2, 3 * k);
    if (m.estado === 'ausente' || m.estado === 'extraccion') s += `<path d="M${x + 2 * k},${y + 2 * k} L${x + 38 * k},${y + 38 * k} M${x + 38 * k},${y + 2 * k} L${x + 2 * k},${y + 38 * k}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
    else if (m.estado === 'corona') s += `<circle cx="${x + 20 * k}" cy="${y + 20 * k}" r="${23 * k}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
    else if (m.estado === 'endodoncia') s += `<path d="M${x + 20 * k},${y - 6 * k} L${x + 20 * k},${y + 46 * k}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
    else if (m.estado === 'protesis') s += `<path d="M${x - 2 * k},${y - 5 * k} L${x + 42 * k},${y - 5 * k} M${x - 2 * k},${y + 45 * k} L${x + 42 * k},${y + 45 * k}" stroke="${c}" stroke-width="${w}"/>`;
    else {
      const letra = { implante: 'I', fractura: 'F', otro: '*' }[m.estado] || '*';
      s += `<text x="${x + 20 * k}" y="${y + 26 * k}" text-anchor="middle" font-size="${18 * k}" font-weight="800" fill="${c}" stroke="#fff" stroke-width="${0.8 * k}" paint-order="stroke">${letra}</text>`;
    }
  }
  return s;
}

function svgArcada(piezas, marcas, { tamPieza = 40, sep = 4, centro = 10 } = {}) {
  const fila = (lista, y, numArriba) => lista.map((p, i) => {
    const x = 8 + i * (tamPieza + sep) + (i >= lista.length / 2 ? centro : 0);
    const ty = numArriba ? y - 10 : y + tamPieza + 20;
    return `<g class="pieza-svg" data-pieza="${p}" role="button" aria-label="Pieza ${p}">
      <rect x="${x - 3}" y="${y - 26}" width="${tamPieza + 6}" height="${tamPieza + 52}" fill="transparent"/>
      <text x="${x + tamPieza / 2}" y="${ty}" text-anchor="middle" font-size="14" font-weight="700" fill="var(--texto, #0b2e5c)">${p}</text>
      ${svgPieza(p, marcas, { tam: tamPieza, x, y })}</g>`;
  }).join('');
  const ancho = 16 + piezas.sup.length * (tamPieza + sep) + centro;
  const alto = 2 * (tamPieza + 60) + 10;
  const medio = 8 + (piezas.sup.length / 2) * (tamPieza + sep) + centro / 2 - sep / 2;
  return `<svg viewBox="0 0 ${ancho} ${alto}" class="odonto-svg" xmlns="http://www.w3.org/2000/svg">
    <line x1="${medio}" y1="4" x2="${medio}" y2="${alto - 4}" stroke="#b8c4d4" stroke-dasharray="4 4"/>
    <line x1="4" y1="${alto / 2}" x2="${ancho - 4}" y2="${alto / 2}" stroke="#b8c4d4" stroke-dasharray="4 4"/>
    ${fila(piezas.sup, 36, true)}${fila(piezas.inf, alto / 2 + 26, false)}</svg>`;
}

export async function vistaOdontograma(app, clienteId, estadoUi = {}) {
  if (!navigator.onLine) {
    app.innerHTML = '<div class="tarjeta"><p class="error">El odontograma necesita señal.</p></div>';
    return;
  }
  const [cli, res] = await Promise.all([
    sb.from('clientes').select('id, nombre, apellido, fecha_nacimiento').eq('id', clienteId).maybeSingle(),
    sb.from('salud_odontograma').select('*').eq('cliente_id', clienteId).order('creado_en', { ascending: true }),
  ]);
  if (cli.error || res.error || !cli.data) {
    const e = cli.error || res.error;
    app.innerHTML = `<div class="tarjeta"><p class="error">${esc(e ? (/salud_odontograma|schema cache/i.test(e.message) ? 'Falta ejecutar sql/20_odontograma.sql en Supabase.' : mensajeError(e)) : 'No se encontró el paciente.')}</p></div>`;
    return;
  }
  const c = cli.data;
  const marcas = res.data || [];
  const activas = vigentes(marcas);
  const hayTemp = activas.some((m) => m.pieza >= 51);
  const hayPerm = activas.some((m) => m.pieza < 51);
  const anios = c.fecha_nacimiento ? (Date.now() - new Date(c.fecha_nacimiento + 'T12:00:00')) / 31557600000 : null;
  const denticion = estadoUi.denticion || (hayTemp && !hayPerm ? 'temp' : (!hayPerm && anios != null && anios < 6 ? 'temp' : 'perm'));
  const piezas = denticion === 'temp' ? TEMPORARIOS : PERMANENTES;

  app.innerHTML = `
    <p class="miga"><a href="#/clinica/${esc(c.id)}">← Historia clínica de ${esc(nombreCompleto(c))}</a></p>
    <h1>${ic('documento', 22)} Odontograma</h1>
    <div class="segmentado" role="tablist">
      <button type="button" data-den="perm" class="${denticion === 'perm' ? 'activo' : ''}">Permanentes</button>
      <button type="button" data-den="temp" class="${denticion === 'temp' ? 'activo' : ''}">Temporarios</button>
    </div>
    <div class="tarjeta odonto-caja">${svgArcada(piezas, activas)}
      <p class="leyenda-odonto"><span><i style="background:${COLOR.realizar}"></i>A realizar</span><span><i style="background:${COLOR.existente}"></i>Existente / realizado</span></p>
      <p class="ayuda" style="margin:4px 0 0; text-align:center">Tocá una pieza para marcarla.</p>
    </div>
    <div id="editor"></div>
    <h2>Marcas actuales</h2>
    <div class="tarjeta" id="lista-marcas">
      ${activas.length ? [...activas].sort((a, b) => a.pieza - b.pieza).map((m) => `
        <div class="fila linea"><span><b>${m.pieza}</b> · ${esc(ESTADOS[m.estado]?.nombre || m.estado)}${m.cara ? ' · ' + esc(nombreCara(m.pieza, m.cara)) : ''}${m.nota ? ` <span class="sub">— ${esc(m.nota)}</span>` : ''}</span>
          <span class="punto-tipo" style="background:${COLOR[m.tipo]}" title="${m.tipo === 'realizar' ? 'A realizar' : 'Existente'}"></span></div>`).join('')
        : '<p class="vacio" style="margin:0">Sin marcas.</p>'}
    </div>
    ${marcas.length ? `<details class="tarjeta"><summary>Historial de cambios (${marcas.length})</summary>
      ${[...marcas].reverse().map((m) => `<div class="fila linea"><span>${m.anula_id ? '<b>Quitada:</b> ' : ''}${m.pieza} · ${esc(ESTADOS[m.estado]?.nombre || m.estado)}${m.cara ? ' · ' + esc(nombreCara(m.pieza, m.cara)) : ''}</span><span class="sub">${esc(fechaHora(m.creado_en))}</span></div>`).join('')}
    </details>` : ''}`;

  app.querySelectorAll('[data-den]').forEach((b) => b.addEventListener('click', () => vistaOdontograma(app, clienteId, { denticion: b.dataset.den })));
  app.querySelectorAll('.pieza-svg').forEach((g) => g.addEventListener('click', () => {
    app.querySelectorAll('.pieza-svg.sel').forEach((x) => x.classList.remove('sel'));
    g.classList.add('sel');
    abrirEditor(Number(g.dataset.pieza));
  }));
  if (estadoUi.pieza) {
    app.querySelector(`.pieza-svg[data-pieza="${estadoUi.pieza}"]`)?.classList.add('sel');
    abrirEditor(estadoUi.pieza, false);
  }

  function abrirEditor(p, desplazar = true) {
    const caja = app.querySelector('#editor');
    let cara = null, estado = null, tipo = 'realizar';
    const deLaPieza = activas.filter((m) => m.pieza === p);
    const pintar = () => {
      const opciones = Object.entries(ESTADOS).filter(([, d]) => (cara ? d.cara : d.pieza));
      caja.innerHTML = `
        <div class="tarjeta editor-pieza">
          <div class="fila"><h3 style="margin:0">Pieza ${p}</h3><button type="button" class="btn-texto" id="ed-cerrar">Cerrar</button></div>
          <div class="pieza-grande">
            <svg viewBox="-14 -14 68 68" width="160" height="160">${svgPieza(p, deLaPieza, { tam: 40, sel: cara })}</svg>
            <div class="caras-botones">
              <button type="button" data-c="" class="${cara === null ? 'activo' : ''}">Pieza entera</button>
              ${['O', 'V', 'L', 'M', 'D'].map((k) => `<button type="button" data-c="${k}" class="${cara === k ? 'activo' : ''}">${esc(nombreCara(p, k))}</button>`).join('')}
            </div>
          </div>
          <p class="ayuda" style="margin:6px 0">${cara ? `Cara ${esc(nombreCara(p, cara).toLowerCase())}` : 'Pieza entera'}: elegí qué tiene.</p>
          <div class="chips-filtro estados-odonto">
            ${opciones.map(([k, d]) => `<button type="button" class="chip-filtro ${estado === k ? 'activo' : ''}" data-e="${k}">${esc(d.nombre)}</button>`).join('')}
          </div>
          <div class="segmentado tipo-odonto">
            <button type="button" data-t="realizar" class="${tipo === 'realizar' ? 'activo' : ''}"><i style="background:${COLOR.realizar}"></i> A realizar</button>
            <button type="button" data-t="existente" class="${tipo === 'existente' ? 'activo' : ''}"><i style="background:${COLOR.existente}"></i> Existente</button>
          </div>
          <label for="ed-nota">Nota <span class="ayuda">— opcional</span></label>
          <input id="ed-nota" maxlength="500" autocomplete="off">
          <div class="botones"><button class="btn" type="button" id="ed-guardar" ${estado ? '' : 'disabled'}>Guardar marca</button></div>
          <p class="msg error" hidden></p>
          ${deLaPieza.length ? `<h4 style="margin:14px 0 4px">Marcas de esta pieza</h4>
            ${deLaPieza.map((m) => `<div class="fila linea"><span><span class="punto-tipo" style="background:${COLOR[m.tipo]}"></span> ${esc(ESTADOS[m.estado]?.nombre || m.estado)}${m.cara ? ' · ' + esc(nombreCara(p, m.cara)) : ''}</span>
              <button type="button" class="btn-texto" data-quitar="${esc(m.id)}">Quitar</button></div>`).join('')}` : ''}
        </div>`;
      caja.querySelector('#ed-cerrar').onclick = () => { caja.innerHTML = ''; app.querySelectorAll('.pieza-svg.sel').forEach((x) => x.classList.remove('sel')); };
      caja.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { cara = b.dataset.c || null; if (estado && !(cara ? ESTADOS[estado].cara : ESTADOS[estado].pieza)) estado = null; pintar(); });
      caja.querySelectorAll('.pieza-grande [data-cara]').forEach((pg) => pg.addEventListener('click', () => { cara = pg.dataset.cara; if (estado && !ESTADOS[estado].cara) estado = null; pintar(); }));
      caja.querySelectorAll('[data-e]').forEach((b) => b.onclick = () => { estado = b.dataset.e; tipo = ESTADOS[estado].tipo || tipo; pintar(); });
      caja.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { tipo = b.dataset.t; pintar(); });
      const msg = caja.querySelector('.msg');
      caja.querySelector('#ed-guardar').onclick = async (ev) => {
        ev.currentTarget.disabled = true;
        const { error } = await sb.from('salud_odontograma').insert({
          id: crypto.randomUUID(), cliente_id: clienteId, pieza: p, cara, estado, tipo,
          nota: caja.querySelector('#ed-nota').value.trim() || null,
        });
        if (error) { ev.currentTarget.disabled = false; msg.hidden = false; msg.textContent = mensajeError(error); return; }
        vistaOdontograma(app, clienteId, { denticion, pieza: p });
      };
      caja.querySelectorAll('[data-quitar]').forEach((b) => b.onclick = async () => {
        const m = deLaPieza.find((x) => x.id === b.dataset.quitar);
        if (!confirm(`¿Quitar "${ESTADOS[m.estado]?.nombre}" de la pieza ${p}? Queda registrado en el historial.`)) return;
        const { error } = await sb.from('salud_odontograma').insert({
          id: crypto.randomUUID(), cliente_id: clienteId, pieza: m.pieza, cara: m.cara, estado: m.estado, tipo: m.tipo, anula_id: m.id,
        });
        if (error) { msg.hidden = false; msg.textContent = mensajeError(error); return; }
        vistaOdontograma(app, clienteId, { denticion, pieza: p });
      });
    };
    pintar();
    if (desplazar) caja.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
