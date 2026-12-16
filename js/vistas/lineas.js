// Estadísticas por líneas y productos.
import { h } from '../util/dom.js';
import { variacion, numero } from '../util/formato.js';
import { kpi, tarjeta, opc, vacio, tabla, avisoCaja, selector } from '../ui/componentes.js';
import { grafico, COLORES, colorCategoria, leyendaCobertura } from '../ui/graficos.js';
import { ranking, agrupar, mesesDeRango, serieMensual, pasaFecha, periodoComparacion, rangoEfectivo, cantidadesPorUnidad, filtrosParaRango } from '../modelo/consultas.js';
import { COLS_VENTAS_LINEA, COLS_COMPRAS_ITEM, etiquetasMes, rangoTexto, graficoRanking } from './comunes.js';

let lineaSel = '';

const lineasVenta = (m, f) => m.ventas.lineas.filter((x) => pasaFecha(x.fecha, f) && (!f.cliente || x.terceroId === f.cliente)
  && (!f.vendedor || x.vendedor === f.vendedor) && (!f.linea || x.linea === f.linea) && (!f.producto || x.referencia === f.producto));

export function render(raiz, ctx) {
  const { m, f, config } = ctx;
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Líneas y productos'),
    h('p', { class: 'nota' }, `Líneas: ${config.lineas.join(', ')}. Se usa la línea informada en el archivo de ventas; si falta, la asignada por referencia (catálogo maestro de productos) o por prefijo de código en Configuración. Valores sin IVA.`)));

  if (!m.ventas.tieneDetalle) {
    raiz.appendChild(avisoCaja('No disponible: el archivo de ventas cargado tiene una fila por documento (cliente, fecha, base e IVA) y no informa producto, línea, cantidad ni unidad de medida. Para activar esta sección, cargue el informe de ventas por artículo (con código, descripción, línea, cantidad, unidad y vendedor).', 'info'));
    seccionCompras(raiz, ctx);
    return;
  }

  const lineas = lineasVenta(m, f);
  if (!lineas.length) { raiz.appendChild(vacio('No hay ventas por artículo para los filtros seleccionados.')); seccionCompras(raiz, ctx); return; }
  const total = lineas.reduce((a, x) => a + x.valor, 0);
  const rkL = ranking(lineas, (x) => x.linea, (x) => x.linea);

  // ---- Participación por línea
  raiz.appendChild(h('div', { class: 'rejilla-2' },
    tarjeta('Participación de ventas por línea', grafico({ id: 'lineas-participacion', tipoInicial: 'torta', ejeX: 'Línea', titulo: 'Ventas netas por línea', etiquetas: rkL.map((r) => r.nombre), horizontal: true, alto: Math.max(180, rkL.length * 36),
      series: [{ nombre: 'Ventas netas', datos: rkL.map((r) => r.valor), color: rkL.map((r, i) => colorCategoria(r.nombre, i)) }],
      alClic: (i) => { lineaSel = rkL[i].id; ctx.setFiltros({}); } })),
    tarjeta('Resumen por línea', tabla({ buscar: false, leyenda: 'Resumen por línea', columnas: [
      { id: 'nombre', titulo: 'Línea' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' },
      { id: 'nc', titulo: 'Notas crédito', tipo: 'moneda', valor: (r) => r.items.filter((x) => x.tipoDoc === 'nota_credito').reduce((a, x) => a + x.valor, 0) },
      { id: 'prods', titulo: 'Productos', tipo: 'numero', total: false, valor: (r) => new Set(r.items.map((x) => x.referencia)).size }],
    filas: rkL, alClic: (r) => { lineaSel = r.id; ctx.setFiltros({}); } }))));

  // ---- Revisión de líneas fuera del catálogo de líneas
  const fuera = rkL.filter((r) => !config.lineas.includes(r.id));
  const sinL = rkL.find((r) => r.id === 'Sin línea');
  if (sinL && total && sinL.valor / total > 0.5) {
    raiz.insertBefore(avisoCaja(`Las líneas aún no están asignadas para ${(sinL.valor / total * 100).toFixed(1).replace('.', ',')} % de las ventas: los archivos por artículo no traen la columna de línea. ${ctx.esGestion ? 'Asígnelas en Configuración → Línea por referencia.' : 'La persona de Gestión debe asignarlas.'} Mientras tanto, la participación por línea no es representativa.`, 'aviso'), raiz.children[1]);
  }
  if (fuera.length) {
    const prefijo = (ref) => (String(ref).match(/^[A-Za-z]+/)?.[0]?.toUpperCase() || 'Numérico (código de barras)');
    raiz.appendChild(tarjeta('Líneas para revisión', opc({ id: 'sec-revision-lineas', nota: 'Líneas que no están en el catálogo de líneas y ventas sin línea. Se conservan tal como vienen; Gestión puede asignarlas por referencia o por prefijo en Configuración sin perder el dato original.',
      acciones: ctx.esGestion ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.irA('configuracion', { seccion: 'linea-referencia' }) }, 'Asignar líneas') : null }),
    tabla({ buscar: false, columnas: [{ id: 'nombre', titulo: 'Línea informada' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' },
      { id: 'refs', titulo: 'Referencias', tipo: 'numero', total: false, valor: (r) => new Set(r.items.map((x) => x.referencia)).size }],
    filas: fuera, alClic: (r) => ctx.detalle({ titulo: `Registros de la línea «${r.nombre}»`, formula: 'Líneas de venta con esta línea', columnas: COLS_VENTAS_LINEA, filas: r.items, nombre: 'lineas_revision' }) }),
    sinL ? h('details', null, h('summary', null, 'Ventas sin línea por prefijo de referencia (ayuda para asignar)'),
      h('p', { class: 'nota' }, 'Un mismo prefijo puede agrupar productos de varias líneas (por ejemplo, GCC incluye lubricantes y cosméticos); por eso no se asigna automáticamente.'),
      tabla({ buscar: false, columnas: [{ id: 'nombre', titulo: 'Prefijo' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' },
        { id: 'refs', titulo: 'Referencias', tipo: 'numero', total: false, valor: (r) => new Set(r.items.map((x) => x.referencia)).size },
        { id: 'ej', titulo: 'Ejemplos', valor: (r) => [...new Set(r.items.map((x) => x.descripcion.trim()))].slice(0, 3).join(' · ') }],
      filas: ranking(sinL.items, (x) => prefijo(x.referencia), (x) => prefijo(x.referencia)),
      alClic: (r) => ctx.detalle({ titulo: `Ventas sin línea con prefijo ${r.nombre}`, formula: 'Líneas de venta sin línea asignada', columnas: COLS_VENTAS_LINEA, filas: r.items, nombre: 'sin_linea_prefijo' }) })) : null));
  }

  // ---- Detalle de una línea
  if (!lineaSel || !rkL.some((r) => r.id === lineaSel)) lineaSel = f.linea || rkL[0].id;
  const sel = rkL.find((r) => r.id === lineaSel);
  const itL = sel.items;
  const comp = periodoComparacion(f, m.cobertura.ventasDetalle);
  const itAnt = comp.anterior && !comp.motivo ? lineasVenta(m, filtrosParaRango(f, comp.anterior)).filter((x) => x.linea === lineaSel) : null;
  const vAnt = itAnt ? itAnt.reduce((a, x) => a + x.valor, 0) : null;
  const ncL = itL.filter((x) => x.tipoDoc === 'nota_credito');
  const ncAnt = itAnt ? itAnt.filter((x) => x.tipoDoc === 'nota_credito').reduce((a, x) => a + x.valor, 0) : null;
  const etiquetaComp = comp.anterior ? `vs ${rangoTexto(comp.anterior)}` : '';

  // Pantalla única: la línea elegida se consulta en cuatro informes (pestañas): cifras y evolución, productos,
  // clientes y cantidades por unidad. El selector «Ver línea» está en el primero.
  const bloque = tarjeta(`Línea: ${sel.nombre}`, opc({ id: 'sec-linea', acciones: selector({ etiqueta: 'Ver línea', opciones: rkL.map((r) => ({ id: r.id, nombre: r.nombre })), valor: lineaSel, todos: null, alCambiar: (v) => { lineaSel = v; ctx.setFiltros({}); } }) }),
    h('div', { class: 'kpis' },
      kpi({ titulo: 'Ventas netas de la línea', valor: sel.valor, color: 'ventas', variacion: variacion(sel.valor, vAnt), etiquetaComparacion: etiquetaComp,
        alClic: () => ctx.detalle({ titulo: `Ventas de ${sel.nombre}`, formula: 'Σ valor sin IVA de las líneas de venta', columnas: COLS_VENTAS_LINEA, filas: itL, nombre: 'linea' }) }),
      kpi({ titulo: 'Participación en las ventas', valor: total ? sel.valor / total : null, tipo: 'pct', icono: 'porcentaje', ayuda: 'Ventas netas de la línea ÷ ventas netas con detalle por artículo del período filtrado.' }),
      kpi({ titulo: 'Notas crédito de la línea', valor: ncL.reduce((a, x) => a + x.valor, 0), color: 'nc', variacion: variacion(ncL.reduce((a, x) => a + x.valor, 0), ncAnt, { magnitud: true }), etiquetaComparacion: etiquetaComp,
        alClic: () => ctx.detalle({ titulo: `Notas crédito de ${sel.nombre}`, formula: 'Líneas de notas crédito', columnas: COLS_VENTAS_LINEA, filas: ncL, nombre: 'linea_nc' }) })),
    comp.motivo ? h('p', { class: 'nota' }, `Comparación: ${comp.motivo}.`) : null);

  const r = rangoEfectivo(f, m.cobertura.ventasDetalle);
  if (r) {
    const meses = mesesDeRango(r.desde, r.hasta, f.mes);
    const s = serieMensual(itL, meses, m.cobertura.ventasDetalle);
    bloque.appendChild(grafico({ id: 'lineas-evolucion', titulo: `Evolución mensual – ${sel.nombre}`, etiquetas: etiquetasMes(meses), series: [{ nombre: 'Ventas netas', datos: s.map((x) => x.valor), color: colorCategoria(sel.nombre, 0) }], nota: leyendaCobertura(s) || null }));
  }

  const rkP = ranking(itL, (x) => x.referencia, (x) => `${x.referencia} · ${x.descripcion}`);
  const rkC = ranking(itL, (x) => x.terceroId, (x) => x.tercero);
  raiz.appendChild(bloque);
  raiz.appendChild(tarjeta(`Productos principales – ${sel.nombre}`, opc({ corto: 'Productos de la línea' }),
      graficoRanking({ id: 'lineas-productos', titulo: `Ventas netas por producto – ${sel.nombre}`, filas: rkP, color: colorCategoria(sel.nombre, 0), ejeX: 'Producto', nombreResto: 'Demás productos', serie: 'Ventas netas',
        alClic: (p) => ctx.detalle({ titulo: `Documentos de ${p.nombre}`, formula: 'Líneas de venta del producto', columnas: COLS_VENTAS_LINEA, filas: p.items, nombre: 'producto' }) }),
      tabla({ leyenda: 'Productos de la línea', columnas: [
      { id: 'nombre', titulo: 'Producto' }, { id: 'unidad', titulo: 'Unidad', valor: (p) => [...new Set(p.items.map((x) => x.unidad))].join(', ') },
      { id: 'cant', titulo: 'Cantidad neta', tipo: 'numero', total: false, valor: (p) => (new Set(p.items.map((x) => x.unidad)).size === 1 ? p.items.reduce((a, x) => a + (x.cantidad || 0), 0) : null) },
      { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' }],
    filas: rkP, alClic: (p) => ctx.detalle({ titulo: `Documentos de ${p.nombre}`, formula: 'Líneas de venta del producto', columnas: COLS_VENTAS_LINEA, filas: p.items, nombre: 'producto' }) })));
  raiz.appendChild(tarjeta(`Clientes principales – ${sel.nombre}`, opc({ corto: 'Clientes de la línea' }),
      graficoRanking({ id: 'lineas-clientes', titulo: `Ventas netas por cliente – ${sel.nombre}`, filas: rkC, color: colorCategoria(sel.nombre, 0), ejeX: 'Cliente', nombreResto: 'Demás clientes', serie: 'Ventas netas',
        alClic: (p) => ctx.detalle({ titulo: `Compras de ${p.nombre} en ${sel.nombre}`, formula: 'Líneas de venta del cliente en la línea', columnas: COLS_VENTAS_LINEA, filas: p.items, nombre: 'cliente_linea' }) }),
      tabla({ leyenda: 'Clientes de la línea', columnas: [
      { id: 'nombre', titulo: 'Cliente' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' }],
    filas: rkC, alClic: (p) => ctx.detalle({ titulo: `Compras de ${p.nombre} en ${sel.nombre}`, formula: 'Líneas de venta del cliente en la línea', columnas: COLS_VENTAS_LINEA, filas: p.items, nombre: 'cliente_linea' }) })));

  const unidades = cantidadesPorUnidad(itL);
  raiz.appendChild(tarjeta(`Cantidades por unidad de medida – ${sel.nombre}`, opc({ corto: 'Cantidades por unidad', nota: 'Las cantidades de unidades distintas no se suman entre sí.' }),
    tabla({ buscar: false, totales: false, columnas: [{ id: 'unidad', titulo: 'Unidad' }, { id: 'vendidas', titulo: 'Vendidas', tipo: 'numero' }, { id: 'devueltas', titulo: 'Devueltas', tipo: 'numero' }, { id: 'netas', titulo: 'Netas', tipo: 'numero' }], filas: unidades })));

  // ---- Comparación por año (todas las líneas)
  const anios = [...new Set(m.ventas.lineas.map((x) => x.fecha.slice(0, 4)))].sort();
  if (anios.length > 1) {
    const base = lineasVenta(m, { ...f, anio: '', mes: '', desde: '', hasta: '' });
    const g = agrupar(base, (x) => x.linea);
    const filas = [...g.values()].map((x) => {
      const o = { linea: x.k };
      for (const a of anios) o[a] = x.items.filter((y) => y.fecha.startsWith(a)).reduce((s, y) => s + y.valor, 0);
      return o;
    }).sort((a, b) => b[anios[anios.length - 1]] - a[anios[anios.length - 1]]);
    const colorAnio = (i) => (i === anios.length - 1 ? COLORES.ventas : i === anios.length - 2 ? COLORES.ventasAnt : '#D9D4D3');
    const graficoAnios = grafico({ id: 'lineas-anios', titulo: 'Ventas netas por línea y año', etiquetas: filas.map((x) => x.linea), ejeX: 'Línea', serieTortaInicial: anios.length - 1,
      series: anios.map((a, i) => ({ nombre: a, datos: filas.map((x) => x[a]), color: colorAnio(i) })),
      alClic: (i) => { lineaSel = filas[i].linea; ctx.setFiltros({}); }
    });
    raiz.appendChild(tarjeta('Ventas por línea y año', opc({ nota: 'Años completos según los datos cargados. Para comparar con cobertura equivalente use la vista Comparaciones o seleccione un período.' }),
      graficoAnios, tabla({ buscar: false, columnas: [{ id: 'linea', titulo: 'Línea' }, ...anios.map((a) => ({ id: a, titulo: a, tipo: 'moneda' }))], filas })));
  }

  seccionCompras(raiz, ctx);
  seccionCorrespondencia(raiz, ctx);
}

// Compras con línea asignada y correspondencia de códigos ventas–compras.
function seccionCompras(raiz, ctx) {
  const { m, f } = ctx;
  const items = m.compras.lineas.filter((x) => pasaFecha(x.fecha, f) && (!f.proveedor || x.terceroId === f.proveedor) && x.categoria === 'Mercancía');
  if (!items.length) return;
  const conLinea = items.filter((x) => x.origenLinea !== 'sin');
  const rk = ranking(items, (x) => x.referencia, (x) => x.descripcion);
  raiz.appendChild(tarjeta('Compras de mercancía por referencia', opc({ id: 'sec-compras-ref',
    nota: conLinea.length ? `${conLinea.length.toLocaleString('es-CO')} de ${items.length.toLocaleString('es-CO')} líneas de compra tienen línea asignada por regla.`
      : 'El archivo de compras no informa la línea. Para agrupar compras por línea, defina reglas por prefijo de código en Configuración.' }),
  graficoRanking({ id: 'lineas-compras-ref', titulo: 'Compras de mercancía por referencia', filas: rk, etiqueta: (r) => `${r.id} · ${r.nombre}`, color: COLORES.compras, ejeX: 'Referencia', nombreResto: 'Demás referencias', serie: 'Compras sin IVA',
    alClic: (r) => ctx.detalle({ titulo: `Compras de ${r.id}`, formula: 'Líneas de compra de la referencia', columnas: COLS_COMPRAS_ITEM, filas: r.items, nombre: 'compras_referencia' }) }),
  tabla({ leyenda: 'Compras de mercancía por referencia', columnas: [
    { id: 'id', titulo: 'Referencia' }, { id: 'nombre', titulo: 'Descripción' }, { id: 'linea', titulo: 'Línea', valor: (r) => r.items[0].linea },
    { id: 'unidades', titulo: 'Unidades', tipo: 'numero', total: false, valor: (r) => r.items.reduce((a, x) => a + (x.unidades || 0), 0) },
    { id: 'valor', titulo: 'Compras sin IVA', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' }],
  filas: rk, alClic: (r) => ctx.detalle({ titulo: `Compras de ${r.id}`, formula: 'Líneas de compra de la referencia', columnas: COLS_COMPRAS_ITEM, filas: r.items, nombre: 'compras_referencia' }) })));
}

function seccionCorrespondencia(raiz, ctx) {
  const { m, f } = ctx;
  const v = lineasVenta(m, f);
  const c = m.compras.lineas.filter((x) => pasaFecha(x.fecha, f) && x.referencia);
  const refV = new Map(); for (const x of v) refV.set(x.referencia, (refV.get(x.referencia) || 0) + x.valor);
  const refC = new Map(); for (const x of c) refC.set(x.referencia, (refC.get(x.referencia) || 0) + x.valor);
  const ambos = [...refV.keys()].filter((k) => refC.has(k));
  const soloV = [...refV.keys()].filter((k) => !refC.has(k));
  const soloC = [...refC.keys()].filter((k) => !refV.has(k) && /^[A-Z]/i.test(k));
  raiz.appendChild(tarjeta('Correspondencia de códigos entre ventas y compras', opc({ id: 'sec-correspondencia',
    nota: 'Solo se comparan productos cuyo código es idéntico en ventas y compras. No se calcula margen: las compras del período no equivalen al costo de lo vendido.' }),
  h('div', { class: 'mini-kpis' },
    h('div', null, h('span', null, 'Códigos con correspondencia'), h('strong', null, numero(ambos.length))),
    h('div', null, h('span', null, 'Vendidos sin compra en el período'), h('strong', null, numero(soloV.length))),
    h('div', null, h('span', null, 'Comprados (artículos) sin venta'), h('strong', null, numero(soloC.length)))),
  tabla({ leyenda: 'Códigos con correspondencia', columnas: [{ id: 'ref', titulo: 'Código' }, { id: 'v', titulo: 'Ventas sin IVA', tipo: 'moneda' }, { id: 'c', titulo: 'Compras sin IVA', tipo: 'moneda' }],
    filas: ambos.map((k) => ({ ref: k, v: refV.get(k), c: refC.get(k) })) }),
  h('details', null, h('summary', null, `Registros sin correspondencia (${soloV.length + soloC.length})`),
    tabla({ columnas: [{ id: 'ref', titulo: 'Código' }, { id: 'origen', titulo: 'Solo en' }, { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda' }],
      filas: [...soloV.map((k) => ({ ref: k, origen: 'Ventas', valor: refV.get(k) })), ...soloC.map((k) => ({ ref: k, origen: 'Compras', valor: refC.get(k) }))] }))));
}
