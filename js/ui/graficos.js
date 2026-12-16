// Gráficos (Chart.js) con tabla accesible equivalente. Colores fijos por métrica.
// Cada gráfico tiene un selector Torta / Barras / Líneas con puntos: las tres vistas usan la misma métrica, agrupación
// y datos; cambiar de vista no recalcula nada ni toca los filtros (la elección se recuerda en este navegador).
import { h, limpiar, guardarPreferencia, leerPreferencia } from '../util/dom.js';
import { monedaCorta, moneda, pct } from '../util/formato.js';
import { formatear, esMovil, abrirModal, tabla } from './componentes.js';
import { icono } from './iconos.js';
import { botonInfo } from './pantalla.js';

// Pantalla única: dentro de un informe o de la ventana «Ampliar», el gráfico ocupa el alto disponible (sin alto fijo).
const SEL_AJUSTE = '.panel-cuerpo, .modal-grande .modal-cuerpo';

// Colores de las métricas (diseño «Claro y compacto»): los mismos de las tarjetas. Ventas rojo corporativo, compras
// vino, gastos rosado, bancos vino muy oscuro, devoluciones y notas crédito carmesí.
export const COLORES = {
  ventas: '#DE2826', ventasAnt: '#F0A3A1', nc: '#A81C2E', compras: '#811826', comprasAnt: '#C9959C',
  gastos: '#E85677', gastosAnt: '#F5BCC9', activos: '#5B6770', activosAnt: '#ADB4B9', neutro: '#B5B5B5',
  ajustes: '#9A9A9A', bancos: '#3D1B1A', bancosSerie: ['#3D1B1A', '#DE2826', '#811826', '#E85677', '#6E6E6E', '#A81C2E'],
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
  // Compras (material de envase) y Gastos por finalidad. Provisional: falta validar la paleta con el método OKLab.
  'Material de envase': '#7B5CC4', 'Gastos administrativos': '#4F6BD8', 'Gastos de producción': '#E85677', 'Gastos de ventas': '#B38600',
  'Finalidad pendiente de asignación': '#6E6E6E',
  // Líneas de producto (catálogo maestro): mismo color en Resumen y en Líneas y productos.
  'Cosméticos y lubricantes': '#DE2826', 'Juguetes': '#3D1B1A', 'Testers': '#E85677', 'Productos no fabricados': '#C9A227',
  'Material de empaque y envase': '#A81C2E', 'Materia prima líquida': '#811826', 'Materia prima sólida': '#5E7C8A', 'Sin línea': '#B5B5B5',
};
const PALETA_GENERAL = ['#DE2826', '#3D1B1A', '#E85677', '#811826', '#6E6E6E', '#A81C2E', '#C9A227', '#5E7C8A', '#B5B5B5', '#551C1F'];
export const colorCategoria = (c, i) => PALETA_CATEGORIAS[c] || PALETA_GENERAL[i % PALETA_GENERAL.length];

const activos = new Set();
// Gráfico ampliado abierto (ventana «Ampliar»). Se cierra al volver a dibujar la sección: sus datos dejan de ser los vigentes.
let cerrarAmpliado = null;
export function destruirGraficos() {
  if (cerrarAmpliado) { const c = cerrarAmpliado; cerrarAmpliado = null; c(); }
  for (const c of activos) c.destroy();
  activos.clear();
}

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

