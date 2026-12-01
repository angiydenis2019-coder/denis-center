// Tarjeta de fiestas con el logo y los datos del técnico, para mandar a los clientes
// o subir al estado de WhatsApp.  Pantalla #/tarjeta-fiestas
import { ic } from '../iconos.js';
import { negocio, cargarNegocio } from '../negocio.js';
import { esc } from '../util.js';
import { cargarLogo, renglones } from './recibo.js';

const W = 1080, H = 1350;
const TIT = "'Montserrat', 'Inter', system-ui, sans-serif", CUE = "'Inter', system-ui, sans-serif";
const SCRIPT = "'Dancing Script', 'Montserrat', cursive";

export function mensajesFiestas(anio = new Date().getMonth() === 0 ? new Date().getFullYear() : new Date().getFullYear() + 1) {
  return [
    { id: 'clasico', nombre: 'Clásico', texto: `Gracias por confiar en nosotros este año. Les deseamos una Navidad llena de paz y un feliz ${anio}.` },
    { id: 'divertido', nombre: 'Divertido', texto: `Que en estas fiestas lo único que se corte sea el pan dulce. ¡Feliz Navidad y próspero ${anio}!` },
    { id: 'corto', nombre: 'Corto', texto: `Feliz Navidad y un gran ${anio} para toda la familia.` },
  ];
}

// Fuente manuscrita para el título (si no hay señal, usa la normal)
async function cargarFuenteScript() {
  if (!document.querySelector('link[data-fuente-fiestas]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.dataset.fuenteFiestas = '1';
    l.href = 'https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&display=swap';
    document.head.appendChild(l);
  }
  try { await Promise.race([document.fonts.load("700 120px 'Dancing Script'"), new Promise((ok) => setTimeout(ok, 2500))]); } catch { /* sigue */ }
}

function estrella(x, cx, cy, r, color) {
  x.fillStyle = color; x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath(); x.fill();
}

export async function dibujarTarjeta({ negocio: n, texto }) {
  await document.fonts?.ready;
  const logo = await cargarLogo(n.logo_url);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');

  // Fondo azul noche
  const g = x.createRadialGradient(W / 2, 380, 60, W / 2, 500, 1100);
  g.addColorStop(0, '#174f94'); g.addColorStop(0.55, '#0b2e5c'); g.addColorStop(1, '#061a36');
  x.fillStyle = g; x.fillRect(0, 0, W, H);

  // Nieve
  for (let i = 0; i < 120; i++) {
    const r = 2 + (i % 4) * 1.6;
    x.globalAlpha = 0.25 + (i % 5) * 0.12; x.fillStyle = '#fff';
    x.beginPath(); x.arc((i * 137 + 31) % W, (i * 241 + 57) % H, r, 0, Math.PI * 2); x.fill();
  }
  x.globalAlpha = 1;

  // Guirnalda
  x.strokeStyle = '#3a6aa3'; x.lineWidth = 5; x.beginPath(); x.moveTo(0, 18);
  for (let i = 0; i < 4; i++) x.quadraticCurveTo(W / 4 * i + W / 8, 120, W / 4 * (i + 1), 18);
  x.stroke();
  const colores = ['#ff4d5a', '#ffd23f', '#3ddc84', '#4fc3ff'];
  for (let i = 0; i < 16; i++) {
    const px = 34 + i * ((W - 68) / 15);
    const t = ((px % (W / 4)) / (W / 4));
    const py = 18 + (1 - (2 * t - 1) ** 2) * 51 + 14;
    x.shadowColor = colores[i % 4]; x.shadowBlur = 24; x.fillStyle = colores[i % 4];
    x.beginPath(); x.ellipse(px, py, 13, 18, 0, 0, Math.PI * 2); x.fill();
  }
  x.shadowBlur = 0;

  // Arbolito
  const ax = W / 2, ay = 190;
  x.fillStyle = '#1f9d5a';
  x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax + 120, ay + 160); x.lineTo(ax + 70, ay + 160); x.lineTo(ax + 160, ay + 290);
  x.lineTo(ax - 160, ay + 290); x.lineTo(ax - 70, ay + 160); x.lineTo(ax - 120, ay + 160); x.closePath(); x.fill();
  x.fillStyle = '#27b86a'; x.globalAlpha = 0.55;
  x.beginPath(); x.moveTo(ax, ay + 60); x.lineTo(ax + 70, ay + 170); x.lineTo(ax - 70, ay + 170); x.closePath(); x.fill();
  x.globalAlpha = 1;
  x.fillStyle = '#8a5a2b'; x.fillRect(ax - 22, ay + 290, 44, 50);
  [[-50, 140, 0], [40, 210, 1], [-80, 250, 3], [95, 262, 0], [10, 110, 3], [-20, 230, 1]].forEach(([dx, dy, k]) => {
    x.fillStyle = colores[k]; x.beginPath(); x.arc(ax + dx, ay + dy, 12, 0, Math.PI * 2); x.fill();
  });
  estrella(x, ax, ay - 8, 40, '#ffd23f');

  // Título y mensaje
  x.textAlign = 'center';
  x.fillStyle = '#ffe08a';
  let tam = 140;
  do { x.font = `700 ${tam}px ${SCRIPT}`; tam -= 4; } while (x.measureText('¡Felices Fiestas!').width > W - 140 && tam > 60);
  x.fillText('¡Felices Fiestas!', W / 2, 680);
  x.fillStyle = '#e6eefa'; x.font = `500 44px ${CUE}`;
  const lineas = renglones(x, texto || '', W - 200).slice(0, 6);
  lineas.forEach((l, i) => x.fillText(l, W / 2, 790 + i * 62));

  // Pie con logo y datos
  const py = H - 230, ph = 170;
  x.fillStyle = 'rgba(255,255,255,0.1)'; x.beginPath(); x.roundRect(60, py, W - 120, ph, 36); x.fill();
  const L = 118, lx = 100, ly = py + (ph - L) / 2;
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(lx, ly, L, L, 26); x.fill();
  if (logo) {
    const e = Math.min((L - 16) / logo.width, (L - 16) / logo.height);
    x.drawImage(logo, lx + (L - logo.width * e) / 2, ly + (L - logo.height * e) / 2, logo.width * e, logo.height * e);
  } else {
    const ini = (n.nombre || 'DC').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
    x.fillStyle = '#0b2e5c'; x.font = `italic 800 46px ${TIT}`; x.fillText(ini, lx + L / 2, ly + L / 2 + 16);
  }
  x.textAlign = 'left'; x.fillStyle = '#fff';
  x.font = `800 46px ${TIT}`; x.fillText(renglones(x, n.nombre || 'DC', W - 400)[0] || '', lx + L + 34, py + 76);
  x.fillStyle = '#c9dcf3'; x.font = `500 34px ${CUE}`;
  const sub = [n.tecnico, n.telefono && `Tel. ${n.telefono}`].filter(Boolean).join(' · ');
  x.fillText(renglones(x, sub, W - 400)[0] || '', lx + L + 34, py + 126);
  return c;
}

