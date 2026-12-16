// Módulo de inventario: existencias y valoración a una fecha de corte, por línea y por referencia.
// Reglas: es una foto (no se suma entre cortes); la valoración es la del archivo y no es costo de ventas;
// las existencias no se suman cuando la unidad de medida no está informada o es distinta.
import { h } from '../util/dom.js';
import { fecha, moneda, numero } from '../util/formato.js';
import { kpi, tarjeta, opc, vacio, tabla, avisoCaja } from '../ui/componentes.js';
import { grafico, colorCategoria } from '../ui/graficos.js';
import { consultarInventario, rangoFiltro } from '../modelo/consultas.js';
import { COLS_INVENTARIO, graficoRanking } from './comunes.js';

const BASE = 'Existencias y valoración tal como las informa el archivo de inventario a la fecha de corte. La valoración no es costo de ventas y no se usa para calcular márgenes. La línea se asigna con el catálogo maestro (Configuración → Línea por referencia).';
const sumaValoracion = (items) => {
  const v = items.map((x) => x.valoracion).filter((n) => typeof n === 'number');
  return v.length ? v.reduce((a, n) => a + n, 0) : null;
};

// Existencias de un grupo: solo se suman si todas las referencias informan la misma unidad de medida.
function existenciasGrupo(items) {
  const unidades = new Set(items.map((x) => x.unidad || ''));
  if (unidades.size !== 1 || unidades.has('')) return { suma: null, texto: unidades.has('') ? 'No se suma: el archivo no informa la unidad de medida' : 'No se suma: unidades de medida distintas' };
  const u = [...unidades][0];
  return { suma: items.reduce((a, x) => a + (x.existencia || 0), 0), texto: u };
}