// ---------------- Selector de tipo: Torta / Barras / Líneas con puntos ----------------
const TIPOS = [{ id: 'torta', nombre: 'Torta', icono: 'torta' }, { id: 'barras', nombre: 'Barras', icono: 'barras' }, { id: 'lineas', nombre: 'Líneas con puntos', corto: 'Líneas', icono: 'puntos' }];
const MAX_PORCIONES = 7; // con más elementos, la torta agrupa los menores en «Otros» (la opción maxPorciones lo cambia en un gráfico)
const COLOR_OTROS = '#B5B5B5';
const RE_TIEMPO = /^((ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\b|\d{2}\/\d{2}\/\d{4}$|\d{4}(-\d{2})?$)/i;
const CLAVE_TIPOS = 'tipos_grafico';
const claveDe = (id, titulo) => id || String(titulo || '').replace(/[\d.,$%–—-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);

// Acorta nombres largos (máximo «max» caracteres) sin que dos queden iguales: cuando coinciden al cortarlos, las
// palabras iniciales que comparten se reducen a iniciales («PUNTO DE VENTA NORTE» → «P. D. V. NORTE»).
// El nombre completo sigue en la información emergente, en la tabla y al ampliar.
export function acortarNombres(nombres, max) {
  const cortar = (t) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
  const cortos = nombres.map((n) => cortar(String(n)));
  const grupos = new Map();
  cortos.forEach((c, i) => { if (c.endsWith('…') && String(nombres[i]) !== c) grupos.set(c, [...(grupos.get(c) || []), i]); });
  for (const idx of grupos.values()) {
    if (idx.length < 2) continue;
    const palabras = idx.map((i) => String(nombres[i]).trim().split(/\s+/));
    let k = 0;
    while (palabras.every((p) => p.length > k + 1 && p[k] === palabras[0][k])) k++;
    if (!k) continue;
    const iniciales = palabras[0].slice(0, k).map((w) => `${w[0]}.`).join(' ');
    idx.forEach((i, j) => { cortos[i] = cortar(`${iniciales} ${palabras[j].slice(k).join(' ')}`); });
  }
  return cortos;
}

// Leyenda de una torta con muchas porciones (segmentos) en un cuadro pequeño: busca el nombre más largo con el que
// todas las porciones caben en la leyenda (al lado, hasta el 70 % del ancho; debajo, hasta el 60 % del alto), primero
// con el porcentaje y, si no alcanza, sin él (sigue en la información emergente y al ampliar). Mide el texto como lo
// hace Chart.js (caja de color + media letra + texto; columnas o renglones con su separación). null: no caben.
function textosLeyendaQueCaben({ nombres, pcts, tam, familia, ancho, alto, alLado, maxLargo, caja = 8, sep = 3 }) {
  const lienzo = document.createElement('canvas').getContext('2d');
  lienzo.font = `${tam}px ${familia}`;
  const renglon = tam * 1.2 + sep;
  for (const conPct of [true, false]) {
    for (let k = maxLargo; k >= 6; k--) {
      const textos = acortarNombres(nombres, k).map((t, i) => (conPct ? `${t} · ${pcts[i]}` : t));
      const anchos = textos.map((t) => caja + tam / 2 + lienzo.measureText(t).width);
      if (alLado) {
        const porColumna = Math.max(1, Math.floor(alto / renglon));
        let total = sep;
        for (let i = 0; i < anchos.length; i += porColumna) total += Math.max(...anchos.slice(i, i + porColumna)) + sep;
        if (total <= ancho * 0.7) return textos;
      } else {
        let renglones = 1, linea = 0;
        for (const w of anchos) { if (linea && linea + w + 2 * sep > ancho) { renglones++; linea = 0; } linea += w + sep; }
        if (renglones * renglon <= alto * 0.6) return textos;
      }
    }
  }
  return null;
}

// Porciones de la torta a partir de las mismas series del gráfico (no se recalcula nada):
//  - pila de varias series (por ejemplo, compras y gastos por mes): una porción por serie, con su total del período;
//  - una sola serie: una porción por etiqueta (mes, línea, canal…);
//  - varias series sin apilar: se elige la serie y se reparte por etiqueta;
//  - tortaUltimo (saldos o existencias en fechas distintas, que no se suman): reparto en la última fecha con datos.
// Devuelve { motivo } cuando la torta no es una representación válida.
export function datosTorta({ etiquetas, series, apilado = false, tipoValor = 'moneda', torta = true, motivoTorta = null, tortaUltimo = false, resto = null, maxPorciones = MAX_PORCIONES }, serieSel = 0) {
  if (torta === false) return { motivo: motivoTorta || 'La torta no aplica: este gráfico compara indicadores distintos, que no son partes de un mismo total.' };
  if (!['moneda', 'numero'].includes(tipoValor)) return { motivo: 'La torta necesita importes o cantidades que sumen un total; este gráfico muestra otro tipo de valor.' };
  const barras = series.filter((s) => s.tipo !== 'line');
  const principales = barras.length ? barras : series;
  const referencias = barras.length ? series.filter((s) => s.tipo === 'line') : [];
  const notas = [];
  if (referencias.length) notas.push(`No incluye ${referencias.map((s) => `«${s.nombre}»`).join(', ')}, que es una referencia de comparación.`);
  const colorDe = (s, i) => (Array.isArray(s.color) ? s.color[i] : s.color);
  let porciones;
  if (tortaUltimo) {
    let i = etiquetas.length - 1;
    while (i >= 0 && !principales.some((s) => typeof s.datos[i] === 'number')) i--;
    if (i < 0) return { motivo: 'No hay datos para repartir.' };
    porciones = principales.map((s) => ({ nombre: s.nombre, valor: s.datos[i], color: colorDe(s, i), ref: { i, ds: series.indexOf(s) } }));
    notas.push(`Reparto en ${etiquetas[i]}: los valores de fechas distintas no se suman.`);
  } else if (principales.length > 1 && apilado) {
    porciones = principales.map((s) => {
      const nums = s.datos.filter((v) => typeof v === 'number');
      return { nombre: s.nombre, valor: nums.length ? nums.reduce((a, v) => a + v, 0) : null, color: colorDe(s, 0), ref: { ds: series.indexOf(s) } };
    });
    notas.push('Cada porción es el total del período de una de las series.');
  } else {
    const s = principales[serieSel] || principales[0];
    // Color de cada porción: el de su categoría si lo tiene; si no, la paleta de marca sin repetir tonos.
    const usados = new Set();
    porciones = etiquetas.map((e, i) => {
      let color = Array.isArray(s.color) ? s.color[i] : PALETA_CATEGORIAS[e];
      if (!color) {
        let k = i;
        while (usados.has(PALETA_GENERAL[k % PALETA_GENERAL.length]) && k < i + PALETA_GENERAL.length) k++;
        color = PALETA_GENERAL[k % PALETA_GENERAL.length];
      }
      usados.add(color);
      return { nombre: e, valor: s.datos[i], color, ref: { i, ds: series.indexOf(s) } };
    });
    if (principales.length > 1) notas.push(`Serie: ${s.nombre}.`);
    // Ranking (los N principales): el resto entra como una porción más para que la torta represente el total completo.
    if (resto && typeof resto.valor === 'number' && resto.valor !== 0) {
      porciones.push({ nombre: resto.nombre, valor: resto.valor, color: COLOR_OTROS, ref: {}, otros: [] });
      notas.push(`«${resto.nombre}» suma los demás elementos, para que la torta muestre el total completo.`);
    }
  }
  const sinDato = porciones.filter((p) => typeof p.valor !== 'number');
  porciones = porciones.filter((p) => typeof p.valor === 'number' && p.valor !== 0);
  if (sinDato.length) notas.push(`${sinDato.length === 1 ? 'Un elemento sin datos no se incluye' : `${sinDato.length} elementos sin datos no se incluyen`} (sin datos no es cero).`);
  if (!porciones.length) return { motivo: 'No hay valores distintos de cero para repartir en una torta.' };
  const hayPos = porciones.some((p) => p.valor > 0);
  const hayNeg = porciones.some((p) => p.valor < 0);
  if (hayPos && hayNeg) return { motivo: 'La torta no aplica: hay valores positivos y negativos, que no son partes de un mismo total. Use «Barras» o «Líneas con puntos».' };
  if (hayNeg) {
    porciones = porciones.map((p) => ({ ...p, valor: -p.valor }));
    notas.push('Todos los valores son negativos: la torta muestra su magnitud (sin signo); la tabla y el detalle conservan el signo original.');
  }
  if (porciones.length > maxPorciones) {
    const orden = [...porciones].sort((a, b) => b.valor - a.valor);
    const resto = orden.slice(maxPorciones - 1);
    porciones = [...orden.slice(0, maxPorciones - 1), { nombre: `Otros (${resto.length})`, valor: resto.reduce((a, p) => a + p.valor, 0), color: COLOR_OTROS, otros: resto }];
    notas.push(`«Otros» agrupa ${resto.length} elementos menores y conserva el total; pulse esa porción o «Ver tabla» para consultarlos uno a uno.`);
  }
  const total = porciones.reduce((a, p) => a + p.valor, 0);
  return { porciones, total, signo: hayNeg ? -1 : 1, nota: notas.join(' ') };
}

// tituloVisible: false cuando la tarjeta ya lleva el mismo título (el del gráfico queda para lectores de pantalla).
// totales: escribe el total de cada columna apilada (solo en barras y en computador; en celular no cabe).
// id: clave con la que se recuerda el tipo elegido (por defecto, el título sin cifras).
// tipoInicial: 'barras' | 'lineas' | 'torta' (por defecto, barras; líneas si todas las series son líneas).
// torta / motivoTorta: torta: false cuando las categorías no son partes de un mismo total (se explica con motivoTorta).
// tortaUltimo: la torta reparte la última fecha con datos (saldos o existencias, que no se suman entre fechas).
// ejeX: nombre del eje horizontal en «Líneas con puntos» cuando las etiquetas son categorías (línea, canal…).
// Todo gráfico lleva el botón «Ampliar»: abre el mismo gráfico, con los mismos datos, en una ventana grande (pantalla
// completa en celular). ampliado y alCambiarTipo son de uso interno de esa ventana.
export function grafico(opciones) {
  const { titulo, etiquetas, series, tipoValor = 'moneda', horizontal = false, apilado = false, alto = 240, alClic = null, nota = null, etiquetasTabla = null,
    tituloVisible = true, totales = false, id = null, tipoInicial = null, torta = true, motivoTorta = null, tortaUltimo = false, ejeX = null, resto = null, serieTortaInicial = 0, maxPorciones = MAX_PORCIONES,
    ampliado = false, alCambiarTipo = null } = opciones;
  const clave = claveDe(id, titulo);
  const soloLineas = series.length > 0 && series.every((s) => s.tipo === 'line');
  const hayBarras = series.some((s) => s.tipo !== 'line');
  const temporal = etiquetas.length > 0 && etiquetas.every((e) => RE_TIEMPO.test(String(e).trim()));
  const elegido = (leerPreferencia(CLAVE_TIPOS, {}) || {})[clave];
  // Tipo por defecto (si no se ha elegido otro en este navegador): líneas para series de tiempo, torta para composición
  // (la vista la pide con tipoInicial) y barras para rankings y comparaciones. Si la torta no aplica a estos datos
  // (signos mezclados, por ejemplo), barras.
  let tipo = TIPOS.some((t) => t.id === elegido) ? elegido : tipoInicial || (soloLineas || temporal ? 'lineas' : 'barras');
  if (!TIPOS.some((t) => t.id === elegido) && tipo === 'torta' && datosTorta({ etiquetas, series, apilado, tipoValor, torta, motivoTorta, tortaUltimo, resto, maxPorciones }, serieTortaInicial).motivo) tipo = 'barras';
  // Varias series sin apilar (ni último corte): la torta reparte una serie a la vez.
  const principales = hayBarras ? series.filter((s) => s.tipo !== 'line') : series;
  // Serie que reparte la torta cuando hay varias sin apilar (p. ej. años): serieTortaInicial = la más reciente.
  let serieTorta = serieTortaInicial;

  const lienzo = h('canvas', { role: 'img' });
  const zona = h('div', { class: 'grafico-zona' }, lienzo);
  const motivoEl = h('p', { class: 'grafico-motivo', role: 'note', hidden: true });
  const notaTipo = h('p', { class: 'nota grafico-nota-tipo', hidden: true });
  const zonaTabla = h('div', { class: 'grafico-tabla', hidden: true });
  // «Tabla» reemplaza la gráfica por sus mismos datos en una tabla paginada (las filas que caben en el espacio).
  const txtBoton = h('span', { class: 'grafico-ctl-texto' }, 'Tabla');
  const boton = h('button', { type: 'button', class: 'grafico-ctl grafico-ver-tabla', 'aria-pressed': 'false', title: 'Ver los datos en tabla', 'aria-label': `Ver los datos en tabla: ${titulo}` },
    icono('tabla', { clase: 'icono grafico-ctl-icono', grosor: 2 }), txtBoton);
  const mostrarTabla = (abrir) => {
    zonaTabla.hidden = !abrir;
    zona.hidden = abrir || (tipo === 'torta' && !motivoEl.hidden);
    motivoEl.hidden = abrir || !motivoEl.textContent || tipo !== 'torta';
    boton.setAttribute('aria-pressed', String(abrir));
    boton.title = abrir ? 'Volver a la gráfica' : 'Ver los datos en tabla';
    for (const b of botones) b.setAttribute('aria-pressed', String(!abrir && b.dataset.tipo === tipo));
    if (abrir && !zonaTabla.firstChild) zonaTabla.appendChild(tablaPaginadaDeGrafico(etiquetasTabla || etiquetas, series, tipoValor, titulo));
  };
  boton.addEventListener('click', () => mostrarTabla(zonaTabla.hidden));

  const selSerie = principales.length > 1 && !apilado && !tortaUltimo && torta !== false
    ? h('label', { class: 'grafico-serie', hidden: true }, h('span', null, 'Serie de la torta: '),
      h('select', { class: 'campo campo-peq', onchange: (e) => { serieTorta = +e.target.value; dibujar(); } },
        principales.map((s, i) => h('option', { value: String(i), selected: i === serieTorta || null }, s.nombre))))
    : null;

  // Selector compacto: ícono y nombre corto (solo el ícono cuando el informe es angosto); el nombre completo queda en la
  // etiqueta accesible y en el título emergente.
  // En un cuadro angosto del mosaico se ve solo el tipo activo: pulsarlo pasa al siguiente (Torta → Barras → Líneas).
  const botones = TIPOS.map((t) => h('button', { type: 'button', class: 'grafico-tipo grafico-ctl', dataset: { tipo: t.id }, 'aria-pressed': String(t.id === tipo), title: t.nombre, 'aria-label': t.nombre,
    onclick: (e) => {
      if (!zonaTabla.hidden) mostrarTabla(false);
      const solo = botones.every((b) => b === e.currentTarget || !b.getClientRects().length);
      if (solo && t.id === tipo) { cambiar(TIPOS[(TIPOS.findIndex((x) => x.id === tipo) + 1) % TIPOS.length].id); return; }
      cambiar(t.id);
    } },
  icono(t.icono, { clase: 'icono grafico-ctl-icono', grosor: 2 }), h('span', { class: 'grafico-ctl-texto', 'aria-hidden': 'true' }, t.corto || t.nombre)));
  // Ampliar: la ventana grande reutiliza las mismas opciones (datos, clic al detalle, notas). El tipo elegido allí
  // también se aplica al gráfico de la sección.
  const ampliar = () => {
    if (cerrarAmpliado) { const c = cerrarAmpliado; cerrarAmpliado = null; c(); }
    const grande = grafico({ ...opciones, ampliado: true, tituloVisible: false, alCambiarTipo: (t) => cambiar(t) });
    const cerrar = abrirModal({ titulo, ancho: 'grande', contenido: h('div', { class: 'grafico-ampliado' }, grande) });
    cerrarAmpliado = cerrar;
  };
  const btnAmpliar = ampliado ? null : h('button', { type: 'button', class: 'grafico-ctl grafico-ampliar', title: 'Ampliar', 'aria-label': `Ampliar gráfico: ${titulo}`, onclick: ampliar },
    icono('ampliar', { clase: 'icono grafico-ctl-icono', grosor: 2 }), h('span', { class: 'grafico-ctl-texto', 'aria-hidden': 'true' }, 'Ampliar'));
  // Notas del gráfico (base de cálculo, cómo se arma la torta, eje por categorías): en el botón ⓘ, no debajo del gráfico.
  const notaEl = nota ? h('p', { class: 'nota grafico-nota' }, nota) : null;
  const btnInfo = botonInfo(titulo, () => [notaEl?.cloneNode(true), notaTipo.hidden ? null : h('p', null, notaTipo.textContent)].filter(Boolean),
    { etiqueta: 'Notas del gráfico' });
  btnInfo.classList.add('grafico-info');
  const controles = h('div', { class: 'grafico-controles' },
    h('div', { class: 'grafico-tipos', role: 'group', 'aria-label': `Tipo de gráfica: ${titulo}` }, botones), boton, btnAmpliar, btnInfo);

  const fmt = (v) => (tipoValor === 'moneda' ? monedaCorta(v) : tipoValor === 'pct' ? pct(v) : formatear(tipoValor, v));
  const fmtLargo = (v) => (tipoValor === 'moneda' ? moneda(v) : fmt(v));
  const bloque = h('figure', { class: 'grafico' },
    h('figcaption', { class: `grafico-cab${tituloVisible ? '' : ' grafico-cab-sin-titulo'}` }, h('span', { class: `grafico-titulo${tituloVisible ? '' : ' sr-only'}`, title: titulo }, titulo), controles),
    selSerie, zona, motivoEl, zonaTabla, notaTipo, notaEl);
  // Fuera de la pantalla única (por ejemplo, en una ventana de detalle normal) la nota sigue visible bajo el gráfico.
  const ajustado = () => !!bloque.closest(SEL_AJUSTE);

  // Porcentaje sobre el total en la información emergente de barras y líneas: solo con una serie sumable, sin signos mezclados.
  const unaSerie = principales.length === 1 && torta !== false && !tortaUltimo && ['moneda', 'numero'].includes(tipoValor);
  const numsUna = unaSerie ? principales[0].datos.filter((v) => typeof v === 'number') : [];
  const totalUna = numsUna.length && numsUna.every((v) => v >= 0) ? numsUna.reduce((a, v) => a + v, 0) : null;
  const conPct = (v) => (totalUna && typeof v === 'number' ? ` (${pct(v / totalUna)} del total)` : '');

  // Tamaño del cuadro del mosaico: en los pequeños, letra y marcas compactas (miniatura); en los muy pequeños, sin
  // leyenda (los nombres siguen en la información emergente, en la tabla y en la vista ampliada). null = sin medidas aún.
  const escala = () => {
    if (ampliado) return 'normal';
    const w = zona.clientWidth;
    const a = zona.clientHeight;
    if (!w || !a) return null;
    return a < 100 || w < 200 ? 'micro' : a < 170 || w < 320 ? 'mini' : 'normal';
  };
  let escalaDibujada = null;

  let ch = null;
  function cambiar(t) {
    if (t === tipo) return;
    tipo = t;
    const pref = leerPreferencia(CLAVE_TIPOS, {}) || {};
    pref[clave] = t;
    guardarPreferencia(CLAVE_TIPOS, pref);
    for (const b of botones) b.setAttribute('aria-pressed', String(b.dataset.tipo === tipo));
    if (!zonaTabla.hidden) mostrarTabla(false);
    dibujar();
    alCambiarTipo?.(t);
  }

  function dibujar() {
    if (ch) { activos.delete(ch); ch.destroy(); ch = null; }
    if (!window.Chart || !lienzo.isConnected) return;
    const movil = esMovil();
    escalaDibujada = escala();
    const esc = escalaDibujada || 'normal';
    const chico = esc !== 'normal';
    const fuenteEje = esc === 'micro' ? { ...fuente, size: 8 } : esc === 'mini' ? { ...fuente, size: 9 } : movil ? { ...fuente, size: 10 } : ampliado ? { ...fuente, size: 12 } : fuente;
    // Categorías largas (clientes, productos): se acortan en el eje; el nombre completo va en la ventana emergente y en la tabla.
    const largo = esc === 'micro' ? 10 : esc === 'mini' ? 14 : ampliado ? (movil ? 26 : 48) : movil ? 18 : 30;
    // Miniatura: pocas marcas en el eje de valores y etiquetas de categorías sin girar (se omiten las que no caben).
    const marcasValor = chico ? { maxTicksLimit: esc === 'micro' ? 3 : 4 } : {};
    const marcasCat = chico ? { maxRotation: 0, autoSkip: true, autoSkipPadding: 4 } : {};
    const conLeyenda = esc !== 'micro';
    // En miniaturas (micro) el eje de valores se omite: la forma de los datos se ve completa; las cifras, al ampliar.
    const cortosEje = new Map(acortarNombres(etiquetas, largo).map((c, i) => [String(etiquetas[i]), c]));
    const corta = function (v) { const t = String(this.getLabelForValue(v)); return cortosEje.get(t) ?? (t.length > largo ? `${t.slice(0, largo - 1)}…` : t); };
    const nombreTipo = TIPOS.find((t) => t.id === tipo).nombre.toLowerCase();
    lienzo.setAttribute('aria-label', `${titulo} (gráfico de ${nombreTipo}). Use el botón «Tabla» para consultar los datos.`);
    motivoEl.hidden = true;
    notaTipo.hidden = true;
    if (selSerie) selSerie.hidden = tipo !== 'torta';
    zona.hidden = !zonaTabla.hidden;
    const leyenda = { font: fuenteEje, boxWidth: movil || chico ? 8 : 12, padding: chico ? 4 : movil ? 6 : 10, usePointStyle: true };
    let config;

    if (tipo === 'torta') {
      const d = datosTorta({ etiquetas, series, apilado, tipoValor, torta, motivoTorta, tortaUltimo, resto, maxPorciones }, serieTorta);
      if (d.motivo) {
        motivoEl.textContent = d.motivo;
        motivoEl.hidden = !zonaTabla.hidden;
        zona.hidden = true;
        if (selSerie) selSerie.hidden = true;
        btnInfo.hidden = !nota;
        return;
      }
      if (d.nota) { notaTipo.textContent = d.nota; notaTipo.hidden = false; }
      zona.style.height = ajustado() ? "" : `${movil ? 300 : 240}px`;
      // Miniatura: nombres acortados en la leyenda (el completo, en la información emergente) y leyenda al lado si el
      // cuadro es más ancho que alto. Con muchas porciones (segmentos), en miniatura y en celular, la leyenda puede ocupar
      // hasta el 70 % del ancho (al lado) o el 60 % del alto (debajo) y los nombres se acortan lo necesario para que
      // todas quepan (textosLeyendaQueCaben).
      const muchas = d.porciones.length > 8;
      const nombres = d.porciones.map((p) => p.nombre);
      const pcts = d.porciones.map((p) => pct(p.valor / d.total));
      const alLado = chico ? zona.clientWidth > zona.clientHeight * 1.3 : !movil;
      const ajustados = muchas && (chico || movil) && conLeyenda ? textosLeyendaQueCaben({ nombres, pcts, tam: fuenteEje.size, familia: fuente.family,
        ancho: zona.clientWidth, alto: zona.clientHeight, alLado, maxLargo: chico ? largo + 4 : largo, caja: leyenda.boxWidth }) : null;
      const nombresPorcion = chico ? acortarNombres(nombres, largo + 4) : nombres;
      const textosLeyenda = ajustados || nombresPorcion.map((n, i) => `${n} · ${pcts[i]}`);
      const leyendaAncha = !muchas ? {} : alLado ? { maxWidth: Math.round(zona.clientWidth * 0.7) } : { maxHeight: Math.round(zona.clientHeight * 0.6) };
      config = {
        type: 'pie',
        data: {
          labels: textosLeyenda,
          datasets: [{ data: d.porciones.map((p) => p.valor), backgroundColor: d.porciones.map((p) => p.color), borderColor: '#FFFFFF', borderWidth: chico ? 1 : 2, hoverOffset: 4 }],
        },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          plugins: {
            legend: { display: conLeyenda, position: alLado ? 'right' : 'bottom', ...leyendaAncha, labels: { ...leyenda, usePointStyle: false, ...(muchas ? { padding: 3 } : {}) } },
            tooltip: { callbacks: { label: (c) => { const p = d.porciones[c.dataIndex]; return `${p.nombre}: ${fmtLargo(d.signo * p.valor)} (${pct(p.valor / d.total)})`; } } },
          },
          onClick: (e, el) => {
            if (!el.length) return;
            const p = d.porciones[el[0].index];
            if (p.otros) { mostrarTabla(true); return; }
            if (alClic && p.ref.i !== undefined) alClic(p.ref.i, p.ref.ds);
          },
          onHover: (e, el) => {
            const p = el.length ? d.porciones[el[0].index] : null;
            e.native.target.style.cursor = p && (p.otros || (alClic && p.ref.i !== undefined)) ? 'pointer' : 'default';
          },
        },
      };
    } else if (tipo === 'lineas') {
      zona.style.height = ajustado() ? "" : `${movil ? 240 : Math.max(220, Math.min(alto, 260))}px`;
      const notas = [];
      if (apilado && principales.length > 1) notas.push('En líneas, cada serie se muestra por separado (no apiladas).');
      if (!temporal) notas.push(`Eje horizontal por categorías (${ejeX || 'sin orden temporal'}): la línea une categorías, no indica evolución en el tiempo.`);
      if (notas.length) { notaTipo.textContent = notas.join(' '); notaTipo.hidden = false; }
      config = {
        type: 'line',
        data: {
          labels: etiquetas,
          datasets: series.map((s) => {
            const porCategoria = Array.isArray(s.color);
            const linea = porCategoria ? '#6E6E6E' : s.color;
            return {
              label: s.nombre, data: s.datos, borderColor: linea, backgroundColor: linea,
              pointBackgroundColor: porCategoria ? s.color : linea, pointBorderColor: '#FFFFFF', pointBorderWidth: 1.5,
              pointRadius: chico ? 2.5 : movil ? 3.5 : 4, pointHoverRadius: 6, borderWidth: 2, tension: 0, spanGaps: false, fill: false,
              borderDash: hayBarras && s.tipo === 'line' ? [5, 4] : undefined,
            };
          }),
        },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: series.length > 1 && conLeyenda, position: 'bottom', labels: leyenda },
            tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw === null ? 'Sin datos' : `${fmtLargo(c.raw)}${conPct(c.raw)}`}` } },
          },
          scales: {
            // Desde cero, como en barras: un eje recortado exagera las diferencias entre meses y entre series.
            y: { display: esc !== 'micro', beginAtZero: true, ticks: { font: fuenteEje, callback: (v) => fmt(v), ...marcasValor }, grid: { color: '#EEE9E7' } },
            x: {
              title: temporal || chico ? { display: false } : { display: true, text: `${ejeX || 'Categoría'} (categorías)`, font: fuenteEje, color: '#5F5F5F' },
              ticks: { font: fuenteEje, autoSkip: temporal, ...(temporal ? {} : { callback: corta }), ...(temporal ? (movil ? { maxRotation: 0, autoSkipPadding: 4 } : {}) : { maxRotation: 50 }), ...marcasCat },
              grid: { display: false },
            },
          },
        },
      };
    } else {
      // En la pantalla única y en la ventana «Ampliar», el gráfico ocupa el alto disponible.
      zona.style.height = ajustado() ? "" : `${alto}px`;
      const conTotales = totales && apilado && !horizontal && !movil && !chico;
      // Si todas las series son líneas (saldos), «Barras» las dibuja como barras; si se mezclan, la línea es la
      // referencia (por ejemplo, el mismo mes del año anterior) y se conserva como línea.
      const esLinea = (s) => !soloLineas && s.tipo === 'line';
      // En columnas apiladas, una línea blanca de 2 px separa los segmentos (ayuda a distinguir colores vecinos).
      const separacion = (s) => (apilado && !esLinea(s) ? { borderColor: '#FFFFFF', borderWidth: horizontal ? { right: 2 } : { top: 2 } } : null);
      config = {
        type: 'bar',
        plugins: conTotales ? [pluginTotales(fmt)] : [],
        data: {
          labels: etiquetas,
          datasets: series.map((s) => ({
            label: s.nombre, data: s.datos, type: esLinea(s) ? 'line' : 'bar', backgroundColor: s.color, borderColor: s.color,
            borderWidth: esLinea(s) ? 2 : 0, pointRadius: esLinea(s) ? 3 : 0, spanGaps: false, stack: s.pila,
            borderRadius: esLinea(s) ? 0 : 3, maxBarThickness: 42, order: esLinea(s) ? 0 : 1,
            ...separacion(s),
          })),
        },
        options: {
          indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, animation: false,
          layout: conTotales ? { padding: { top: 16 } } : undefined,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: series.length > 1 && conLeyenda, position: 'bottom', labels: leyenda },
            tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw === null ? 'Sin datos' : `${fmtLargo(c.raw)}${conPct(c.raw)}`}` } },
          },
          scales: {
            [horizontal ? 'x' : 'y']: { display: esc !== 'micro', stacked: apilado, ticks: { font: fuenteEje, callback: (v) => fmt(v), ...marcasValor }, grid: { color: '#EEE9E7' } },
            [horizontal ? 'y' : 'x']: { stacked: apilado, ticks: { font: fuenteEje, autoSkip: !horizontal || chico, ...(temporal ? {} : { callback: corta }), ...(movil && !horizontal ? { maxRotation: 0, autoSkipPadding: 4 } : {}), ...(horizontal ? {} : marcasCat) }, grid: { display: false } },
          },
        },
      };
    }
    if (tipo !== 'torta' && alClic) {
      // Con interacción por índice, «el» trae todas las series del mes; la serie pulsada se obtiene aparte.
      // Segundo argumento: índice de la serie bajo el puntero, o null si el clic no cayó sobre una barra o punto.
      config.options.onClick = (e, el, chart) => {
        if (!el.length) return;
        const exacto = chart.getElementsAtEventForMode(e, 'nearest', { intersect: true }, true);
        alClic(el[0].index, exacto.length ? exacto[0].datasetIndex : null);
      };
      config.options.onHover = (e, el) => { e.native.target.style.cursor = el.length ? 'pointer' : 'default'; };
    }
    btnInfo.hidden = !nota && notaTipo.hidden;
    ch = new window.Chart(lienzo, config);
    activos.add(ch);
  }

  requestAnimationFrame(dibujar);
  // Mosaico: al ampliar o reducir el cuadro (o cambiar el tamaño de la ventana) se vuelve a dibujar si pasa de miniatura
  // a tamaño normal o al revés; los demás cambios de tamaño los resuelve Chart.js por sí mismo.
  if (!ampliado && 'ResizeObserver' in window) {
    let espera = null;
    const ro = new ResizeObserver(() => {
      if (!bloque.isConnected) return;
      const e = escala();
      if (e === null || e === escalaDibujada) return;
      clearTimeout(espera);
      espera = setTimeout(() => { if (escala() !== escalaDibujada) dibujar(); }, 60);
    });
    ro.observe(zona);
  }
  // En la ventana ampliada, girar el celular o cambiar el tamaño de la ventana vuelve a ajustar el alto.
  if (ampliado) {
    let espera = null;
    const alRedimensionar = () => {
      if (!lienzo.isConnected) { window.removeEventListener('resize', alRedimensionar); return; }
      clearTimeout(espera);
      espera = setTimeout(dibujar, 150);
    };
    window.addEventListener('resize', alRedimensionar);
  }
  return bloque;
}

// Datos del gráfico en una tabla paginada, ordenable y con búsqueda (la que se ve al pulsar «Tabla»). Sin totales: los
// valores pueden ser saldos o porcentajes, que no se suman. Un dato faltante se muestra como «Sin datos», no como cero.
function tablaPaginadaDeGrafico(etiquetas, series, tipoValor, titulo) {
  const tipoCol = ['moneda', 'numero', 'pct', 'decimal'].includes(tipoValor) ? tipoValor : null;
  const filas = etiquetas.map((e, i) => Object.fromEntries([['e', e], ...series.map((s, k) => [`s${k}`, s.datos[i] ?? null])]));
  return tabla({
    columnas: [{ id: 'e', titulo: 'Período / elemento', principal: true },
      ...series.map((s, k) => ({ id: `s${k}`, titulo: s.nombre, tipo: tipoCol, total: false,
        formato: (v) => (v === null || v === undefined ? 'Sin datos' : formatear(tipoValor, v)) }))],
    filas, totales: false, buscar: filas.length > 12, porPagina: 12, leyenda: `Datos del gráfico: ${titulo}`,
  });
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
