// Gráficos (Chart.js) con tabla accesible equivalente. Colores fijos por métrica.
import { h, limpiar } from '../util/dom.js';
import { monedaCorta, moneda, pct } from '../util/formato.js';
import { formatear, esMovil } from './componentes.js';

export const COLORES = {
  ventas: '#DE2826', ventasAnt: '#F0A3A1', nc: '#E85677', compras: '#4B4B4B', comprasAnt: '#B5B5B5',
  gastos: '#4F7A94', gastosAnt: '#A9C1CF', neutro: '#B5B5B5',
  ajustes: '#9A9A9A', bancos: '#811826', bancosSerie: ['#811826', '#DE2826', '#3D1B1A', '#E85677', '#6E6E6E', '#A81C2E'],
};
// Categorías de compra: tonos bien diferenciados, en el orden de ORDEN_CATEGORIAS (es el orden de apilado).
// Validada (04/12/2026, método OKLab de la guía de visualización): las categorías vecinas en las pilas reales
// (grupo Compras y grupo Gastos) se distinguen con protanopía y deuteranopía (ΔE ≥ 8,7) y con visión normal
// (ΔE ≥ 18,5), y todas tienen contraste ≥ 3:1 sobre blanco. «Sin detalle de líneas» y «Sin clasificar» son
// neutras a propósito: no identifican qué se compró.
export const PALETA_CATEGORIAS = {
  'Mercancía': '#9E2A3B', 'Materias primas': '#D2691E', 'Material de empaque': '#2A9D8F', 'Servicios': '#4F6BD8',
  'Gastos': '#B38600', 'Costos indirectos de producción': '#E85677', 'Maquinaria y equipo': '#3B8A3E', 'Otros activos': '#7B5CC4',
  'Sin detalle de líneas': '#D9D4D2', 'Sin clasificar': '#000000',
  // Líneas de producto (catálogo maestro): mismo color en Resumen y en Líneas y productos.
  'Cosméticos y lubricantes': '#DE2826', 'Juguetes': '#3D1B1A', 'Testers': '#E85677', 'Productos no fabricados': '#C9A227',
  'Material de empaque y envase': '#A81C2E', 'Materia prima líquida': '#811826', 'Materia prima sólida': '#5E7C8A', 'Sin línea': '#B5B5B5',
};
const PALETA_GENERAL = ['#DE2826', '#3D1B1A', '#E85677', '#811826', '#6E6E6E', '#A81C2E', '#C9A227', '#5E7C8A', '#B5B5B5', '#551C1F'];
export const colorCategoria = (c, i) => PALETA_CATEGORIAS[c] || PALETA_GENERAL[i % PALETA_GENERAL.length];

const activos = new Set();
export function destruirGraficos() { for (const c of activos) c.destroy(); activos.clear(); }

const fuente = { family: "'Poppins', system-ui, sans-serif", size: 11 };

/**
 * @param {object} o
 * @param {string[]} o.etiquetas
 * @param {{nombre:string,datos:(number|null)[],color:string,tipo?:'bar'|'line',pila?:string}[]} o.series
 */
// Total de cada columna apilada, escrito sobre la barra (solo series de barras visibles; la línea del año anterior
// no se suma). Un mes sin datos no lleva total: no es cero. Si alguna cifra no cabe en el ancho de su columna,
// no se escribe ninguna, para no encimarlas (el total sigue en la información emergente y en «Ver tabla»).
function pluginTotales(fmt) {
  return {
    id: 'totalesPila',
    afterDatasetsDraw(chart) {
      const { ctx, scales: { x, y }, data } = chart;
      const barras = data.datasets.map((d, i) => i).filter((i) => (data.datasets[i].type || 'bar') === 'bar' && chart.isDatasetVisible(i));
      if (!barras.length || !data.labels.length) return;
      const columnas = data.labels.map((_, i) => {
        let suma = 0, positivas = 0, hay = false;
        for (const j of barras) {
          const v = data.datasets[j].data[i];
          if (typeof v === 'number' && Number.isFinite(v)) { suma += v; if (v > 0) positivas += v; hay = true; }
        }
        return hay ? { i, suma, tope: positivas > 0 ? positivas : suma, texto: fmt(suma) } : null;
      }).filter(Boolean);
      ctx.save();
      ctx.font = `600 10px ${fuente.family}`;
      const paso = data.labels.length > 1 ? Math.abs(x.getPixelForValue(1) - x.getPixelForValue(0)) : x.width;
      if (columnas.some((c) => ctx.measureText(c.texto).width > paso - 4)) { ctx.restore(); return; }
      // Contorno blanco: la cifra se lee aunque pase por encima la línea del año anterior.
      ctx.fillStyle = '#3A3A3A'; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      for (const c of columnas) {
        const px = x.getPixelForValue(c.i), py = y.getPixelForValue(c.tope) - 3;
        ctx.strokeText(c.texto, px, py);
        ctx.fillText(c.texto, px, py);
      }
      ctx.restore();
    },
  };
}

