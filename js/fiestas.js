// Modo fiestas: nieve, luces y gorrito en la app (del 1/12 al 6/1, o como elija cada uno)
// Todo se guarda en este celular; no toca los datos.

const leer = (k, def) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin espacio */ } };

export const modoFiestas = () => leer('dc_fiestas', 'auto');               // auto | siempre | apagado
export const conNieve = () => leer('dc_fiestas_nieve', '1') === '1';
export const conLuces = () => leer('dc_fiestas_luces', '1') === '1';

export function enTemporada(d = new Date()) {
  const m = d.getMonth(), dia = d.getDate();
  return m === 11 || (m === 0 && dia <= 6);
}

export function fiestasActivas(d = new Date()) {
  const modo = modoFiestas();
  return modo === 'siempre' || (modo === 'auto' && enTemporada(d));
}

export function guardarFiestas({ modo, nieve, luces }) {
  if (modo) guardar('dc_fiestas', modo);
  if (nieve != null) guardar('dc_fiestas_nieve', nieve ? '1' : '0');
  if (luces != null) guardar('dc_fiestas_luces', luces ? '1' : '0');
  aplicarFiestas();
}

// Clase en <body>: muestra el gorrito en el logo y en el botón +
export function aplicarFiestas() {
  document.body.classList.toggle('fiestas', fiestasActivas());
}

// Texto de la cuenta regresiva según el día
export function cuentaFiestas(d = new Date()) {
  const hoy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const navidad = new Date(d.getFullYear(), 11, 25);
  const anio = new Date(d.getFullYear() + 1, 0, 1);
  const dias = (a, b) => Math.round((b - a) / 86400000);
  if (d.getMonth() === 11 && d.getDate() < 24) { const n = dias(hoy, navidad); return `Faltan <b>${n} días</b> para Navidad`; }
  if (d.getMonth() === 11 && d.getDate() === 24) return '<b>¡Mañana es Navidad!</b>';
  if (d.getMonth() === 11 && d.getDate() === 25) return '<b>¡Feliz Navidad!</b>';
  if (d.getMonth() === 11 && d.getDate() < 31) { const n = dias(hoy, anio); return `Faltan <b>${n} días</b> para Año Nuevo`; }
  if (d.getMonth() === 11 && d.getDate() === 31) return '<b>¡Último día del año!</b>';
  if (d.getMonth() === 0 && d.getDate() <= 6) return `<b>¡Feliz ${d.getFullYear()}!</b>`;
  return '';
}

// Saludo de Inicio
export function saludoFiestas(nombre, d = new Date()) {
  const anioNuevo = (d.getMonth() === 11 && d.getDate() >= 26) || d.getMonth() === 0;
  return anioNuevo ? `¡Feliz año, ${nombre}!` : `¡Felices fiestas, ${nombre}!`;
}

// Nieve y guirnalda dentro del encabezado de Inicio
export function decorarHero(hero) {
  if (!hero || !fiestasActivas()) return;
  hero.classList.add('festiva');
  let html = '';
  if (conNieve() && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    html += '<div class="nieve" aria-hidden="true">' + Array.from({ length: 16 }, (_, i) => {
      const t = 3 + (i % 4) * 1.5;
      return `<i style="left:${(i * 6.3 + 2) % 98}%;width:${t}px;height:${t}px;animation-duration:${6 + (i % 5) * 1.6}s;animation-delay:-${(i * 1.3) % 7}s"></i>`;
    }).join('') + '</div>';
  }
  if (conLuces()) {
    const colores = ['#ff4d5a', '#ffd23f', '#3ddc84', '#4fc3ff'];
    const altos = [6, 12, 14, 10, 4, 10, 14, 12, 6, 10, 14, 8];
    html += `<div class="guirnalda" aria-hidden="true">
      <svg viewBox="0 0 390 28" preserveAspectRatio="none"><path d="M0 4 Q 48 24 97 6 T 195 6 T 292 6 T 390 4" fill="none" stroke="currentColor" stroke-width="2"/></svg>
      <div>${altos.map((a, i) => `<span style="background:${colores[i % 4]};box-shadow:0 0 8px ${colores[i % 4]};animation-delay:${(i % 4) * 0.4}s;margin-top:${a}px"></span>`).join('')}</div>
    </div>`;
  }
  hero.insertAdjacentHTML('afterbegin', html);
}
