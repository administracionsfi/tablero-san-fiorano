// Componentes reutilizables: tarjetas de indicador, tablas interactivas, modales y estados.
import { h, limpiar, nuevoId } from '../util/dom.js';
import { moneda, monedaCorta, numero, pct, fecha, mesCorto, textoVariacion, normalizarTexto, ND, esNum } from '../util/formato.js';
import { icono } from './iconos.js';

export function formatear(tipo, v) {
  switch (tipo) {
    case 'moneda': return moneda(v);
    case 'monedaCorta': return monedaCorta(v);
    case 'numero': return numero(v);
    case 'decimal': return numero(v, 2);
    case 'pct': return pct(v);
    case 'fecha': return v ? fecha(v) : '';
    case 'mes': return v ? mesCorto(v) : '';
    default: return v === null || v === undefined ? '' : String(v);
  }
}

// ---------------- Tarjeta de indicador ----------------
// Línea de variación frente al período de comparación. textoVar permite redactar casos especiales
// (por ejemplo, ajustes en negativo: «Aumentaron $ 128 M»).
// Las flechas ▲ ▼ son decorativas: el sentido se dice en palabras para los lectores de pantalla
// (salvo con textoVar, que ya lo redacta: «Aumentaron…»).
function partesVariacion(variacion, { tipo = 'moneda', textoVar = null } = {}) {
  const conTexto = variacion.abs !== null && textoVar;
  const texto = conTexto ? textoVar(variacion) : textoVariacion(variacion, tipo === 'moneda' ? monedaCorta : (v) => formatear(tipo, v));
  const sentido = variacion.abs === null || conTexto ? '' : variacion.abs > 0 ? 'Aumentó: ' : variacion.abs < 0 ? 'Disminuyó: ' : 'Sin cambio: ';
  return { texto, sentido, flecha: variacion.abs > 0 ? '▲' : variacion.abs < 0 ? '▼' : '■' };
}
// Texto de la variación para etiquetas accesibles (por ejemplo, el de un botón que la contiene).
export const textoVariacionLector = (variacion, opciones) => {
  if (!variacion) return '';
  const p = partesVariacion(variacion, opciones);
  return `${p.sentido}${p.texto}`;
};

// Color de las variaciones en todo el tablero: verde si la cifra es positiva y rojo si es negativa; sin color si es cero
// o no hay dato. Sigue solo el signo de la cifra mostrada, no un juicio: un aumento de gastos o de notas crédito también
// se ve en verde. El signo sigue escrito (+ / − y ▲ / ▼), así que no depende del color.
export const claseSigno = (v) => (!esNum(v) || v === 0 ? '' : v > 0 ? 'var-pos' : 'var-neg');

export function lineaVariacion(variacion, { tipo = 'moneda', etiquetaComparacion = '', textoVar = null, clase = 'kpi-var' } = {}) {
  if (!variacion) return null;
  const p = partesVariacion(variacion, { tipo, textoVar });
  return h('div', { class: `${clase} ${variacion.abs === null ? 'kpi-var-nd' : claseSigno(variacion.abs)}` },
    variacion.abs === null ? null : h('span', { 'aria-hidden': 'true', class: 'kpi-flecha' }, p.flecha),
    p.sentido ? h('span', { class: 'sr-only' }, p.sentido) : null,
    h('span', { class: 'var-cifra' }, p.texto),
    etiquetaComparacion ? h('span', { class: 'kpi-comp' }, ` · ${etiquetaComparacion}`) : null);
}

// ---------------- Tarjeta compacta de indicador (diseño «Claro y compacto») ----------------
// La tarjeta muestra solo un ícono, el nombre y la cifra principal. Al pulsarla:
//  - si tiene detalle (alClic), se abre el detalle de registros con una ficha arriba (cifra completa, variación,
//    período y cómo se calcula);
//  - si no lo tiene, se abre la ficha sola.
// Al pasar el cursor, el título emergente muestra la cifra completa y la variación. Un dato no disponible se muestra
// con un guion «—» (nunca como cero) y su motivo queda en la ficha y en la etiqueta accesible.
const ICONO_COLOR = { ventas: 'barras', compras: 'compras', gastos: 'gastos', activos: 'activos', bancos: 'bancos', nc: 'devolucion', ajustes: 'ajuste', inventario: 'inventario', alerta: 'alerta' };
const ICONO_TIPO = { numero: 'cifra', pct: 'porcentaje', decimal: 'cifra', moneda: 'barras' };

// Ficha pendiente: la toma abrirDetalle (main.js) cuando la tarjeta abre un detalle de registros en el mismo clic.
let fichaPendiente = null;
export function tomarFicha() { const f = fichaPendiente; fichaPendiente = null; return f; }

function fichaKpi({ titulo, principal, completo, nd, motivo, sub, variacion, etiquetaComparacion, textoVar, tipo, ayuda, color }) {
  return h('div', { class: `ficha-kpi ficha-${color}` },
    h('div', { class: 'ficha-cifra' },
      h('span', { class: 'ficha-titulo' }, titulo),
      h('strong', { class: nd ? 'kpi-nd' : null }, nd ? ND : (completo || principal)),
      completo && completo !== principal ? h('span', { class: 'ficha-corta' }, `(${principal})`) : null),
    nd && motivo ? h('p', { class: 'ficha-motivo' }, motivo) : null,
    lineaVariacion(variacion, { tipo, etiquetaComparacion, textoVar, clase: 'ficha-var' }),
    sub ? h('p', { class: 'ficha-sub' }, sub) : null,
    ayuda ? h('p', { class: 'ficha-ayuda' }, h('strong', null, 'Cómo se calcula: '), ayuda) : null);
}