export async function vistaTarjetaFiestas(app) {
  await cargarNegocio().catch(() => {});
  const n = negocio();
  const opciones = mensajesFiestas();
  let elegido = 'clasico';

  app.innerHTML = `
    <p class="miga"><a href="#/inicio">← Inicio</a></p>
    <h1>Tarjeta de fiestas</h1>
    <p class="sub">Sale con tu logo y tus datos. Mandásela a tus clientes o subila a tu estado de WhatsApp.</p>
    <div class="recibo-vista"><img id="img-tarjeta" alt="Tarjeta de fiestas"></div>
    <h3 style="margin:16px 0 8px">Mensaje</h3>
    <div class="chips-filtro" role="group" aria-label="Elegir mensaje" style="margin-top:0">
      ${opciones.map((o) => `<button type="button" class="chip-filtro${o.id === elegido ? ' activo' : ''}" data-msj="${o.id}">${esc(o.nombre)}</button>`).join('')}
      <button type="button" class="chip-filtro" data-msj="propio">Escribir el mío</button>
    </div>
    <textarea id="txt-propio" rows="3" maxlength="220" placeholder="Tu mensaje de fiestas" hidden></textarea>
    <div class="botones">
      <button class="btn whatsapp" id="b-comp" type="button">${ic('chat', 18)} Compartir por WhatsApp</button>
      <button class="btn secundario" id="b-desc" type="button">${ic('descargar', 18)} Descargar para mi estado</button>
    </div>
    <p class="sub" id="ayuda">Al tocar <b>Compartir</b>, elegí <b>WhatsApp</b> y después a quién mandarla (o "Mi estado").</p>`;

  const img = app.querySelector('#img-tarjeta');
  const propio = app.querySelector('#txt-propio');
  let canvas = null;
  const texto = () => (elegido === 'propio' ? propio.value.trim() : opciones.find((o) => o.id === elegido).texto);
  const redibujar = async () => { canvas = await dibujarTarjeta({ negocio: n, texto: texto() }); img.src = canvas.toDataURL('image/jpeg', 0.92); };

  app.querySelectorAll('[data-msj]').forEach((b) => b.addEventListener('click', () => {
    elegido = b.dataset.msj;
    app.querySelectorAll('[data-msj]').forEach((x) => x.classList.toggle('activo', x === b));
    propio.hidden = elegido !== 'propio';
    if (elegido === 'propio') { if (!propio.value) propio.value = opciones[0].texto; propio.focus(); }
    redibujar();
  }));
  let espera;
  propio.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(redibujar, 350); });

  await redibujar();
  cargarFuenteScript().then(redibujar);

  const archivo = async () => new File([await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92))], 'felices-fiestas.jpg', { type: 'image/jpeg' });
  const bajar = (f) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  app.querySelector('#b-comp').addEventListener('click', async () => {
    const f = await archivo();
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: '¡Felices Fiestas!' }); } catch { /* cancelado */ } }
    else { bajar(f); app.querySelector('#ayuda').textContent = 'Este navegador no permite compartir directo: la imagen se descargó. Adjuntala en WhatsApp desde la galería.'; }
  });
  app.querySelector('#b-desc').addEventListener('click', async () => bajar(await archivo()));
}
