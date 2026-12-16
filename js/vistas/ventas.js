// Módulo de ventas.
import { h } from '../util/dom.js';
import { variacion, pct, numero, fecha, mesLargo } from '../util/formato.js';
import { kpi, tarjeta, opc, vacio, tabla, avisoCaja } from '../ui/componentes.js';
import { grafico, COLORES, leyendaCobertura } from '../ui/graficos.js';
import { ranking, concentracion, agrupar, mesesDeRango, serieMensual, restarAnio, consultarVentas, cantidadesPorUnidad, pasaFecha, pasaCliente, filtrosParaRango } from '../modelo/consultas.js';
import { comparativos, COLS_VENTAS_DOC, COLS_VENTAS_LINEA, etiquetasMes, notaCobertura, TIPO_DOC, graficoRanking, rangoTexto, filasSegmentos, COLS_SEGMENTO_CLIENTE } from './comunes.js';

export function render(raiz, ctx) {
  const { m, f } = ctx;
  const c = comparativos(m, f);
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Ventas'),
    h('p', { class: 'nota' }, 'Base de cálculo: valor sin IVA («Base Imponible»). Las notas crédito vienen en negativo y se suman una sola vez. Ventas no son recaudos.')));
  if (!c.cv.disponible) { raiz.appendChild(avisoCaja(c.cv.motivo, 'info')); return; }
  if (!m.ventas.docs.length) { raiz.appendChild(vacio('No hay ventas publicadas.')); return; }

  const mv = c.mv, ant = c.mvAnt;
  const items = c.cv.items;
  const colsItems = c.cv.fuente === 'detalle' ? COLS_VENTAS_LINEA : COLS_VENTAS_DOC;
  const det = (titulo, formula, filas, nombre) => ctx.detalle({ titulo, formula, columnas: colsItems, filas, nombre });
  const facturas = items.filter((x) => x.tipoDoc === 'factura');
  const notas = items.filter((x) => x.tipoDoc === 'nota_credito');

  // Líneas por artículo para vendedor, producto y unidades (solo si se cargó el detalle de ventas).
  const lineas = !m.ventas.tieneDetalle ? [] : c.cv.fuente === 'detalle' ? items
    : m.ventas.lineas.filter((x) => pasaFecha(x.fecha, f) && pasaCliente(x, f));
  const unidades = cantidadesPorUnidad(lineas);

  raiz.appendChild(h('div', { class: 'kpis' },
    kpi({ titulo: 'Ventas brutas sin IVA', valor: mv.brutas, icono: 'barras', variacion: variacion(mv.brutas, ant?.brutas ?? null), etiquetaComparacion: c.etiquetaV,
      ayuda: 'Suma de facturas (series configuradas como factura) a base sin IVA.', alClic: () => det('Facturas de venta', 'Σ base sin IVA de facturas', facturas, 'ventas_brutas') }),
    kpi({ titulo: 'Notas crédito', valor: mv.nc, color: 'nc', variacion: variacion(mv.nc, ant?.nc ?? null, { magnitud: true }), etiquetaComparacion: c.etiquetaV,
      sub: mv.pctNc !== null ? `${pct(mv.pctNc)} de las ventas brutas` : null, alClic: () => det('Notas crédito', 'Documentos de series de nota crédito (valores negativos)', notas, 'notas_credito') }),
    kpi({ titulo: 'Ventas netas sin IVA', valor: mv.netas, color: 'ventas', variacion: variacion(mv.netas, ant?.netas ?? null), etiquetaComparacion: c.etiquetaV,
      ayuda: 'Ventas brutas + notas crédito (negativas).', alClic: () => det('Ventas netas', 'Facturas + notas crédito', items, 'ventas_netas') }),
    kpi({ titulo: 'Número de facturas', valor: mv.facturas, tipo: 'numero', icono: 'historial', variacion: variacion(mv.facturas, ant?.facturas ?? null), etiquetaComparacion: c.etiquetaV,
      alClic: () => det('Facturas de venta', 'Documentos de series de factura', facturas, 'facturas') }),
    kpi({ titulo: 'Ticket promedio por factura', valor: mv.ticket, compacto: false, variacion: variacion(mv.ticket, ant?.ticket ?? null), etiquetaComparacion: c.etiquetaV,
      ayuda: 'Ventas brutas sin IVA ÷ número de facturas del período. No incluye notas crédito.' }),
    kpi({ titulo: 'Clientes con ventas', valor: mv.clientes, tipo: 'numero', icono: 'personas', variacion: variacion(mv.clientes, ant?.clientes ?? null), etiquetaComparacion: c.etiquetaV,
      ayuda: 'Clientes distintos (por NIT) con al menos una factura en el período.' }),
    kpi({ titulo: 'Unidades vendidas', valor: unidades.length === 1 ? unidades[0].vendidas : null, tipo: 'numero', icono: 'inventario',
      motivo: !m.ventas.tieneDetalle ? 'Requiere el detalle de ventas por artículo' : unidades.length > 1 ? `Hay ${unidades.length} unidades de medida distintas: ver tabla por unidad` : 'Sin cantidades',
      ayuda: `Suma de la columna de cantidad de las ventas por artículo (${unidades[0]?.unidad || ''}). Incluye servicios facturados por unidad, como transporte o arrendamiento.`,
      sub: unidades.length === 1 ? `Netas de devoluciones: ${numero(unidades[0].netas)} · fuente: ventas por artículo${lineas.length ? ` (${fecha(lineas.reduce((a, x) => (x.fecha < a ? x.fecha : a), '9999'))} – ${fecha(lineas.reduce((a, x) => (x.fecha > a ? x.fecha : a), ''))})` : ''}` : null })));
  raiz.appendChild(notaCobertura(c.motivoV ? `Comparación: ${c.motivoV}.` : ''));

  // ---- Evolución
  if (c.rv) {
    const meses = mesesDeRango(c.rv.desde, c.rv.hasta, f.mes);
    const todas = consultarVentas(m, { ...f, anio: '', mes: '', desde: '', hasta: '' }).items;
    const s = serieMensual(items, meses, m.cobertura.ventas);
    const mesesAnt = meses.map((ym) => restarAnio(`${ym}-01`).slice(0, 7));
    const sa = serieMensual(todas, mesesAnt, m.cobertura.ventas);
    const nc = serieMensual(notas, meses, m.cobertura.ventas);
    const series = [{ nombre: 'Ventas netas', datos: s.map((x) => x.valor), color: COLORES.ventas }];
    if (sa.some((x) => x.valor !== null)) series.push({ nombre: 'Mismo mes del año anterior', datos: sa.map((x) => x.valor), color: COLORES.ventasAnt, tipo: 'line' });
    raiz.appendChild(h('div', { class: 'rejilla-2' },
      tarjeta('Evolución mensual', grafico({ id: 'ventas-evolucion', titulo: 'Ventas netas por mes', etiquetas: etiquetasMes(meses), series,
        alClic: (i) => ctx.setFiltros({ anio: meses[i].slice(0, 4), mes: meses[i].slice(5) }),
        nota: [leyendaCobertura(s), sa.every((x) => x.valor === null) ? 'No hay ventas del año anterior para comparar.' : ''].filter(Boolean).join(' ') || null })),
      tarjeta('Notas crédito por mes', grafico({ id: 'ventas-nc', titulo: 'Notas crédito por mes (valor absoluto)', etiquetas: etiquetasMes(meses),
        series: [{ nombre: 'Notas crédito', datos: nc.map((x) => (x.valor === null ? null : Math.abs(x.valor))), color: COLORES.nc }],
        alClic: (i) => det(`Notas crédito de ${mesLargo(meses[i])}`, `Notas crédito con fecha en ${mesLargo(meses[i])}`, notas.filter((x) => x.ym === meses[i]), 'notas_credito_mes') }))));
  }

  // ---- Clientes
  const rk = ranking(items, (x) => x.terceroId, (x) => x.tercero);
  const con = concentracion(rk);
  const clases = ['A', 'B', 'C'].map((k) => ({ k, n: rk.filter((x) => x.clase === k).length, v: rk.filter((x) => x.clase === k).reduce((a, x) => a + x.valor, 0) }));
  raiz.appendChild(tarjeta('Clientes por valor vendido', opc({ id: 'sec-clientes',
    nota: 'Clasificación ABC: A = clientes que acumulan el primer 80 % de las ventas netas; B = hasta 95 %; C = resto.' }),
  h('div', { class: 'mini-kpis' },
    h('div', null, h('span', null, 'Principal cliente'), h('strong', null, pct(con.top1))),
    h('div', null, h('span', null, '5 principales'), h('strong', null, pct(con.top5))),
    h('div', null, h('span', null, '10 principales'), h('strong', null, pct(con.top10))),
    ...clases.map((x) => h('div', null, h('span', null, `Clase ${x.k}`), h('strong', null, `${x.n.toLocaleString('es-CO')} clientes`)))),
  graficoRanking({ id: 'ventas-clientes', titulo: 'Ventas netas por cliente', filas: rk, color: COLORES.ventas, ejeX: 'Cliente', nombreResto: 'Demás clientes', serie: 'Ventas netas',
    alClic: (r) => det(`Documentos de ${r.nombre}`, 'Documentos de venta del cliente en el período', r.items, 'cliente') }),
  tabla({
    columnas: [
      { id: 'pos', titulo: '#', tipo: 'numero', total: false }, { id: 'nombre', titulo: 'Cliente' },
      { id: 'nif', titulo: 'NIT', valor: (r) => r.items[0].nif }, { id: 'segmento', titulo: 'Segmento comercial', valor: (r) => r.items[0].segmentoNombre },
      { id: 'canal', titulo: 'Canal', valor: (r) => r.items[0].canal, movil: false },
      { id: 'docs', titulo: 'Documentos', tipo: 'numero' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' },
      { id: 'part', titulo: 'Participación', tipo: 'pct' }, { id: 'acum', titulo: 'Acumulado', tipo: 'pct' }, { id: 'clase', titulo: 'Clase' }],
    filas: rk, leyenda: 'Clientes por valor vendido',
    alClic: (r) => det(`Documentos de ${r.nombre}`, 'Documentos de venta del cliente en el período', r.items, 'cliente'),
    acciones: h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.descargar({ nombre: 'clientes', hojas: [{ nombre: 'Clientes', columnas: [
      { id: 'pos', titulo: 'Posición', tipo: 'numero', total: false }, { id: 'nombre', titulo: 'Cliente' }, { id: 'nif', titulo: 'NIT', valor: (r) => r.items[0].nif },
      { id: 'segmento', titulo: 'Segmento comercial', valor: (r) => r.items[0].segmentoNombre },
      { id: 'docs', titulo: 'Documentos', tipo: 'numero' }, { id: 'valor', titulo: 'Ventas netas sin IVA', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' },
      { id: 'acum', titulo: 'Acumulado', tipo: 'pct' }, { id: 'clase', titulo: 'Clase ABC' }], filas: rk }, { nombre: 'Documentos', columnas: COLS_VENTAS_DOC, filas: items }] }) }, 'Descargar Excel'),
  })));

  // ---- Segmento comercial (a quién se vendió; colores fijos por segmento, definidos en Configuración)
  const hayCompSeg = !!(c.pv.anterior && !c.pv.motivo);
  const itemsAntSeg = hayCompSeg ? consultarVentas(m, filtrosParaRango(f, c.pv.anterior)).items : null;
  const filasSeg = filasSegmentos(m, items, itemsAntSeg, f.segmento);
  const conVentas = filasSeg.filter((r) => r.valor !== 0);
  const detSeg = (r) => r.items.length && det(`Ventas del segmento ${r.nombre}`, 'Documentos de los clientes del segmento en el período (facturas y notas crédito)', r.items, 'segmento');
  const colsSeg = [
    { id: 'nombre', titulo: 'Segmento', principal: true }, { id: 'clientes', titulo: 'Clientes', tipo: 'numero', total: false },
    { id: 'docs', titulo: 'Documentos', tipo: 'numero' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda', destacada: true },
    { id: 'part', titulo: 'Participación', tipo: 'pct', total: true, barra: true },
    ...(hayCompSeg ? [{ id: 'anterior', titulo: 'Período de comparación', tipo: 'moneda', movil: false }, { id: 'varAbs', titulo: 'Variación', tipo: 'moneda', signo: true },
      { id: 'varPct', titulo: 'Variación %', tipo: 'pct', signo: true, formato: (v) => (v === null ? 'Base cero: no aplica' : pct(v)) }] : [])];
  const sinTabla = !m.segmentos?.tablaCargada;
  raiz.appendChild(tarjeta('Ventas por segmento', opc({ id: 'sec-segmentos',
    nota: [`Segmento comercial del cliente (independiente de la línea de producto). Reglas en orden: marcador «-SFI» → tabla de homologación de Configuración → «/» en el nombre del cliente → resto. Las notas crédito conservan el segmento de su cliente.`,
      sinTabla ? 'Aún no se ha cargado la tabla de segmentos: solo aplican las reglas generales.' : '',
      hayCompSeg ? `Comparación con ${rangoTexto(c.pv.anterior)}.` : c.pv.motivo ? `Sin comparación: ${c.pv.motivo}.` : ''].filter(Boolean).join(' ') }),
  conVentas.length ? grafico({ id: 'ventas-segmentos', tipoInicial: 'torta', titulo: 'Ventas netas por segmento comercial', etiquetas: conVentas.map((r) => r.nombre),
    series: [{ nombre: 'Ventas netas', datos: conVentas.map((r) => r.valor), color: conVentas.map((r) => r.color) }],
    horizontal: true, alto: Math.max(200, Math.min(300, 70 + conVentas.length * 20)), ejeX: 'Segmento', maxPorciones: conVentas.length, alClic: (i) => detSeg(conVentas[i]) }) : null,
  tabla({ buscar: false, leyenda: 'Ventas por segmento comercial', columnas: colsSeg, filas: filasSeg, etiquetaFila: (r) => `Ver documentos de ${r.nombre}`, alClic: detSeg,
    acciones: h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.descargar({ nombre: 'ventas_por_segmento', hojas: [
      { nombre: 'Segmentos', columnas: hayCompSeg ? [...colsSeg, { id: 'motivo', titulo: 'Observación' }] : colsSeg, filas: filasSeg },
      { nombre: 'Clientes por segmento', columnas: COLS_SEGMENTO_CLIENTE, filas: ranking(items, (x) => x.terceroId, (x) => x.tercero).map((r) => ({ ...(m.segmentos?.clientes.get(r.id) || {}), ...r })) },
      { nombre: 'Documentos', columnas: COLS_VENTAS_DOC, filas: items }],
    extra: hayCompSeg ? [['Período de comparación', rangoTexto(c.pv.anterior)]] : [] }) }, 'Descargar Excel') })));

  // ---- Canal y serie
  const porSerie = [...agrupar(items, (x) => `${x.serie}|${x.tipoDoc}|${x.canal}`).values()].sort((a, b) => b.valor - a.valor);
  const rkCanal = ranking(items, (x) => x.canal, (x) => x.canal);
  raiz.appendChild(tarjeta('Ventas por serie y canal', opc({ nota: 'Interpretación de cada serie según Configuración. Las series «por confirmar» se muestran como tales.' }),
    graficoRanking({ id: 'ventas-canal', tipoInicial: 'torta', titulo: 'Ventas netas por canal (todas las series)', filas: rkCanal, color: COLORES.ventas, ejeX: 'Canal', serie: 'Ventas netas',
      alClic: (r) => det(`Ventas del canal ${r.nombre}`, 'Documentos del canal (facturas y notas crédito)', r.items, 'canal') }),
    tabla({ buscar: false, leyenda: 'Ventas por serie y canal', columnas: [
      { id: 'serie', titulo: 'Serie', valor: (g) => g.items[0].serie }, { id: 'tipo', titulo: 'Tipo', valor: (g) => TIPO_DOC[g.items[0].tipoDoc] },
      { id: 'canal', titulo: 'Canal', valor: (g) => g.items[0].canal }, { id: 'docs', titulo: 'Documentos', tipo: 'numero', valor: (g) => new Set(g.items.map((x) => x.docK)).size },
      { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda' }],
    filas: porSerie, alClic: (g) => det(`Serie ${g.items[0].serie} · ${g.items[0].canal}`, 'Documentos de la serie y canal', g.items, 'serie') })));

  // ---- Vendedores y productos
  if (m.ventas.tieneDetalle) {
    const rkV = ranking(lineas, (x) => x.vendedor, (x) => x.vendedor);
    const rkP = ranking(lineas, (x) => x.referencia, (x) => `${x.referencia} · ${x.descripcion}`);
    const sinVendedor = rkV.length === 1 && rkV[0].id === 'Sin vendedor';
    raiz.appendChild(h('div', { class: 'rejilla-2' },
      tarjeta('Ventas por vendedor', sinVendedor
        ? avisoCaja('No disponible: los archivos de ventas cargados no incluyen el vendedor. Se activará cuando un archivo traiga esa columna.', 'info')
        : [graficoRanking({ id: 'ventas-vendedores', titulo: 'Ventas netas por vendedor', filas: rkV, color: COLORES.ventas, ejeX: 'Vendedor', nombreResto: 'Demás vendedores', serie: 'Ventas netas',
          alClic: (r) => det(`Ventas de ${r.nombre}`, 'Líneas de venta del vendedor', r.items, 'vendedor') }),
        tabla({ leyenda: 'Ventas por vendedor', columnas: [{ id: 'nombre', titulo: 'Vendedor' }, { id: 'docs', titulo: 'Documentos', tipo: 'numero' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' }],
          filas: rkV, alClic: (r) => det(`Ventas de ${r.nombre}`, 'Líneas de venta del vendedor', r.items, 'vendedor') })]),
      tarjeta('Productos por valor', graficoRanking({ id: 'ventas-productos', titulo: 'Ventas netas por producto', filas: rkP, color: COLORES.ventas, ejeX: 'Producto', nombreResto: 'Demás productos', serie: 'Ventas netas',
        alClic: (r) => det(`Ventas de ${r.nombre}`, 'Líneas de venta del producto', r.items, 'producto') }),
      tabla({ leyenda: 'Productos por valor', columnas: [{ id: 'nombre', titulo: 'Producto' }, { id: 'valor', titulo: 'Ventas netas', tipo: 'moneda' }, { id: 'part', titulo: 'Participación', tipo: 'pct' }, { id: 'clase', titulo: 'Clase' }],
        filas: rkP, alClic: (r) => det(`Ventas de ${r.nombre}`, 'Líneas de venta del producto', r.items, 'producto') }))));
    if (unidades.length) {
      raiz.appendChild(tarjeta('Cantidades por unidad de medida', opc({ nota: 'Las cantidades de unidades de medida distintas no se suman entre sí.' }),
        tabla({ buscar: false, totales: false, columnas: [{ id: 'unidad', titulo: 'Unidad' }, { id: 'vendidas', titulo: 'Vendidas', tipo: 'numero' }, { id: 'devueltas', titulo: 'Devueltas', tipo: 'numero' }, { id: 'netas', titulo: 'Netas', tipo: 'numero' }], filas: unidades })));
    }
  } else {
    raiz.appendChild(tarjeta('Vendedores, productos y unidades', avisoCaja('No disponible: el archivo de ventas cargado tiene una fila por documento, sin vendedor, producto, línea ni cantidad. Estas secciones se activan al cargar el archivo de ventas por artículo.', 'info')));
  }

  // ---- Notas crédito
  raiz.appendChild(tarjeta('Detalle de devoluciones y notas crédito', opc({ id: 'sec-nc', nota: 'Documentos de series configuradas como nota crédito. Ya están restados dentro de las ventas netas.' }),
    tabla({ columnas: colsItems, filas: notas, ordenInicial: { id: 'fecha', dir: 'desc' }, leyenda: 'Notas crédito', alClic: (x) => ctx.registro(x) })));
}