export function render(raiz, ctx) {
  const { m, f } = ctx;
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Inventario'), h('p', { class: 'nota' }, BASE)));

  if (!m.inventario.items.length) {
    raiz.appendChild(vacio('Aún no se ha cargado un inventario.', ctx.esGestion ? 'Cárguelo en «Cargar datos»: el tipo «Inventario» se detecta por las columnas Referencia, Stock y Valoración.' : 'La persona responsable de Gestión debe cargarlo.'));
    if (ctx.esGestion) raiz.appendChild(h('p', null, h('button', { type: 'button', class: 'btn btn-pri', onclick: () => ctx.irA('cargar') }, 'Cargar inventario')));
    return;
  }

  const q = consultarInventario(m, f);
  if (!q.corte) {
    raiz.appendChild(avisoCaja(`No hay un corte de inventario en o antes del fin del período seleccionado. Cortes disponibles: ${m.inventario.cortes.map(fecha).join(', ')}. Amplíe el período o restablezca los filtros.`, 'info'));
    return;
  }
  const items = q.items;
  const filtrado = !!(f.linea || f.producto);
  const total = sumaValoracion(items);
  const negativos = items.filter((x) => typeof x.existencia === 'number' && x.existencia < 0);
  const conExistencia = items.filter((x) => x.existencia > 0);
  const sinLinea = items.filter((x) => x.origenLinea === 'sin');
  const almacenes = [...new Set(items.map((x) => x.almacen))];
  const nombreDescarga = `inventario_${q.corte}`;
  const extra = [['Fecha de corte del inventario', fecha(q.corte)], ['Almacén', almacenes.join(', ') || 'No indicado'], ['Base de cálculo del inventario', BASE]];
  const detalle = (titulo, filas, formula) => ctx.detalle({ titulo, formula, columnas: COLS_INVENTARIO, filas, nombre: nombreDescarga, ordenInicial: { id: 'valoracion', dir: 'desc' } });

  // ---- Indicadores
  raiz.appendChild(h('div', { class: 'kpis' },
    kpi({ titulo: `Valoración del inventario al ${fecha(q.corte)}`, valor: total, color: 'inventario', motivo: 'El archivo no trae valoración',
      sub: `${almacenes.length === 1 ? `Almacén ${almacenes[0]}` : `${almacenes.length} almacenes`}${filtrado ? ' · con los filtros de línea o producto' : ''}`,
      ayuda: 'Suma de la columna de valoración del archivo de inventario para las referencias del corte. No es costo de ventas.',
      alClic: () => detalle('Valoración del inventario', items, `Σ valoración de las referencias del corte del ${fecha(q.corte)}`) }),
    kpi({ titulo: 'Referencias en el corte', valor: items.length, tipo: 'numero', icono: 'inventario', sub: `${numero(conExistencia.length)} con existencia positiva`,
      alClic: () => detalle('Referencias en el corte', items, `Referencias del corte del ${fecha(q.corte)}`) }),
    kpi({ titulo: 'Referencias con existencia negativa', valor: negativos.length, tipo: 'numero', color: negativos.length ? 'alerta' : 'neutro',
      ayuda: 'Existencias menores que cero en el archivo. Se muestran tal como vienen; conviene revisarlas en el sistema de inventario.',
      alClic: negativos.length ? () => detalle('Referencias con existencia negativa', negativos, 'Existencia < 0') : null }),
    kpi({ titulo: 'Referencias sin línea', valor: sinLinea.length, tipo: 'numero', color: sinLinea.length ? 'alerta' : 'neutro',
      ayuda: 'Referencias que no están en el catálogo maestro ni en las reglas de Configuración.',
      alClic: sinLinea.length ? () => detalle('Referencias sin línea', sinLinea, 'Sin asignación en el catálogo maestro ni en las reglas') : null })));

  const limite = rangoFiltro(f).hasta;
  if (limite !== '9999-12-31' && q.corte < limite) {
    raiz.appendChild(avisoCaja(`Se muestra el corte del ${fecha(q.corte)}: es el último inventario cargado en o antes del fin del período seleccionado. El inventario no se completa ni se estima para otras fechas.`, 'info'));
  }

  // ---- Por línea
  const grupos = new Map();
  for (const x of items) { if (!grupos.has(x.linea)) grupos.set(x.linea, []); grupos.get(x.linea).push(x); }
  const porLinea = [...grupos.entries()].map(([linea, its]) => {
    const ex = existenciasGrupo(its);
    const val = sumaValoracion(its);
    return { linea, items: its, referencias: its.length, conExistencia: its.filter((x) => x.existencia > 0).length, existencias: ex.suma, unidad: ex.texto, valoracion: val, part: total && val !== null ? val / total : null };
  }).sort((a, b) => (b.valoracion ?? -Infinity) - (a.valoracion ?? -Infinity));
  // Las existencias por línea solo aparecen si alguna línea tiene una unidad de medida única informada.
  const conUnidad = porLinea.some((r) => r.existencias !== null);
  const colsLinea = [
    { id: 'linea', titulo: 'Línea', principal: true },
    { id: 'referencias', titulo: 'Referencias', tipo: 'numero' },
    { id: 'conExistencia', titulo: 'Con existencia', tipo: 'numero' },
    conUnidad ? { id: 'existencias', titulo: 'Existencias', tipo: 'decimal', total: false, movil: false } : null,
    conUnidad ? { id: 'unidad', titulo: 'Unidad / observación', movil: false } : null,
    { id: 'valoracion', titulo: 'Valoración', tipo: 'moneda', destacada: true },
    { id: 'part', titulo: 'Participación', tipo: 'pct', total: true },
  ].filter(Boolean);
  const abrirLinea = (r) => detalle(`Inventario – ${r.linea}`, r.items, `Referencias de la línea ${r.linea} en el corte del ${fecha(q.corte)}`);
  raiz.appendChild(tarjeta('Valoración por línea', opc({ id: 'sec-lineas', nota: `Pulse una línea para ver sus referencias. Las existencias se suman dentro de una línea solo si todas sus referencias informan la misma unidad de medida${conUnidad ? '.' : '; este archivo no la informa, por eso aquí se muestran solo por referencia.'}`,
    acciones: h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.descargar({ nombre: nombreDescarga, extra, hojas: [
      { nombre: 'Por línea', columnas: colsLinea, filas: porLinea }, { nombre: 'Referencias', columnas: COLS_INVENTARIO, filas: items }] }) }, 'Descargar Excel') }),
    porLinea.some((r) => r.valoracion !== null) ? grafico({ id: 'inventario-lineas', tipoInicial: 'torta', ejeX: 'Línea', titulo: `Valoración por línea al ${fecha(q.corte)}`, etiquetas: porLinea.map((r) => r.linea), horizontal: true, alto: 60 + porLinea.length * 34,
      series: [{ nombre: 'Valoración', datos: porLinea.map((r) => r.valoracion), color: porLinea.map((r, i) => colorCategoria(r.linea, i)) }],
      alClic: (i) => abrirLinea(porLinea[i]) }) : null,
    tabla({ buscar: false, columnas: colsLinea, filas: porLinea, alClic: abrirLinea, leyenda: 'Valoración por línea' })));

  // ---- Referencias
  raiz.appendChild(tarjeta('Existencias por referencia', opc({ id: 'sec-referencias', nota: 'Existencia y valoración de cada referencia en el corte. «Valoración ÷ existencia» es un promedio calculado, solo para referencias con existencia positiva.' }),
    graficoRanking({ id: 'inventario-referencias', titulo: `Valoración por referencia al ${fecha(q.corte)}`, filas: items, valor: (x) => x.valoracion, etiqueta: (x) => `${x.referencia} · ${x.descripcion}`,
      colorDe: (x) => colorCategoria(x.linea, 0), ejeX: 'Referencia', nombreResto: 'Demás referencias', serie: 'Valoración', alClic: (x) => ctx.registro(x) }),
    tabla({ columnas: COLS_INVENTARIO, filas: items, porPagina: 20, ordenInicial: { id: 'valoracion', dir: 'desc' }, resumenMovil: 8, ocultarVacias: true, alClic: (x) => ctx.registro(x), leyenda: 'Existencias por referencia',
      alDescargar: (visibles, { busqueda }) => ctx.descargar({ nombre: nombreDescarga, extra: [...extra, ['Búsqueda', busqueda || 'Ninguna'], ['Registros', String(visibles.length)]], hojas: [{ nombre: 'Referencias', columnas: COLS_INVENTARIO, filas: visibles }] }) })));

  // ---- Evolución entre cortes (solo si hay más de uno)
  if (q.cortes.length > 1) {
    const lineas = [...new Set(q.cortes.flatMap((c) => q.porCorte(c).map((x) => x.linea)))];
    const series = lineas.map((l, i) => ({ nombre: l, color: colorCategoria(l, i), pila: 'a',
      datos: q.cortes.map((c) => sumaValoracion(q.porCorte(c).filter((x) => x.linea === l))) }));
    raiz.appendChild(tarjeta('Valoración por fecha de corte', grafico({ id: 'inventario-cortes', titulo: 'Valoración del inventario en cada corte', etiquetas: q.cortes.map(fecha), series, apilado: true, tortaUltimo: true,
      nota: 'Cada barra es un inventario cargado. Las fechas sin inventario no se completan.' })));
  }

  if (sinLinea.length) {
    raiz.appendChild(avisoCaja(`${numero(sinLinea.length)} referencia(s) del corte no tienen línea (${moneda(sumaValoracion(sinLinea) || 0)}). ${ctx.esGestion ? 'Asígnelas en Configuración → Línea por referencia.' : 'La persona responsable de Gestión puede asignarlas.'}`, 'aviso'));
  }
  if (f.cliente || f.segmento || f.proveedor || f.vendedor || f.categoria || f.banco || f.cuenta) {
    raiz.appendChild(avisoCaja('Los filtros de cliente, segmento comercial, proveedor, vendedor, categoría de compra, banco o cuenta no alteran el inventario: no existe una relación documentada entre ellos. Sí aplican los de línea y producto.', 'info'));
  }
}