// navegar / destino: la tarjeta es un acceso a otra sección (resumen ejecutivo): al pulsarla se abre esa sección; su
// ficha (cifra completa, variación, período y fórmula) queda disponible con tarjeta.ficha() (botón ⓘ del resumen).
export function kpi({ titulo, valor, tipo = 'moneda', motivo, sub, variacion, etiquetaComparacion, textoVar = null, color = 'neutro', alClic, ayuda, compacto = true, icono: nombreIcono = null, marca = null, navegar = null, destino = '' }) {
  const nd = !esNum(valor);
  const principal = nd ? '—' : (tipo === 'moneda' && compacto ? monedaCorta(valor) : formatear(tipo, valor));
  // Cifra completa en pesos (en la ficha y en el título emergente).
  const completo = !nd && tipo === 'moneda' ? moneda(valor) : null;
  const datosFicha = { titulo, principal, completo, nd, motivo, sub, variacion, etiquetaComparacion, textoVar, tipo, ayuda, color };
  const varLector = variacion && variacion.abs !== null ? textoVariacionLector(variacion, { tipo, textoVar }) : '';
  const conDetalle = alClic && !nd;
  if (navegar) {
    const emergenteNav = [nd ? `No disponible${motivo ? `: ${motivo}` : ''}` : (completo || principal),
      varLector ? `${varLector}${etiquetaComparacion ? ` · ${etiquetaComparacion}` : ''}` : '', `Pulse para abrir ${destino}`].filter(Boolean).join('\n');
    const b = h('button', {
      type: 'button', class: `kpi kpi-${color} kpi-acceso${nd ? ' kpi-sin-dato' : ''}`, onclick: navegar, title: emergenteNav,
      'aria-label': `${titulo}: ${nd ? `no disponible${motivo ? ` (${motivo})` : ''}` : (completo || principal)}.${varLector ? ` ${varLector}.` : ''} Abrir ${destino}`,
    },
    h('span', { class: 'kpi-cab', 'aria-hidden': 'true' }, icono(nombreIcono || ICONO_COLOR[color] || ICONO_TIPO[tipo] || 'cifra', { clase: 'kpi-icono' }), h('span', { class: 'kpi-titulo' }, titulo)),
    h('strong', { class: 'kpi-valor', 'aria-hidden': 'true' }, principal),
    marca ? h('span', { class: 'kpi-marca', 'aria-hidden': 'true' }, marca) : null);
    b.ficha = () => fichaKpi(datosFicha);
    b.titulo = titulo;
    // Detalle que compone la cifra (documentos), con su ficha arriba: se abre desde la información del resumen.
    b.verDetalle = conDetalle ? () => { fichaPendiente = fichaKpi(datosFicha); try { alClic(); } finally { fichaPendiente = null; } } : null;
    return b;
  }
  const clic = () => {
    if (conDetalle) {
      fichaPendiente = fichaKpi(datosFicha);
      try { alClic(); } finally { fichaPendiente = null; }
    } else {
      abrirModal({ titulo, ancho: 'peq', contenido: fichaKpi(datosFicha) });
    }
  };
  const emergente = [nd ? `No disponible${motivo ? `: ${motivo}` : ''}` : (completo || principal),
    varLector ? `${varLector}${etiquetaComparacion ? ` · ${etiquetaComparacion}` : ''}` : '',
    conDetalle ? 'Pulse para ver el detalle' : 'Pulse para ver cómo se calcula'].filter(Boolean).join('\n');
  return h('button', {
    type: 'button', class: `kpi kpi-${color}${nd ? ' kpi-sin-dato' : ''}`, onclick: clic, title: emergente,
    'aria-label': `${titulo}: ${nd ? `no disponible${motivo ? ` (${motivo})` : ''}` : (completo || principal)}.${varLector ? ` ${varLector}.` : ''} ${conDetalle ? 'Ver detalle' : 'Ver cómo se calcula'}`,
  },
  h('span', { class: 'kpi-cab', 'aria-hidden': 'true' }, icono(nombreIcono || ICONO_COLOR[color] || ICONO_TIPO[tipo] || 'cifra', { clase: 'kpi-icono' }), h('span', { class: 'kpi-titulo' }, titulo)),
  h('strong', { class: 'kpi-valor', 'aria-hidden': 'true' }, principal),
  marca ? h('span', { class: 'kpi-marca', 'aria-hidden': 'true' }, marca) : null);
}

// Indicador principal de una sección con su desglose: la cifra principal y cada parte del desglose son tarjetas
// compactas en la misma fila (devuelve una lista de tarjetas).
export function kpiPrincipal({ titulo, valor, variacion, textoVar = null, ayuda, alClic, color = 'neutro', desglose = [], icono: nombreIcono = null }) {
  return [
    kpi({ titulo, valor, variacion, textoVar, ayuda, alClic, color, icono: nombreIcono }),
    ...desglose.map((d) => kpi({ titulo: d.titulo, valor: d.valor, variacion: d.variacion, textoVar: d.textoVar, alClic: d.alClic, color: d.color || 'neutro',
      icono: d.icono || null, sub: d.nota || null, ayuda: d.ayuda || null })),
  ];
}

// Título de zona: «Resumen anual», «Detalle filtrado», etc.
export function zonaTitulo(titulo, nota) {
  return h('h2', { class: 'zona-titulo' }, titulo, nota ? h('span', { class: 'zona-nota' }, ` · ${nota}`) : null);
}

