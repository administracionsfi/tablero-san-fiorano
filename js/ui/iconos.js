// Íconos de línea (SVG) del menú y de las tarjetas: contorno fino, extremos redondeados y grosor uniforme.
// Se dibujan con currentColor, así toman el color del texto (claros sobre el menú negro y sobre las tarjetas oscuras).
const NS = 'http://www.w3.org/2000/svg';

// Engranaje de 8 dientes, calculado para que todos los dientes queden iguales.
function engranaje() {
  const pts = [];
  for (let k = 0; k < 8; k++) {
    const c = (k * Math.PI) / 4;
    for (const [a, r] of [[-0.36, 7.1], [-0.2, 9.6], [0.2, 9.6], [0.36, 7.1]]) {
      pts.push(`${(12 + r * Math.cos(c + a)).toFixed(2)} ${(12 + r * Math.sin(c + a)).toFixed(2)}`);
    }
  }
  return `M${pts.join('L')}Z`;
}

// [etiqueta, atributos]; las rutas sin etiqueta son <path d="…">.
const FORMAS = {
  resumen: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['circle', { cx: 12, cy: 12, r: 4.2 }]],
  ventas: ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
  compras: ['M2.5 4h2.6l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6', ['circle', { cx: 9.5, cy: 19.6, r: 1.3 }], ['circle', { cx: 17, cy: 19.6, r: 1.3 }]],
  gastos: [['ellipse', { cx: 12, cy: 5.5, rx: 7, ry: 2.5 }], 'M5 5.5v4.3c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5.5', 'M5 9.8v4.3c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V9.8', 'M5 14.1v4.3c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4.3'],
  lineas: [['rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.5 }],
    ['rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.5 }]],
  bancos: ['M3 9.5l9-5 9 5', 'M4 9.5h16', 'M6.5 9.5v7', 'M10.5 9.5v7', 'M13.5 9.5v7', 'M17.5 9.5v7', 'M4 16.5h16', 'M3 20h18'],
  // Activos: planta industrial (maquinaria y equipo); distinto del engranaje de Configuración.
  activos: ['M3 20.5h18', 'M4.5 20.5V11l5 3v-3l5 3V4.5h4v16', 'M8 17.5h2', 'M12 17.5h2'],
  inventario: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
  tiempo: [['circle', { cx: 12, cy: 12, r: 9 }], 'M12 7v5l3.5 2'],
  comparar: ['M4 8h15', 'M15.5 4.5L19 8l-3.5 3.5', 'M20 16H5', 'M8.5 12.5L5 16l3.5 3.5'],
  calidad: ['M5.5 21V3.5', 'M5.5 4h12l-2.5 4.25 2.5 4.25h-12'],
  cargar: ['M12 15V4', 'M7.5 8.5L12 4l4.5 4.5', 'M4 14.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5'],
  historial: ['M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5z', 'M14 3v4.5h4.5', 'M9 12h6', 'M9 15h6', 'M9 18h3.5'],
  configuracion: [engranaje(), ['circle', { cx: 12, cy: 12, r: 3 }]],
  mas: [['circle', { cx: 5, cy: 12, r: 1.4, fill: 'currentColor' }], ['circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor' }], ['circle', { cx: 19, cy: 12, r: 1.4, fill: 'currentColor' }]],
  // Tarjetas
  barras: ['M6 19v-4', 'M12 19V10', 'M18 19V5'],
  devolucion: ['M3.5 4.5v5h5', 'M5.2 15.5A7.8 7.8 0 1 0 6.6 6.4L3.5 9.5'],
  ajuste: ['M4 7h9', 'M17 7h3', ['circle', { cx: 15, cy: 7, r: 2 }], 'M4 17h3', 'M11 17h9', ['circle', { cx: 9, cy: 17, r: 2 }]],
  cifra: ['M9.5 4L8 20', 'M16 4l-1.5 16', 'M4.5 9h15', 'M4 15h15'],
  porcentaje: ['M18.5 5.5l-13 13', ['circle', { cx: 7, cy: 7, r: 2.2 }], ['circle', { cx: 17, cy: 17, r: 2.2 }]],
  personas: [['circle', { cx: 9, cy: 8, r: 3.2 }], 'M3 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1', 'M16 4.6a3.2 3.2 0 0 1 0 6.3', 'M18 14a5 5 0 0 1 3 4.6V20'],
  alerta: ['M12 3.5l9 16H3z', 'M12 10v4', ['circle', { cx: 12, cy: 17, r: 0.6, fill: 'currentColor' }]],
  // Cabecera: Mi cuenta (persona).
  cuenta: [['circle', { cx: 12, cy: 8, r: 3.8 }], 'M4.5 20.5v-.8a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v.8'],
  // Gráficos: ampliar (cuatro esquinas hacia afuera).
  ampliar: ['M4 9V4h5', 'M15 4h5v5', 'M20 15v5h-5', 'M9 20H4v-5'],
  // Mosaico: volver de un informe ampliado (flecha a la izquierda).
  volver: ['M19 12H5', 'M11 6l-6 6 6 6'],
  // Selector de tipo de gráfica (pantalla única): torta, barras y líneas con puntos; tabla e información.
  torta: [['circle', { cx: 12, cy: 12, r: 8.5 }], 'M12 3.5V12h8.5'],
  puntos: ['M3.5 17.5l5-6 4.5 3.5 7-8', ['circle', { cx: 3.5, cy: 17.5, r: 1.4, fill: 'currentColor' }], ['circle', { cx: 8.5, cy: 11.5, r: 1.4, fill: 'currentColor' }],
    ['circle', { cx: 13, cy: 15, r: 1.4, fill: 'currentColor' }], ['circle', { cx: 20, cy: 7, r: 1.4, fill: 'currentColor' }]],
  tabla: [['rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }], 'M3.5 9.5h17', 'M3.5 14.5h17', 'M9.5 9.5v10'],
  info: [['circle', { cx: 12, cy: 12, r: 9 }], 'M12 11v5.5', ['circle', { cx: 12, cy: 7.8, r: 0.9, fill: 'currentColor' }]],
};

/** Ícono SVG decorativo (aria-hidden): el nombre accesible lo lleva el control que lo contiene. */
export function icono(nombre, { clase = 'icono', grosor = 1.8 } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': grosor,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: clase })) svg.setAttribute(k, v);
  for (const f of FORMAS[nombre] || FORMAS.cifra) {
    const [tag, attrs] = typeof f === 'string' ? ['path', { d: f }] : f;
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  }
  return svg;
}
