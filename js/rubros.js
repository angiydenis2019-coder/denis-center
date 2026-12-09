// Rubros: cada negocio tiene uno (lo elige el superadministrador).
// Según el rubro la app cambia algunas palabras (Cliente → Paciente) y
// oculta los módulos que ese rubro no usa. El rubro "tecnico" es la app de
// siempre: no se traduce ni se oculta nada.
import { negocio } from './negocio.js';

const SALUD = {
  Clientes: 'Pacientes', clientes: 'pacientes', Cliente: 'Paciente', cliente: 'paciente',
  Trabajos: 'Tratamientos', trabajos: 'tratamientos', Trabajo: 'Tratamiento', trabajo: 'tratamiento',
  Técnicos: 'Profesionales', técnicos: 'profesionales', Técnico: 'Profesional', técnico: 'profesional',
  'Falla que reporta el cliente': 'Motivo de consulta', Falla: 'Motivo', 'Mano de obra': 'Honorarios', 'mano de obra': 'honorarios',
  Repuestos: 'Materiales', repuestos: 'materiales', Repuesto: 'Material', repuesto: 'material',
};
const SERVICIOS = {
  Trabajos: 'Servicios', trabajos: 'servicios', Trabajo: 'Servicio', trabajo: 'servicio',
  Técnicos: 'Profesionales', técnicos: 'profesionales', Técnico: 'Profesional', técnico: 'profesional',
};

// modulos: equipos (equipos del cliente, taller), clima, garantia
export const RUBROS = {
  tecnico:      { nombre: 'Técnico (refrigeración, electricidad…)', grupo: 'oficios', palabras: null, sin: [] },
  odontologia:  { nombre: 'Odontología', grupo: 'salud', palabras: SALUD, sin: ['equipos', 'clima', 'domicilio'] },
  psicologia:   { nombre: 'Psicología', grupo: 'salud', palabras: SALUD, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  kinesiologia: { nombre: 'Kinesiología', grupo: 'salud', palabras: SALUD, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  medicina:     { nombre: 'Medicina', grupo: 'salud', palabras: SALUD, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  nutricion:    { nombre: 'Nutrición', grupo: 'salud', palabras: SALUD, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  peluqueria:   { nombre: 'Peluquería', grupo: 'estetica', palabras: SERVICIOS, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  barberia:     { nombre: 'Barbería', grupo: 'estetica', palabras: SERVICIOS, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  estetica:     { nombre: 'Estética', grupo: 'estetica', palabras: SERVICIOS, sin: ['equipos', 'clima', 'garantia', 'domicilio'] },
  maquillaje:   { nombre: 'Maquillaje', grupo: 'estetica', palabras: SERVICIOS, sin: ['equipos', 'clima', 'garantia'] },
  unas:         { nombre: 'Uñas', grupo: 'estetica', palabras: SERVICIOS, sin: ['equipos', 'clima', 'garantia'] },
  masajes:      { nombre: 'Masajes', grupo: 'estetica', palabras: SERVICIOS, sin: ['equipos', 'clima', 'garantia'] },
  otro:         { nombre: 'Otro', grupo: 'otros', palabras: SERVICIOS, sin: ['equipos', 'clima'] },
};

export const rubro = () => (RUBROS[negocio().rubro] ? negocio().rubro : 'tecnico');
export const datosRubro = (r = rubro()) => RUBROS[r] || RUBROS.tecnico;
export const nombreRubro = (r) => datosRubro(r).nombre;
export const tiene = (modulo) => !datosRubro().sin.includes(modulo);
export const esSalud = () => datosRubro().grupo === 'salud';

// Una palabra suelta según el rubro: p('Clientes') → 'Pacientes'
export const p = (palabra) => datosRubro().palabras?.[palabra] || palabra;

let patron = null;
let observador = null;
const NO_TOCAR = new Set(['TEXTAREA', 'SCRIPT', 'STYLE', 'INPUT', 'SELECT', 'CODE']);

function traducirTexto(t, dic) {
  return t.replace(patron, (m) => dic[m] || m);
}

// Cambia las palabras en todo lo que haya dentro de "raiz"
export function traducir(raiz) {
  const dic = datosRubro().palabras;
  if (!dic || !raiz) return;
  const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (NO_TOCAR.has(n.parentNode?.nodeName) || n.parentNode?.closest?.('[data-sin-traducir],[contenteditable]')
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodos = [];
  while (walker.nextNode()) nodos.push(walker.currentNode);
  for (const n of nodos) {
    const nuevo = traducirTexto(n.nodeValue, dic);
    if (nuevo !== n.nodeValue) n.nodeValue = nuevo;
  }
  const conAtrib = raiz.querySelectorAll ? [...raiz.querySelectorAll('[placeholder],[aria-label],[title]')] : [];
  if (raiz.getAttribute) conAtrib.push(raiz);
  conAtrib.forEach((el) => {
    for (const a of ['placeholder', 'aria-label', 'title']) {
      const v = el.getAttribute(a);
      if (v) { const nv = traducirTexto(v, dic); if (nv !== v) el.setAttribute(a, nv); }
    }
  });
  raiz.querySelectorAll?.('option').forEach((o) => { const nv = traducirTexto(o.text, dic); if (nv !== o.text) o.text = nv; });
}

// Se llama cada vez que se carga el negocio: pone las clases del rubro en <body>
// y deja traduciendo lo que se vaya agregando a la pantalla.
export function aplicarRubro(contenedores) {
  const r = rubro();
  const d = datosRubro(r);
  document.body.dataset.rubro = r;
  for (const m of ['equipos', 'clima', 'garantia', 'domicilio']) document.body.classList.toggle('sin-' + m, d.sin.includes(m));
  observador?.disconnect(); observador = null;
  if (!d.palabras) return;
  const claves = Object.keys(d.palabras).sort((a, b) => b.length - a.length);
  patron = new RegExp(`(?<![\\p{L}])(${claves.join('|')})(?![\\p{L}])`, 'gu');
  contenedores.forEach(traducir);
  observador = new MutationObserver((cambios) => {
    for (const c of cambios) c.addedNodes.forEach((n) => {
      if (n.nodeType === 1) traducir(n);
      else if (n.nodeType === 3 && !NO_TOCAR.has(n.parentNode?.nodeName)) {
        const nuevo = traducirTexto(n.nodeValue, d.palabras);
        if (nuevo !== n.nodeValue) n.nodeValue = nuevo;
      }
    });
  });
  contenedores.forEach((c) => c && observador.observe(c, { childList: true, subtree: true }));
}