// Desplaza la página hasta una sección y le pasa el foco (para teclado y lectores de pantalla).
export function irASeccion(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const suave = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' });
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

// Índice fijo de las secciones de una vista larga; resalta la sección que se está leyendo.
export function indiceSecciones(items) {
  const botones = new Map();
  const nav = h('nav', { class: 'indice-secciones', 'aria-label': 'Secciones de esta página' },
    h('ul', null, items.map((it) => {
      const b = h('button', { type: 'button', class: 'indice-enlace', onclick: () => irASeccion(it.id) }, it.nombre);
      botones.set(it.id, b);
      return h('li', null, b);
    })));
  requestAnimationFrame(() => {
    // Su altura (variable --alto-indice en la vista) ubica debajo los encabezados fijos de las tablas.
    if (nav.parentElement && 'ResizeObserver' in window) {
      const vista = nav.parentElement;
      const ro = new ResizeObserver(() => {
        if (!nav.isConnected) { ro.disconnect(); return; }
        vista.style.setProperty('--alto-indice', `${nav.offsetHeight}px`);
      });
      ro.observe(nav);
    }
    const secciones = items.map((it) => document.getElementById(it.id)).filter(Boolean);
    if (!secciones.length || !('IntersectionObserver' in window)) return;
    const obs = new IntersectionObserver((entradas) => {
      if (!nav.isConnected) { obs.disconnect(); return; }
      const visible = entradas.filter((e) => e.isIntersecting).map((e) => e.target.id)[0];
      if (!visible) return;
      for (const [id, b] of botones) {
        if (id === visible) {
          b.setAttribute('aria-current', 'true');
          // En celular el índice se desplaza en horizontal: se centra el botón activo sin mover la página.
          const ul = nav.firstChild;
          if (ul.scrollWidth > ul.clientWidth) ul.scrollLeft = b.parentElement.offsetLeft - (ul.clientWidth - b.offsetWidth) / 2;
        } else b.removeAttribute('aria-current');
      }
    }, { rootMargin: '-25% 0px -70% 0px' });
    secciones.forEach((s) => obs.observe(s));
  });
  return nav;
}

export function tarjeta(titulo, ...contenido) {
  const opciones = contenido[0] && contenido[0].__opciones ? contenido.shift() : {};
  // corto: nombre de la pestaña del informe (pantalla única); ranura: columna del resumen ejecutivo (1 o 2).
  const datos = Object.fromEntries(Object.entries({ corto: opciones.corto, ranura: opciones.ranura }).filter(([, v]) => v));
  const sec = h('section', { class: `tarjeta ${opciones.clase || ''}`, id: opciones.id || null, dataset: datos },
    titulo ? h('div', { class: 'tarjeta-cab' }, h('h2', null, titulo), opciones.acciones || null) : null,
    opciones.nota ? h('p', { class: 'nota' }, opciones.nota) : null,
    ...contenido);
  // Con un solo gráfico, su selector Torta / Barras / Líneas con puntos va en el encabezado, junto al título.
  const graficos = titulo ? sec.querySelectorAll('.grafico') : [];
  if (graficos.length === 1) {
    const controles = graficos[0].querySelector('.grafico-controles');
    if (controles) { sec.classList.add('tarjeta-grafico'); sec.querySelector('.tarjeta-cab').appendChild(controles); }
  }
  return sec;
}
export const opc = (o) => ({ __opciones: true, ...o });

export function vacio(texto, detalle) {
  return h('div', { class: 'estado-vacio', role: 'note' }, h('div', { class: 'estado-icono', 'aria-hidden': 'true' }, '∅'), h('p', null, texto), detalle ? h('p', { class: 'nota' }, detalle) : null);
}
export function avisoCaja(texto, tipo = 'info') {
  return h('div', { class: `caja caja-${tipo}`, role: tipo === 'error' ? 'alert' : 'note' }, texto);
}

// Celular: mismo corte que el CSS (≤ 860 px).
export const MQ_MOVIL = '(max-width: 860px)';
export const esMovil = () => !!window.matchMedia?.(MQ_MOVIL).matches;

// Aviso con su conclusión siempre visible y la explicación al desplegar (evita bloques largos sobre las cifras).
export function avisoPlegable(resumen, explicacion, tipo = 'aviso') {
  return h('details', { class: `caja caja-${tipo} caja-plegable`, role: 'note' }, h('summary', null, resumen), h('p', null, explicacion));
}

// Nota con su primera frase siempre visible; el resto se pliega en celular y queda abierto en escritorio.
export function notaPlegable(resumen, ...detalle) {
  return h('details', { class: 'nota nota-plegable', open: !esMovil() }, h('summary', null, resumen), h('p', null, ...detalle));
}
export function cargando(texto = 'Cargando…') {
  return h('div', { class: 'estado-cargando', role: 'status' }, h('div', { class: 'girador', 'aria-hidden': 'true' }), h('p', null, texto));
}

// ---------------- Tabla interactiva ----------------
// Descarga por defecto de las tablas de los informes: main.js la fija con el contexto (filtros, período, cortes, usuario).
let descargaPorDefecto = null;
export const fijarDescargaTablas = (fn) => { descargaPorDefecto = fn; };
const sinValor = (v) => v === null || v === undefined || v === '';

// ocultarVacias: quita las columnas sin ningún valor en las filas recibidas y lo informa debajo de la tabla,
// para que «no disponible» no se confunda con cero ni ocupe espacio. La descarga conserva todas las columnas.
// alDescargar(filasVisibles, { busqueda }): agrega «Descargar Excel» con las mismas filas (y búsqueda) que muestra la tabla.
// Sin alDescargar, la tabla usa la descarga por defecto (fijarDescargaTablas, en main.js): mismas filas, orden, búsqueda y
// totales, más la hoja de información (filtros, período, cortes). descargable: false la quita (vistas previas de carga).
// alFiltrar(filasVisibles): se llama cada vez que cambia el conjunto filtrado (por ejemplo, para un resumen externo).
// resumenMovil: en celular muestra solo las primeras N filas (tras búsqueda y orden) y un botón «Ver los … registros»
// que abre la tabla completa en una ventana; los totales siguen calculándose sobre todas las filas.
// Columnas, en celular (cada fila es una tarjeta): principal = título de la tarjeta; destacada = valor resaltado;
// movil: false = no se muestra en la tarjeta (sigue en escritorio y en la descarga).
// barra: true = barra horizontal junto a la cifra, proporcional al mayor valor de la columna (solo visual: la cifra
// sigue escrita y la descarga no cambia). insignia: 'abc' = el valor se muestra como insignia (clase A, B o C).
// Filas con alClic: la celda principal (o la primera de texto) lleva un botón, para teclado y lectores de pantalla;
// etiquetaFila(fila) da su nombre accesible («Ver documentos de …»).
// signo: true = la celda (y su total) se colorea por el signo de su valor (verde positivo, rojo negativo), para columnas
// de variación; también admite una función (valor, fila) que devuelve la cifra cuyo signo se usa, o null para no colorear.
const NUMERICAS = ['moneda', 'numero', 'pct', 'decimal'];
const claseCelda = (c) => [NUMERICAS.includes(c.tipo) ? 'num' : '', c.clase || '', c.principal ? 'td-principal' : '',
  c.destacada ? 'td-destacada' : '', c.movil === false ? 'td-sin-movil' : ''].filter(Boolean).join(' ');
const textoOrden = (c, dir) => (c.tipo === 'fecha' ? (dir === 'desc' ? 'más reciente primero' : 'más antigua primero')
  : NUMERICAS.includes(c.tipo) ? (dir === 'desc' ? 'de mayor a menor' : 'de menor a mayor') : (dir === 'asc' ? 'A → Z' : 'Z → A'));

// Tabla ajustada (pantalla única): dentro de un informe del escenario o de una ventana grande, la tabla ocupa el alto
// disponible y muestra tantas filas por página como caben (se recalcula al cambiar el tamaño). Si sus columnas no caben
// a lo ancho, se muestran por grupos («Columnas 1 de 3»), conservando siempre la columna principal: no hay
// desplazamiento horizontal. Los textos largos se acortan con «…» y el texto completo queda en el título emergente,
// en el registro de origen y en la descarga.
const SEL_AJUSTE = '.panel-cuerpo, .modal-grande .modal-cuerpo';

export function tabla(opciones) {
  const { columnas, filas, porPagina = 15, buscar = true, ordenInicial = null, alClic = null, totales = true, vacioTexto = 'Sin registros para los filtros seleccionados.',
    leyenda = '', acciones = null, ocultarVacias = false, alDescargar = null, alFiltrar = null, resumenMovil = 0, busquedaInicial = '', etiquetaFila = null,
    descargable = true } = opciones;
  const estado = { q: normalizarTexto(busquedaInicial), orden: ordenInicial, pagina: 0 };
  // Ajuste al espacio: filas por página y grupo de columnas visibles.
  const ajuste = { activo: false, filas: porPagina, grupo: 0, grupos: null, ancho: 0, alto: 0 };
  // Si otra página (u otro número de filas) trae textos más anchos y la tabla ya no cabe, los grupos de columnas se
  // vuelven a armar (como máximo dos veces seguidas por tamaño, para no repetir sin fin si ni el grupo mínimo cabe).
  let midiendoCols = false;
  let esperaReagrupar = null;
  let reagrupes = 0;
  let claveReagrupe = '';
  const tamPagina = () => (ajuste.activo ? ajuste.filas : porPagina);
  const todas = columnas.map((c) => ({ total: ['moneda', 'numero'].includes(c.tipo), ...c, val: c.valor || ((f) => f[c.id]) }));
  const ocultas = ocultarVacias && filas.length ? todas.filter((c) => filas.every((f) => sinValor(c.val(f)))) : [];
  const cols = todas.filter((c) => !ocultas.includes(c));
  let colsVis = cols;
  if (estado.orden && !cols.some((c) => c.id === estado.orden.id)) estado.orden = null;
  const contenedor = h('div', { class: 'tabla-bloque' });
  const idTabla = nuevoId('tabla');
  const textoCols = cols.filter((c) => !NUMERICAS.includes(c.tipo));
  const indice = filas.map((f) => normalizarTexto(textoCols.map((c) => c.val(f)).join(' ')));
  const mq = resumenMovil > 0 && window.matchMedia ? window.matchMedia(MQ_MOVIL) : null;
  // Escala de las barras: el mayor valor de la columna en todas las filas (no cambia al paginar ni al buscar).
  const maxBarra = new Map(cols.filter((c) => c.barra).map((c) => [c.id, filas.reduce((m, f) => {
    const v = Number(c.val(f)); return Number.isFinite(v) && v > m ? v : m;
  }, 0)]));
  const colAccion = alClic ? (cols.find((c) => c.principal) || cols.find((c) => !NUMERICAS.includes(c.tipo) && c.tipo !== 'fecha') || cols[0]) : null;
  const celda = (c, f) => {
    const v = c.val(f);
    let contenido = c.formato ? c.formato(v, f) : formatear(c.tipo, v);
    if (c.insignia && !sinValor(v)) contenido = h('span', { class: `insignia insignia-${c.insignia} insignia-${c.insignia}-${v}` }, contenido);
    const max = maxBarra.get(c.id);
    if (c.barra && max > 0 && esNum(v) && v > 0) {
      contenido = h('span', { class: 'celda-barra' },
        h('span', { class: 'barra-pista', 'aria-hidden': 'true' }, h('span', { class: 'barra-relleno', style: `width:${Math.max(2, (v / max) * 100).toFixed(1)}%` })),
        h('span', { class: 'barra-cifra' }, contenido));
    }
    const texto = (typeof contenido === 'string' ? contenido : contenido?.textContent || '').trim();
    if (c === colAccion) {
      // Sin manejador propio: el clic (o Intro y Espacio) sube a la fila, que abre el detalle una sola vez.
      contenido = h('button', { type: 'button', class: 'celda-accion', 'aria-label': etiquetaFila ? etiquetaFila(f) : (texto ? `Ver detalle: ${texto}` : 'Ver detalle') }, contenido);
    } else if (typeof contenido === 'string' && !NUMERICAS.includes(c.tipo)) {
      contenido = h('span', { class: 'celda-txt' }, contenido);
    }
    const signo = c.signo === true ? Number(v) : typeof c.signo === 'function' ? c.signo(v, f) : null;
    // Texto completo en el título emergente (la tabla ajustada acorta los textos largos).
    return h('td', { class: [claseCelda(c), sinValor(v) ? '' : claseSigno(signo)].filter(Boolean).join(' '), 'data-titulo': c.titulo, title: texto.length > 24 ? texto : null }, contenido);
  };

  const barra = h('div', { class: 'tabla-barra' });
  let entrada = null;
  if (buscar) {
    entrada = h('input', { type: 'search', class: 'tabla-buscar', placeholder: 'Buscar…', 'aria-label': 'Buscar en la tabla', 'aria-controls': idTabla, value: busquedaInicial || null });
    entrada.addEventListener('input', () => { estado.q = normalizarTexto(entrada.value); estado.pagina = 0; pintar(); });
    barra.appendChild(entrada);
  }
  // En celular los encabezados (que ordenan en escritorio) no se ven: el orden se elige en este selector.
  let selOrden = null;
  if (filas.length > 1) {
    const ordenables = cols.filter((c) => c.movil !== false);
    selOrden = h('select', { class: 'campo tabla-orden-sel', 'aria-label': `Ordenar ${leyenda ? `«${leyenda}»` : 'la tabla'}`,
      onchange: (e) => {
        const [id, dir] = e.target.value.split('|');
        estado.orden = id ? { id, dir } : null; estado.pagina = 0; pintar();
      } },
    ordenInicial ? null : h('option', { value: '' }, 'Orden inicial'),
    ordenables.flatMap((c) => (NUMERICAS.includes(c.tipo) || c.tipo === 'fecha' ? ['desc', 'asc'] : ['asc', 'desc'])
      .map((dir) => h('option', { value: `${c.id}|${dir}` }, `${c.titulo}: ${textoOrden(c, dir)}`))));
    barra.appendChild(h('label', { class: 'tabla-orden' }, h('span', { class: 'tabla-orden-etq', 'aria-hidden': 'true' }, 'Ordenar'), selOrden));
  }
  const conteo = h('span', { class: 'tabla-conteo', 'aria-live': 'polite' });
  barra.appendChild(conteo);
  // Grupos de columnas (cuando no caben a lo ancho).
  const txtCols = h('span', { class: 'tabla-cols-texto' });
  const colAnt = h('button', { type: 'button', class: 'btn-icono btn-cols', 'aria-label': 'Columnas anteriores', onclick: () => cambiarGrupo(-1) }, '‹');
  const colSig = h('button', { type: 'button', class: 'btn-icono btn-cols', 'aria-label': 'Columnas siguientes', onclick: () => cambiarGrupo(1) }, '›');
  const colPag = h('span', { class: 'tabla-cols', role: 'group', 'aria-label': 'Grupos de columnas', hidden: true }, colAnt, txtCols, colSig);
  barra.appendChild(colPag);
  function cambiarGrupo(d) {
    if (!ajuste.grupos) return;
    ajuste.grupo = Math.max(0, Math.min(ajuste.grupos.length - 1, ajuste.grupo + d));
    colsVis = ajuste.grupos[ajuste.grupo];
    pintar();
    ajustarFilas();
  }
  // Descarga propia de la vista o, si no tiene, la descarga por defecto (marcada: si el informe ya trae su propio botón
  // «Descargar Excel», pantalla.js quita esta para no repetirlo).
  const auto = !alDescargar && descargable && !!descargaPorDefecto;
  const descargar = alDescargar || (auto ? (visibles, extra) => descargaPorDefecto({ columnas, filas: visibles, leyenda, ...extra }) : null);
  const botonDescarga = descargar ? h('button', { type: 'button', class: `btn btn-sec btn-peq${auto ? ' tabla-descarga-auto' : ''}`, disabled: !filas.length,
    onclick: (e) => descargar(filtradas().map((i) => filas[i]), { busqueda: entrada?.value.trim() || '', boton: e.currentTarget }) }, 'Descargar Excel') : null;
  if (acciones || botonDescarga) barra.appendChild(h('div', { class: 'tabla-acciones' }, acciones, botonDescarga));
  contenedor.appendChild(barra);
  const envoltura = h('div', { class: 'tabla-contenedor', tabindex: '0', role: 'region', 'aria-label': leyenda || 'Tabla de datos' });
  contenedor.appendChild(envoltura);
  const pie = h('div', { class: 'tabla-pie' });
  contenedor.appendChild(pie);

  function filtradas() {
    let idx = filas.map((_, i) => i);
    if (estado.q) idx = idx.filter((i) => indice[i].includes(estado.q));
    if (estado.orden) {
      const c = cols.find((x) => x.id === estado.orden.id);
      const dir = estado.orden.dir === 'asc' ? 1 : -1;
      idx.sort((a, b) => {
        const va = c.val(filas[a]); const vb = c.val(filas[b]);
        if (va === vb) return 0;
        if (va === null || va === undefined || va === '') return 1;
        if (vb === null || vb === undefined || vb === '') return -1;
        return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es', { numeric: true })) * dir;
      });
    }
    return idx;
  }

  function pintar() {
    const idx = filtradas();
    const pp = tamPagina();
    const resumido = !ajuste.activo && !!mq?.matches && idx.length > resumenMovil;
    const paginas = resumido ? 1 : Math.max(1, Math.ceil(idx.length / pp));
    if (estado.pagina >= paginas) estado.pagina = paginas - 1;
    const vista = resumido ? idx.slice(0, resumenMovil) : idx.slice(estado.pagina * pp, (estado.pagina + 1) * pp);
    const cols = colsVis;
    if (ajuste.grupos) {
      colPag.hidden = false;
      txtCols.textContent = `Columnas ${ajuste.grupo + 1} de ${ajuste.grupos.length}`;
      colAnt.disabled = ajuste.grupo === 0;
      colSig.disabled = ajuste.grupo >= ajuste.grupos.length - 1;
    } else colPag.hidden = true;
    const n = idx.length.toLocaleString('es-CO');
    conteo.textContent = resumido ? `${resumenMovil} de ${n} registros` : `${n} registro${idx.length === 1 ? '' : 's'}`;
    if (selOrden) selOrden.value = estado.orden ? `${estado.orden.id}|${estado.orden.dir}` : '';
    alFiltrar?.(idx.map((i) => filas[i]));
    const thead = h('thead', null, h('tr', null, cols.map((c) => {
      const activo = estado.orden?.id === c.id;
      const sort = activo ? (estado.orden.dir === 'asc' ? 'ascending' : 'descending') : 'none';
      return h('th', { scope: 'col', 'aria-sort': sort, class: `${['moneda', 'numero', 'pct', 'decimal'].includes(c.tipo) ? 'num' : ''} ${c.clase || ''}` },
        h('button', { type: 'button', class: 'th-orden', onclick: () => {
          estado.orden = activo && estado.orden.dir === 'desc' ? { id: c.id, dir: 'asc' } : { id: c.id, dir: activo ? 'desc' : (['moneda', 'numero', 'pct', 'decimal'].includes(c.tipo) ? 'desc' : 'asc') };
          pintar();
        } }, c.titulo, h('span', { class: 'th-flecha', 'aria-hidden': 'true' }, activo ? (estado.orden.dir === 'asc' ? ' ↑' : ' ↓') : '')));
    })));
    const tbody = h('tbody', null, vista.map((i) => {
      const f = filas[i];
      // La fila entera responde al clic; con teclado se llega por el botón de su celda principal.
      return h('tr', alClic ? { class: 'fila-clic', onclick: () => alClic(f) } : null, cols.map((c) => celda(c, f)));
    }));
    let tfoot = null;
    if (totales && idx.length && cols.some((c) => c.total)) {
      // Los totales usan todas las filas filtradas, también cuando el celular muestra solo las primeras.
      tfoot = h('tfoot', null, h('tr', null, cols.map((c, j) => {
        if (j === 0) return h('th', { scope: 'row' }, `${estado.q ? 'Total filtrado' : 'Total'}${resumido ? ` (${n} registros)` : ''}`);
        if (!c.total) return h('td', null, '');
        // Si ninguna fila tiene dato, el total no es cero: no está disponible.
        const nums = idx.map((i) => c.val(filas[i])).filter((v) => !sinValor(v) && Number.isFinite(Number(v))).map(Number);
        const clase = `${claseCelda(c).replace(/\btd-principal\b/, '')}`;
        if (!nums.length) return h('td', { class: `${clase} nd`, 'data-titulo': c.titulo }, ND);
        const s = nums.reduce((a, v) => a + v, 0);
        return h('td', { class: `${clase}${c.signo === true && claseSigno(s) ? ` ${claseSigno(s)}` : ''}`, 'data-titulo': c.titulo }, formatear(c.tipo, s));
      })));
    }
    limpiar(envoltura);
    if (!idx.length) envoltura.appendChild(vacio(filas.length ? 'Ningún registro coincide con la búsqueda.' : vacioTexto));
    else envoltura.appendChild(h('table', { id: idTabla, class: 'tabla' }, leyenda ? h('caption', { class: 'sr-only' }, leyenda) : null, thead, tbody, tfoot));
    limpiar(pie);
    if (resumido) {
      // La tabla completa (con la misma búsqueda y orden) se abre en una ventana con paginación.
      pie.append(h('button', { type: 'button', class: 'btn btn-sec btn-ancho', onclick: () => abrirModal({ titulo: leyenda || 'Registros', ancho: 'grande',
        // «acciones» son nodos de esta tabla: no se trasladan a la ventana (las tablas resumidas no las usan).
        contenido: tabla({ ...opciones, acciones: null, resumenMovil: 0, ordenInicial: estado.orden, busquedaInicial: entrada?.value || '' }) }) },
      `Ver los ${n} registros`));
    } else if (paginas > 1) {
      const desde = estado.pagina * pp + 1;
      const hasta = Math.min(idx.length, (estado.pagina + 1) * pp);
      // En los cuadros del mosaico se ven solo las flechas (el nombre sigue en la etiqueta accesible).
      pie.append(
        h('button', { type: 'button', class: 'btn btn-sec btn-peq btn-pag', 'aria-label': 'Página anterior', disabled: estado.pagina === 0, onclick: () => { estado.pagina--; pintar(); } },
          h('span', { 'aria-hidden': 'true' }, '←'), h('span', { class: 'pag-txt', 'aria-hidden': 'true' }, ' Anterior')),
        h('span', { class: 'tabla-pag' }, `Página ${estado.pagina + 1} de ${paginas}`, h('span', { class: 'tabla-pag-rango' }, ` · ${desde.toLocaleString('es-CO')}–${hasta.toLocaleString('es-CO')}`)),
        h('button', { type: 'button', class: 'btn btn-sec btn-peq btn-pag', 'aria-label': 'Página siguiente', disabled: estado.pagina >= paginas - 1, onclick: () => { estado.pagina++; pintar(); } },
          h('span', { class: 'pag-txt', 'aria-hidden': 'true' }, 'Siguiente '), h('span', { 'aria-hidden': 'true' }, '→')));
    }
    // Otra página u otro orden pueden cambiar el ancho de la tabla (ajustarAncho se define antes de la primera llamada).
    if (envoltura.isConnected && !ajuste.activo) ajustarAncho();
    // Otra página, búsqueda, orden o número de filas: se permiten otra vez los reagrupes.
    const claveVista = `${estado.pagina}|${estado.q}|${estado.orden?.id || ''}${estado.orden?.dir || ''}|${ajuste.filas}`;
    if (claveVista !== claveReagrupe) { claveReagrupe = claveVista; reagrupes = 0; }
    if (envoltura.isConnected && ajuste.activo && !midiendoCols && reagrupes < 2) {
      const t = envoltura.querySelector('table');
      if (t && t.offsetWidth > envoltura.clientWidth + 1) {
        cancelAnimationFrame(esperaReagrupar);
        esperaReagrupar = requestAnimationFrame(() => { reagrupes++; ajuste.ancho = 0; medir(); });
      }
    }
  }

  // ---- Ajuste al espacio disponible (tabla dentro de un informe o de una ventana grande)
  // Columnas: se mide el ancho natural de cada una (con todas a la vista) y se arman grupos que caben, empezando cada
  // grupo (salvo el primero) por la columna principal.
  function gruposDeColumnas(anchoDisp) {
    colsVis = cols;
    midiendoCols = true;
    try { pintar(); } finally { midiendoCols = false; }
    const t = envoltura.querySelector('table');
    if (!t || t.offsetWidth <= anchoDisp + 1) return null;
    const ths = [...t.tHead.rows[0].cells];
    const W = new Map(cols.map((c, i) => [c, Math.ceil(ths[i]?.getBoundingClientRect().width || 80)]));
    const fija = colAccion || cols.find((c) => c.principal) || cols.find((c) => !NUMERICAS.includes(c.tipo) && c.tipo !== 'fecha') || cols[0];
    const grupos = [];
    let resto = [...cols];
    while (resto.length) {
      const g = [];
      let w = 0;
      if (grupos.length && !resto.includes(fija)) { g.push(fija); w += W.get(fija); }
      for (const c of [...resto]) {
        if (g.length > (g.includes(fija) && grupos.length ? 1 : 0) && w + W.get(c) > anchoDisp) break;
        g.push(c); w += W.get(c); resto = resto.filter((x) => x !== c);
      }
      grupos.push(cols.filter((c) => g.includes(c)));
    }
    return grupos.length > 1 ? grupos : null;
  }
  // Filas: tantas como caben debajo del encabezado y encima de los totales.
  function ajustarFilas() {
    const alto = envoltura.clientHeight;
    const t = envoltura.querySelector('table');
    if (!t) return;
    const cabeza = t.tHead?.offsetHeight || 0;
    const pieT = t.tFoot?.offsetHeight || 0;
    const fila = t.tBodies[0]?.rows[0]?.offsetHeight || 32;
    const primera = estado.pagina * ajuste.filas;
    const n = Math.max(1, Math.floor((alto - cabeza - pieT - 2) / fila));
    if (n !== ajuste.filas) { ajuste.filas = n; estado.pagina = Math.floor(primera / n); pintar(); }
    // Seguridad: filas más altas que la primera (texto en dos líneas) → una fila menos por página.
    for (let k = 0; k < 10 && ajuste.filas > 1; k++) {
      const t2 = envoltura.querySelector('table');
      if (!t2 || t2.offsetHeight <= alto + 1) break;
      ajuste.filas--; pintar();
    }
  }
  function medir() {
    if (!contenedor.isConnected || !envoltura.offsetParent) return;
    const fit = !!contenedor.closest(SEL_AJUSTE);
    if (fit !== ajuste.activo) {
      ajuste.activo = fit;
      contenedor.classList.toggle('tabla-ajustada', fit);
      if (!fit) { ajuste.grupos = null; colsVis = cols; pintar(); return; }
    }
    if (!fit) return;
    const ancho = envoltura.clientWidth;
    const alto = envoltura.clientHeight;
    if (ancho === ajuste.ancho && alto === ajuste.alto) return;
    // Cambio de tamaño real (no un reagrupe pedido por pintar): se permiten otra vez los reagrupes.
    if (ajuste.ancho !== 0) reagrupes = 0;
    const cambioAncho = ancho !== ajuste.ancho;
    ajuste.ancho = ancho; ajuste.alto = alto;
    if (cambioAncho) {
      const previo = ajuste.grupos ? ajuste.grupos[ajuste.grupo][0] : null;
      ajuste.grupos = gruposDeColumnas(ancho);
      ajuste.grupo = ajuste.grupos ? Math.max(0, ajuste.grupos.findIndex((g) => g.includes(previo))) : 0;
      colsVis = ajuste.grupos ? ajuste.grupos[ajuste.grupo] : cols;
      pintar();
    }
    ajustarFilas();
  }
  if (ocultas.length) {
    const t = `Columnas sin datos en esta selección (no se muestran; no equivalen a cero): ${ocultas.map((c) => c.titulo).join(', ')}.`;
    contenedor.appendChild(h('p', { class: 'nota tabla-nota', title: t }, t));
  }
  // Encabezado fijo: si la tabla cabe a lo ancho, el contenedor no desplaza (clase cabe-ancho) y el encabezado queda
  // fijo al desplazar la página o la ventana de detalle. Si es más ancha, el contenedor desplaza en ambos sentidos
  // con altura limitada, y el encabezado queda fijo dentro de él (ver app.css).
  let observado = false;
  const ajustarAncho = () => {
    const t = envoltura.querySelector('table');
    envoltura.classList.toggle('cabe-ancho', !!t && t.offsetWidth <= envoltura.clientWidth + 1);
  };
  let esperaMedir = null;
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      if (envoltura.isConnected) {
        observado = true;
        cancelAnimationFrame(esperaMedir);
        esperaMedir = requestAnimationFrame(() => { medir(); if (!ajuste.activo) ajustarAncho(); });
      } else if (observado) ro.disconnect();
    });
    ro.observe(envoltura);
  }
  pintar();
  // Al girar el teléfono o cambiar el ancho, la tabla pasa entre vista resumida y paginada.
  if (mq?.addEventListener) {
    const alCambiar = () => { if (!contenedor.isConnected) { mq.removeEventListener('change', alCambiar); return; } pintar(); };
    mq.addEventListener('change', alCambiar);
  }
  contenedor.obtenerFilas = () => filtradas().map((i) => filas[i]);
  return contenedor;
}