// tituloVisible: false cuando la tarjeta ya lleva el mismo título (el del gráfico queda para lectores de pantalla).
// totales: escribe el total de cada columna apilada (solo en computador; en celular no cabe).
export function grafico({ titulo, etiquetas, series, tipoValor = 'moneda', horizontal = false, apilado = false, alto = 280, alClic = null, nota = null, etiquetasTabla = null, tituloVisible = true, totales = false }) {
  const lienzo = h('canvas', { role: 'img', 'aria-label': `${titulo}. Use el botón «Ver tabla» para consultar los datos.` });
  const zona = h('div', { class: 'grafico-zona', style: `height:${alto}px` }, lienzo);
  const zonaTabla = h('div', { class: 'grafico-tabla', hidden: true });
  const boton = h('button', { type: 'button', class: 'btn-enlace', 'aria-expanded': 'false' }, 'Ver tabla');
  boton.addEventListener('click', () => {
    const abierto = zonaTabla.hidden;
    zonaTabla.hidden = !abierto; zona.hidden = abierto;
    boton.textContent = abierto ? 'Ver gráfico' : 'Ver tabla';
    boton.setAttribute('aria-expanded', String(abierto));
    if (abierto && !zonaTabla.firstChild) zonaTabla.appendChild(tablaDeGrafico(etiquetasTabla || etiquetas, series, tipoValor));
  });
  const fmt = (v) => (tipoValor === 'moneda' ? monedaCorta(v) : tipoValor === 'pct' ? pct(v) : formatear(tipoValor, v));
  const fmtLargo = (v) => (tipoValor === 'moneda' ? moneda(v) : fmt(v));
  const bloque = h('figure', { class: 'grafico' },
    h('figcaption', { class: `grafico-cab${tituloVisible ? '' : ' grafico-cab-sin-titulo'}` }, h('span', { class: `grafico-titulo${tituloVisible ? '' : ' sr-only'}` }, titulo), boton),
    zona, zonaTabla, nota ? h('p', { class: 'nota' }, nota) : null);

  requestAnimationFrame(() => {
    if (!window.Chart || !lienzo.isConnected) return;
    // Celular: etiquetas del eje sin rotar (se omiten las que no caben) y leyenda más compacta.
    const movil = esMovil();
    const fuenteEje = movil ? { ...fuente, size: 10 } : fuente;
    const conTotales = totales && apilado && !horizontal && !movil;
    // En columnas apiladas, una línea blanca de 2 px separa los segmentos (ayuda a distinguir colores vecinos).
    const separacion = (s) => (apilado && s.tipo !== 'line' ? { borderColor: '#FFFFFF', borderWidth: horizontal ? { right: 2 } : { top: 2 } } : null);
    const ch = new window.Chart(lienzo, {
      type: 'bar',
      plugins: conTotales ? [pluginTotales(fmt)] : [],
      data: {
        labels: etiquetas,
        datasets: series.map((s) => ({
          label: s.nombre, data: s.datos, type: s.tipo || 'bar', backgroundColor: s.color, borderColor: s.color,
          borderWidth: s.tipo === 'line' ? 2 : 0, pointRadius: s.tipo === 'line' ? 3 : 0, spanGaps: false, stack: s.pila,
          borderRadius: s.tipo === 'line' ? 0 : 3, maxBarThickness: 42, order: s.tipo === 'line' ? 0 : 1,
          ...separacion(s),
        })),
      },
      options: {
        indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, animation: false,
        layout: conTotales ? { padding: { top: 16 } } : undefined,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: series.length > 1, position: 'bottom', labels: { font: fuenteEje, boxWidth: movil ? 8 : 12, padding: movil ? 6 : 10, usePointStyle: true } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw === null ? 'Sin datos' : fmtLargo(c.raw)}` } },
        },
        scales: {
          [horizontal ? 'x' : 'y']: { stacked: apilado, ticks: { font: fuenteEje, callback: (v) => fmt(v) }, grid: { color: '#EEE9E7' } },
          [horizontal ? 'y' : 'x']: { stacked: apilado, ticks: { font: fuenteEje, autoSkip: !horizontal, ...(movil && !horizontal ? { maxRotation: 0, autoSkipPadding: 4 } : {}) }, grid: { display: false } },
        },
        // Con interacción por índice, «el» trae todas las series del mes; la serie pulsada se obtiene aparte.
        // Segundo argumento: índice de la serie bajo el puntero, o null si el clic no cayó sobre una barra o punto.
        onClick: alClic ? (e, el, chart) => {
          if (!el.length) return;
          const exacto = chart.getElementsAtEventForMode(e, 'nearest', { intersect: true }, true);
          alClic(el[0].index, exacto.length ? exacto[0].datasetIndex : null);
        } : undefined,
        onHover: alClic ? (e, el) => { e.native.target.style.cursor = el.length ? 'pointer' : 'default'; } : undefined,
      },
    });
    activos.add(ch);
  });
  return bloque;
}

export function tablaDeGrafico(etiquetas, series, tipoValor = 'moneda') {
  return h('div', { class: 'tabla-contenedor' }, h('table', { class: 'tabla' },
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Período / elemento'), series.map((s) => h('th', { scope: 'col', class: 'num' }, s.nombre)))),
    h('tbody', null, etiquetas.map((e, i) => h('tr', null, h('th', { scope: 'row' }, e),
      series.map((s) => h('td', { class: 'num', 'data-titulo': s.nombre }, s.datos[i] === null || s.datos[i] === undefined ? 'Sin datos' : formatear(tipoValor, s.datos[i]))))))));
}

export function leyendaCobertura(serie) {
  const inc = serie.filter((s) => s.cobertura === 'parcial').map((s) => s.ym);
  const sin = serie.filter((s) => s.cobertura === 'sin').map((s) => s.ym);
  const partes = [];
  if (inc.length) partes.push(`Meses incompletos: ${inc.join(', ')}.`);
  if (sin.length) partes.push(`Sin datos: ${sin.join(', ')} (no se muestran como cero).`);
  return partes.join(' ');
}

export { limpiar };