// ---------------- Modal ----------------
// Pila de modales abiertos: Escape cierra solo el superior y el foco vuelve al elemento que lo abrió.
// Mientras haya un modal, todo lo demás (la página y los modales de abajo) queda inerte: no recibe foco ni clics
// y el lector de pantalla no lo recorre. Los avisos emergentes quedan fuera para que se sigan anunciando.
const pilaModales = [];
const inertes = new Set();
function actualizarInertes() {
  for (const el of inertes) el.inert = false;
  inertes.clear();
  const tope = pilaModales[pilaModales.length - 1];
  if (!tope) return;
  for (const el of document.body.children) {
    if (el === tope.fondo || el.id === 'zona-avisos' || el.tagName === 'SCRIPT' || el.inert) continue;
    el.inert = true;
    inertes.add(el);
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !pilaModales.length) return;
  e.preventDefault();
  // Esta pulsación solo cierra la ventana: el informe ampliado detrás sigue ampliado (pantalla.js).
  e.stopImmediatePropagation();
  pilaModales[pilaModales.length - 1].cerrar();
});
const ENFOCABLES = 'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

// Las ventanas caben en la pantalla: la grande ocupa el alto disponible (sus tablas muestran las filas que caben y se
// paginan); las demás crecen con su contenido hasta ese alto, y las listas largas se reparten en páginas.
export function abrirModal({ titulo, subtitulo, contenido, ancho = 'normal', ajustado = false }) {
  const previo = document.activeElement;
  const idTitulo = nuevoId('modal-titulo');
  let cerrado = false;
  const cerrar = () => {
    if (cerrado) return;
    cerrado = true;
    fondo.remove();
    const i = pilaModales.findIndex((x) => x.cerrar === cerrar);
    if (i >= 0) pilaModales.splice(i, 1);
    if (!pilaModales.length) document.body.classList.remove('con-modal');
    actualizarInertes();
    if (previo?.isConnected) previo.focus?.();
  };
  const caja = h('div', { class: `modal modal-${ancho}${ajustado ? ' modal-ajustado' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': idTitulo },
    h('div', { class: 'modal-cab' },
      h('div', null, h('h2', { id: idTitulo }, titulo), subtitulo ? h('p', { class: 'nota' }, subtitulo) : null),
      h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Cerrar', onclick: () => cerrar() }, '✕')),
    h('div', { class: 'modal-cuerpo' }, contenido));
  const fondo = h('div', { class: 'modal-fondo', onclick: (e) => { if (e.target === fondo) cerrar(); } }, caja);
  // El foco circula dentro del modal: Tab en el último elemento vuelve al primero, y Mayús+Tab al revés.
  caja.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const lista = [...caja.querySelectorAll(ENFOCABLES)].filter((el) => !el.disabled && el.getClientRects().length);
    if (!lista.length) return;
    const primero = lista[0], ultimo = lista[lista.length - 1];
    if (e.shiftKey && (document.activeElement === primero || !caja.contains(document.activeElement))) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
  });
  document.body.appendChild(fondo);
  document.body.classList.add('con-modal');
  pilaModales.push({ cerrar, fondo });
  actualizarInertes();
  caja.querySelector('button')?.focus();
  return cerrar;
}

// Cierra todas las ventanas abiertas (al ir a otra sección desde una ventana: alertas, detalle).
export function cerrarModales() { for (const m of [...pilaModales].reverse()) m.cerrar(); }

export function confirmar(titulo, texto /* texto o nodo */, { aceptar = 'Confirmar', peligro = false } = {}) {
  return new Promise((res) => {
    let cerrar;
    const fin = (v) => { cerrar(); res(v); };
    cerrar = abrirModal({
      titulo, ancho: 'peq',
      contenido: h('div', null, texto instanceof Node ? texto : h('p', null, texto), h('div', { class: 'acciones' },
        h('button', { type: 'button', class: 'btn btn-sec', onclick: () => fin(false) }, 'Cancelar'),
        h('button', { type: 'button', class: `btn ${peligro ? 'btn-peligro' : 'btn-pri'}`, onclick: () => fin(true) }, aceptar))),
    });
  });
}

// Selector con búsqueda para listas largas (clientes, productos…)
export function selectorBuscable({ etiqueta, opciones, valor, alCambiar, placeholder = 'Todos' }) {
  const idLista = nuevoId('lista');
  const idEntrada = nuevoId('sel');
  const porNombre = new Map(opciones.map((o) => [o.nombre, o.id]));
  const actual = opciones.find((o) => o.id === valor);
  const entrada = h('input', { id: idEntrada, list: idLista, value: actual ? actual.nombre : '', placeholder, autocomplete: 'off', class: 'campo' });
  const confirmarValor = () => {
    const t = entrada.value.trim();
    if (!t) { alCambiar(''); return; }
    const id = porNombre.get(t);
    if (id !== undefined) alCambiar(id);
    else {
      const coincide = opciones.filter((o) => normalizarTexto(o.nombre).includes(normalizarTexto(t)));
      if (coincide.length === 1) alCambiar(coincide[0].id);
    }
  };
  entrada.addEventListener('change', confirmarValor);
  return h('label', { class: 'campo-grupo', for: idEntrada }, h('span', { class: 'campo-etiqueta' }, etiqueta),
    entrada, h('datalist', { id: idLista }, opciones.slice(0, 3000).map((o) => h('option', { value: o.nombre }))));
}

export function selector({ etiqueta, opciones, valor, alCambiar, todos = 'Todos', id }) {
  const sid = id || nuevoId('sel');
  const s = h('select', { id: sid, class: 'campo', onchange: (e) => alCambiar(e.target.value) },
    todos !== null ? h('option', { value: '' }, todos) : null,
    opciones.map((o) => h('option', { value: o.id, selected: o.id === valor }, o.nombre)));
  return h('label', { class: 'campo-grupo', for: sid }, h('span', { class: 'campo-etiqueta' }, etiqueta), s);
}

export function pestanas(items, activo, alCambiar) {
  return h('div', { class: 'pestanas', role: 'tablist' }, items.map((it) => h('button', {
    type: 'button', role: 'tab', 'aria-selected': it.id === activo ? 'true' : 'false', class: `pestana ${it.id === activo ? 'activa' : ''}`,
    onclick: () => alCambiar(it.id),
  }, it.nombre)));
}
