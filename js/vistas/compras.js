// Módulo de compras.
import { h } from '../util/dom.js';
import { variacion, pct, moneda, monedaCorta, mesLargo } from '../util/formato.js';
import { kpi, kpiPrincipal, tarjeta, opc, vacio, tabla, avisoCaja, avisoPlegable, notaPlegable, indiceSecciones, irASeccion, esMovil, MQ_MOVIL } from '../ui/componentes.js';
import { grafico, COLORES, colorCategoria, leyendaCobertura } from '../ui/graficos.js';
import { ranking, concentracion, agrupar, mesesDeRango, serieMensual, restarAnio, consultarCompras, filtrosParaRango, estadoCobertura, APLICA, textosGrupo, coberturaCompras, coberturaComprasDoc } from '../modelo/consultas.js';
import { ORDEN_CATEGORIAS, GRUPOS_COMPRA, ORDEN_GRUPOS, grupoDeSerie } from '../modelo/config_defecto.js';
import { comparativos, comparabilidadSinDetalle, COLS_COMPRAS_ITEM, COLS_COMPRAS_DOC, etiquetasMes, rangoTexto, graficoRanking } from './comunes.js';

const ordenCat = (a, b) => {
  const ia = ORDEN_CATEGORIAS.indexOf(a), ib = ORDEN_CATEGORIAS.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
};

// Filtros globales sin relación documentada con compras (se avisan al inicio de la vista).
const FILTROS_AJENOS = { cliente: 'Cliente', vendedor: 'Vendedor', banco: 'Banco', cuenta: 'Cuenta' };

// Los ajustes vienen en negativo y se comparan por magnitud: se redacta el sentido en palabras
// para no mostrar «−$ 153 M ▲ +$ 128 M», que se presta a confusión.
const textoAjustes = (v) => {
  if (v.abs === 0) return 'Sin cambio frente al período de comparación';
  const sentido = v.abs > 0 ? 'Aumentaron' : 'Disminuyeron';
  return `${sentido} ${monedaCorta(Math.abs(v.abs))}${v.pct !== null ? ` (${pct(Math.abs(v.pct))})` : ` · ${v.motivo}`}`;
};

let escuchaMovil = false;
let ctxActual = null;

// Secciones «Compras» y «Gastos»: la misma vista con el grupo fijo (ctx.f.grupo lo pone la sección, según la serie del
// documento en Configuración → Series de documentos de compra).
export function render(raiz, ctx) {
  const { m, f } = ctx;
  const T = textosGrupo(f.grupo);
  const esGastos = f.grupo === 'gastos';
  const otro = esGastos ? 'Compras' : 'Gastos';
  const seriesDe = (g) => Object.entries(ctx.config.series_compras || {}).filter(([s]) => grupoDeSerie(s, ctx.config) === g).map(([s]) => s);
  // En celular la base de cálculo queda resumida en una línea (lo esencial) y se despliega al tocarla.
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, T.titulo),
    notaPlegable(`Base de cálculo: importe sin IVA por referencia. ${esGastos ? 'Los gastos no equivalen' : 'Las compras no equivalen'} a pagos ni a costo de ventas.`,
      `Fuente: archivo de detalle por referencia. Esta sección muestra solo los documentos de las series del grupo «${GRUPOS_COMPRA[f.grupo] || T.titulo}» (${seriesDe(f.grupo).join(', ') || 'ninguna configurada'}), según Configuración → Series de documentos de compra, incluidas sus devoluciones y notas. ${esGastos ? 'Las compras de inventario' : 'Los gastos'} están en la sección «${otro}». Los documentos que no aparecen en el detalle se incluyen con su base imponible en «Sin detalle de líneas». No se calcula margen.`)));
  if (!m.compras.items.length && !m.compras.sinFactura.length) { raiz.appendChild(vacio('No hay compras ni gastos publicados.')); return; }
  // Al cruzar el ancho de celular se vuelve a dibujar la vista (el gráfico cambia de formato). Un solo oyente por sesión.
  ctxActual = ctx;
  if (!escuchaMovil && window.matchMedia) {
    escuchaMovil = true;
    window.matchMedia(MQ_MOVIL).addEventListener?.('change', () => { if (/^#\/(compras|gastos)/.test(location.hash)) ctxActual.setFiltros({}); });
  }

  // Documentos de series sin grupo: no figuran ni en Compras ni en Gastos. Se avisa para no perderlos de vista.
  const sinGrupo = consultarCompras(m, { ...f, grupo: 'sin_grupo' }).items;
  if (sinGrupo.length) {
    const series = [...new Set(sinGrupo.map((x) => x.serie).filter(Boolean))].sort();
    raiz.appendChild(h('div', { class: 'caja caja-aviso', role: 'note' },
      `${new Set(sinGrupo.map((x) => x.docK)).size.toLocaleString('es-CO')} documento(s) de series sin grupo asignado (${series.join(', ') || 'sin serie'}), por ${monedaCorta(sinGrupo.reduce((a, x) => a + x.valor, 0))}, no se muestran ni en Compras ni en Gastos. Asigne su grupo en Configuración → Series de documentos de compra. `,
      h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.detalle({ titulo: 'Documentos de series sin grupo', formula: 'Líneas de documentos cuya serie no tiene grupo en Configuración', columnas: COLS_COMPRAS_ITEM, filas: sinGrupo, nombre: 'sin_grupo' }) }, 'Ver documentos')));
  }

  const ajenos = Object.keys(FILTROS_AJENOS).filter((k) => f[k] && !APLICA[k].includes('compras'));
  if (ajenos.length) {
    raiz.appendChild(avisoCaja(`${ajenos.length === 1 ? 'El filtro' : 'Los filtros'} de ${ajenos.map((k) => FILTROS_AJENOS[k].toLowerCase()).join(' y ')} no ${ajenos.length === 1 ? 'aplica' : 'aplican'} a compras: no existe una relación documentada con las compras, así que las cifras de esta sección no ${ajenos.length === 1 ? 'lo consideran' : 'los consideran'}.`, 'info'));
  }

  const c = comparativos(m, f);
  const mc = c.mc, ant = c.mcAnt;
  const items = c.cc.items;
  const hayComparacion = !!(c.pc.anterior && !c.motivoC);
  // Sin cobertura en el período, las cifras no están disponibles (no son cero).
  const nd = (v) => (c.rc ? v : null);
  const ivC = coberturaCompras(m, f.grupo);

  // ---- Documentos en la selección
  // Con filtros de categoría, referencia o línea, un documento puede quedar solo en parte dentro de la selección.
  // «Valor en la selección» suma sus líneas que cumplen los filtros (su total coincide con las compras netas);
  // «Valor del documento» conserva el valor completo. Si ningún documento queda partido, se muestra una sola columna.
  const valorSel = new Map();
  for (const x of items) valorSel.set(x.docK, (valorSel.get(x.docK) || 0) + x.valor);
  const kSel = new Set(items.map((x) => x.k));
  const esParcial = (d) => Math.abs((valorSel.get(d.docK) ?? 0) - d.valor) > 0.5;
  const colsDoc = (lista, sinProveedor = false) => {
    const base = sinProveedor ? COLS_COMPRAS_DOC.filter((col) => col.id !== 'tercero') : COLS_COMPRAS_DOC;
    if (!lista.some(esParcial)) return base;
    return base.flatMap((col) => (col.id === 'valor'
      ? [{ id: 'valorSel', titulo: 'Valor en la selección', tipo: 'moneda', resumen: true, destacada: true, valor: (d) => valorSel.get(d.docK) ?? null }, { ...col, titulo: 'Valor del documento', destacada: false }]
      : col.id === 'impuestos' ? [{ ...col, titulo: 'IVA del documento' }] : [col]));
  };
  const notaParcial = (lista) => {
    const n = lista.filter(esParcial).length;
    return n ? `${n.toLocaleString('es-CO')} de ${lista.length.toLocaleString('es-CO')} documento${lista.length === 1 ? '' : 's'} ${n === 1 ? 'tiene' : 'tienen'} líneas fuera de los filtros activos. «Valor en la selección» suma solo las líneas que cumplen los filtros (su total coincide con las compras netas); «Valor del documento» es el valor completo.` : null;
  };
  const colEnSel = { id: 'enSel', titulo: 'En la selección', valor: (x) => (kSel.has(x.k) ? 'Sí' : 'No') };
  const conEnSel = (cols) => cols.flatMap((col) => (col.id === 'valor' ? [colEnSel, col] : [col]));

  // ---- Detalles y recorrido documento → líneas → origen
  const det = (titulo, formula, filas, nombre, columnas = COLS_COMPRAS_ITEM, alClic = null, acciones = null, nota = null) => ctx.detalle({ titulo, formula, columnas, filas, nombre, alClic, acciones, nota });
  // El indicador solo se puede pulsar si hay registros que lo componen (un detalle vacío no aporta).
  const detSi = (filas, abrir) => (filas.length ? abrir : null);
  // Un documento siempre abre sus líneas (todas, como su valor); desde ahí se consulta el registro de origen del documento.
  // Si parte del documento queda fuera de los filtros, cada línea indica si está en la selección.
  const abrirDocumento = (d) => {
    const cols = COLS_COMPRAS_ITEM.filter((col) => col.id !== 'doc' && col.id !== 'tercero');
    const parcial = esParcial(d);
    det(`Documento ${d.serie}-${d.numero} · ${d.tercero}`, 'Σ valor sin IVA de las líneas del documento (todas, también las que queden fuera de los filtros)',
      m.compras.items.filter((x) => x.docK === d.docK), 'documento', parcial ? conEnSel(cols) : cols, null,
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.registro(d) }, 'Ver origen del documento'),
      parcial ? `Parte de este documento queda fuera de los filtros activos: en la selección suma ${moneda(valorSel.get(d.docK) ?? 0)} de ${moneda(d.valor)}. La columna «En la selección» indica cada línea.` : null);
  };
  const etiquetaDoc = (d) => `Ver líneas del documento ${d.serie}-${d.numero}${d.tercero ? ` de ${d.tercero}` : ''}`;
  const detDocs = (titulo, formula, filas, nombre, sinProveedor = false) => ctx.detalle({ titulo, formula, filas, nombre,
    columnas: colsDoc(filas, sinProveedor), alClic: abrirDocumento, nota: notaParcial(filas), etiquetaFila: etiquetaDoc });
  const descargar = (nombre, tituloTabla, hojas, extra = []) => (filas, { busqueda }) => ctx.descargar({ nombre, hojas: hojas(filas),
    extra: [['Tabla', tituloTabla], ['Búsqueda dentro de la tabla', busqueda || 'Ninguna'], ['Registros', String(filas.length)], ...extra] });
  const lineasDe = (filas) => filas.flatMap((r) => r.items);

  const ajustes = items.filter((x) => x.tipoDoc === 'ajuste');
  const brutasItems = items.filter((x) => x.tipoDoc !== 'ajuste');
  const sinDet = items.filter((x) => x.sinLineas);
  const ksDocs = new Set(items.map((x) => x.docK));
  const docs = m.compras.docs.filter((d) => ksDocs.has(d.docK));
  // El cruce documento ↔ detalle solo es posible donde hay archivo por documento; si no lo hay, el dato no está disponible (no es cero).
  const cobDoc = c.rc ? estadoCobertura(coberturaComprasDoc(m, f.grupo), c.rc.desde, c.rc.hasta).estado : 'sin';

  // ---- Índice de secciones
  const secciones = [{ id: 'sec-indicadores', nombre: 'Indicadores' }, c.rc ? { id: 'sec-evolucion', nombre: 'Evolución' } : null,
    { id: 'sec-categorias', nombre: 'Categorías' }, { id: 'sec-proveedores', nombre: 'Proveedores' }, { id: 'sec-referencias', nombre: 'Referencias' },
    // Las entradas de almacén sin factura son de inventario: solo se muestran en Compras.
    { id: 'sec-documentos', nombre: 'Documentos' }, esGastos ? null : { id: 'sec-sin-factura', nombre: 'Entradas sin factura' }].filter(Boolean);
  const pre = esGastos ? 'gastos' : 'compras'; // prefijo de los archivos descargados
  const docTxt = esGastos ? 'Documentos de gasto' : 'Documentos de compra';
  raiz.appendChild(indiceSecciones(secciones));

  // ---- Indicadores: compras netas como cifra principal y su desglose; la comparación se explica una sola vez.
  const textoComparacion = hayComparacion
    ? `Variaciones frente a ${rangoTexto(c.pc.anterior)}, el mismo tramo del año anterior.${c.pc.cobAnterior?.estado === 'parcial' ? ' Ese período tiene datos incompletos.' : ''}`
    : c.pc.anterior ? `Sin comparación: no hay compras publicadas entre ${rangoTexto(c.pc.anterior)}.` : `Sin comparación: ${(c.motivoC || 'no hay período de comparación').toLowerCase()}.`;
  const vr = (a, b, o) => (hayComparacion ? variacion(a, b ?? null, o) : null);
  // Documentos sin detalle de líneas identificables en un período y no en el otro: se avisa y se da la variación sin ellos.
  const compSin = hayComparacion ? comparabilidadSinDetalle(m, c.rc, c.pc.anterior, mc, ant, undefined, f.grupo) : null;
  const catSinDetalle = m.compras.items.find((x) => x.sinLineas)?.categoria;
  const nDocSin = new Set(sinDet.map((x) => x.docK)).size;
  const parcialDoc = cobDoc === 'parcial' ? ' El archivo por documento cubre solo parte del período.' : '';
  const notaSinDetalle = cobDoc === 'sin'
    ? h('p', { class: 'nota' }, h('strong', null, 'Documentos sin detalle de líneas: no disponible. '), 'No hay archivo de compras por documento para este período, así que no se puede verificar si hay documentos fuera del detalle.')
    : h('p', { class: 'nota' }, h('strong', null, 'Documentos sin detalle de líneas: '),
      nDocSin ? [`${nDocSin.toLocaleString('es-CO')} documento${nDocSin === 1 ? '' : 's'} (${monedaCorta(mc.sinDetalle)}) se incluyen con su base imponible porque no están en el detalle por referencia.${parcialDoc} `,
        h('button', { type: 'button', class: 'btn-enlace', onclick: () => det('Documentos sin detalle de líneas', 'Σ base imponible (archivo por documento) de los documentos que no aparecen en el detalle por referencia', sinDet, 'sin_detalle') }, 'Ver documentos')]
        : `ninguno; todos los documentos del archivo por documento tienen detalle de líneas.${parcialDoc}`);

  // Sin grupo fijo (no ocurre en las secciones Compras y Gastos), compras de inventario y gastos se muestran por separado
  // antes del total; la cifra abre el detalle que la compone.
  const grupoKpi = (g) => {
    const its = items.filter((x) => (x.grupo || 'sin_grupo') === g);
    const v = nd(mc.grupos[g]?.netas ?? 0);
    const Tg = textosGrupo(g);
    const series = seriesDe(g);
    return kpi({ titulo: `${Tg.netas} sin IVA`, valor: v, color: g === 'gastos' ? 'gastos' : g === 'compras' ? 'compras' : 'neutro',
      variacion: vr(v, ant ? (ant.grupos[g]?.netas ?? 0) : null),
      sub: `${mc.netas ? pct(v / mc.netas) : '—'} del total · ajustes ${monedaCorta(mc.grupos[g]?.ajustes ?? 0)}`,
      ayuda: g === 'sin_grupo' ? 'Documentos de series que no tienen grupo asignado en Configuración → Series de documentos de compra.'
        : `Documentos de las series ${series.join(', ') || '—'} (grupo «${GRUPOS_COMPRA[g]}» en Configuración), incluidas sus devoluciones y notas.`,
      alClic: its.length ? () => det(Tg.netas, `Líneas de documentos cuya serie está en el grupo «${GRUPOS_COMPRA[g]}» (brutas + ajustes)`, its, `${g}_netos`) : null });
  };
  const gruposPresentes = ORDEN_GRUPOS.filter((g) => mc.grupos[g] || ant?.grupos[g]);
  raiz.appendChild(h('section', { class: 'bloque-kpis', id: 'sec-indicadores', 'aria-label': `Indicadores de ${T.nombre}` },
    // Tarjetas compactas primero; la explicación del período de comparación (variaciones en la ficha de cada tarjeta), debajo.
    !f.grupo && gruposPresentes.length ? h('div', { class: 'kpis kpis-grupos' }, gruposPresentes.map(grupoKpi)) : null,
    h('div', { class: 'kpis kpis-compras' },
      kpiPrincipal({ titulo: `${T.netas} sin IVA`, valor: nd(mc.netas), color: f.grupo === 'gastos' ? 'gastos' : 'compras', variacion: vr(mc.netas, ant?.netas),
        ayuda: `${T.brutas} + ajustes (los ajustes vienen en negativo).`, alClic: detSi(items, () => det(T.netas, `${T.brutas} + ajustes (negativos)`, items, `${pre}_netas`)),
        desglose: [
          { titulo: T.brutas, icono: esGastos ? 'gastos' : 'compras', nota: 'Facturas y documentos soporte', valor: nd(mc.brutas), variacion: vr(mc.brutas, ant?.brutas),
            alClic: detSi(brutasItems, () => det(T.brutas, 'Σ importe sin IVA de facturas y documentos soporte', brutasItems, `${pre}_brutas`)) },
          { titulo: T.ajustes, icono: 'ajuste', nota: 'Devoluciones y notas (series de ajuste)', valor: nd(mc.ajustes), variacion: vr(mc.ajustes, ant?.ajustes, { magnitud: true }), textoVar: textoAjustes,
            alClic: detSi(ajustes, () => det(T.ajustes, 'Documentos de series de ajuste (valores negativos)', ajustes, `ajustes_${pre}`)) },
        ] }),
      kpi({ titulo: docTxt, valor: nd(mc.documentos), tipo: 'numero', icono: 'historial', variacion: vr(mc.documentos, ant?.documentos),
        sub: docs.some(esParcial) ? `${docs.filter(esParcial).length.toLocaleString('es-CO')} con líneas fuera de los filtros` : null,
      alClic: detSi(docs, () => detDocs(docTxt, `Documentos con ${T.nombre} en la selección (clic en un documento para ver sus líneas)`, docs, `${pre}_documentos`)) }),
      kpi({ titulo: `Proveedores con ${T.nombre}`, valor: nd(mc.proveedores), tipo: 'numero', icono: 'personas', variacion: vr(mc.proveedores, ant?.proveedores),
        alClic: mc.proveedores ? () => irASeccion('sec-proveedores') : null })),
    h('p', { class: 'linea-comparacion' }, textoComparacion),
    compSin ? avisoPlegable(compSin.resumen, compSin.explicacion) : null,
    notaSinDetalle));

  // ---- Evolución: sin filtro de grupo, compras y gastos apilados; con un grupo elegido, por categoría.
  if (c.rc) {
    const meses = mesesDeRango(c.rc.desde, c.rc.hasta, f.mes);
    const cats = [...new Set(items.map((x) => x.categoria))].sort(ordenCat);
    const total = serieMensual(items, meses, ivC);
    const porGrupo = !f.grupo;
    const gruposItems = ORDEN_GRUPOS.filter((g) => items.some((x) => (x.grupo || 'sin_grupo') === g));
    const colorGrupo = (g) => (g === 'gastos' ? COLORES.gastos : g === 'compras' ? COLORES.compras : COLORES.neutro);
    // En celular, nueve categorías apiladas dejan una leyenda tan alta como el gráfico: con un grupo elegido se muestra
    // el total del mes y el reparto por categoría queda en la tabla de categorías, justo debajo.
    const movil = esMovil();
    const series = porGrupo
      ? gruposItems.map((g) => {
        const s = serieMensual(items.filter((x) => (x.grupo || 'sin_grupo') === g), meses, ivC);
        return { nombre: textosGrupo(g).netas, grupo: g, datos: s.map((x) => x.valor), color: colorGrupo(g), pila: 'a' };
      })
      : movil
        ? [{ nombre: T.netas, datos: total.map((x) => x.valor), color: f.grupo === 'gastos' ? COLORES.gastos : COLORES.compras }]
        : cats.map((cat, i) => {
          const s = serieMensual(items.filter((x) => x.categoria === cat), meses, ivC);
          return { nombre: cat, categoria: cat, datos: s.map((x) => x.valor), color: colorCategoria(cat, i), pila: 'a' };
        });
    const apilado = porGrupo || !movil;
    const todas = consultarCompras(m, { ...f, anio: '', mes: '', desde: '', hasta: '' }).items;
    const mesesAnt = meses.map((ym) => restarAnio(`${ym}-01`).slice(0, 7));
    const ant12 = serieMensual(todas, mesesAnt, ivC);
    if (ant12.some((x) => x.valor !== null)) series.push({ nombre: 'Total mismo mes año anterior', anterior: true, datos: ant12.map((x) => x.valor), color: f.grupo === 'gastos' ? COLORES.gastosAnt : COLORES.comprasAnt, tipo: 'line' });
    // Clic en un segmento: ese grupo (o categoría) en ese mes. Clic en un punto de la línea: el mismo mes del año anterior.
    // Clic en otra zona de la columna: todo el mes.
    const alClicMes = (i, ds) => {
      const ym = meses[i];
      const s = ds === null || ds === undefined ? null : series[ds];
      if (s?.anterior) {
        const ymA = mesesAnt[i];
        det(`${T.titulo} de ${mesLargo(ymA)} (mismo mes del año anterior)`, `Σ valor sin IVA de las líneas con fecha en ${mesLargo(ymA)}`, todas.filter((x) => x.ym === ymA), `${pre}_mes_anterior`);
      } else if (s?.grupo) {
        det(`${s.nombre} · ${mesLargo(ym)}`, `Σ valor sin IVA de las líneas del grupo «${GRUPOS_COMPRA[s.grupo]}» con fecha en ${mesLargo(ym)}`,
          items.filter((x) => x.ym === ym && (x.grupo || 'sin_grupo') === s.grupo), `${pre}_mes_grupo`);
      } else if (s?.categoria) {
        det(`${s.categoria} · ${mesLargo(ym)}`, `Σ valor sin IVA de las líneas clasificadas como ${s.categoria} con fecha en ${mesLargo(ym)}`,
          items.filter((x) => x.ym === ym && x.categoria === s.categoria), `${pre}_mes_categoria`);
      } else {
        det(`${T.titulo} de ${mesLargo(ym)}`, `Σ valor sin IVA de las líneas con fecha en ${mesLargo(ym)}`, items.filter((x) => x.ym === ym), `${pre}_mes`);
      }
    };
    // Un solo título visible (el de la tarjeta); el del gráfico queda para lectores de pantalla.
    const tituloGraf = porGrupo ? 'Compras y gastos netos por mes' : movil ? `${T.netas} por mes` : `${T.netas} por mes y categoría`;
    const notaClic = porGrupo
      ? `${movil ? 'Toque' : 'Pulse'} un segmento para ver ese grupo en el mes, o la zona sobre la barra para ver todo el mes. Para ver el reparto por categoría, elija «Compras» o «Gastos» arriba.`
      : movil ? `Toque una barra para ver el mes. El reparto por categoría está en «${T.titulo} por categoría».` : 'Pulse un segmento para ver esa categoría en el mes, o la zona sobre la barra para ver todo el mes.';
    raiz.appendChild(tarjeta(tituloGraf, opc({ id: 'sec-evolucion' }), grafico({ id: `${pre}-evolucion`, titulo: tituloGraf, tituloVisible: false, etiquetas: etiquetasMes(meses), series, apilado, alto: movil ? 260 : 320,
      alClic: alClicMes, totales: apilado,
      nota: [notaClic, apilado && !movil ? 'La cifra sobre cada columna es el total del mes (sin la línea del año anterior).' : '', leyendaCobertura(total),
        ant12.every((x) => x.valor === null) ? `No hay ${T.nombre} del año anterior para comparar en estos meses.` : '',
        compSin && !porGrupo && cats.includes(catSinDetalle) && ant12.some((x) => x.valor !== null)
          ? `«${catSinDetalle}» no tiene equivalente en la línea del año anterior: la cobertura del archivo por documento es distinta (ver aviso de cobertura).` : ''].filter(Boolean).join(' ') })));
  }

  // ---- Categorías (las columnas de comparación solo aparecen si hay período de comparación con datos)
  const itemsAnt = hayComparacion ? consultarCompras(m, filtrosParaRango(f, c.pc.anterior)).items : null;
  const gAct = agrupar(items, (x) => x.categoria);
  const gAnt = itemsAnt ? agrupar(itemsAnt, (x) => x.categoria) : new Map();
  const totalAct = items.reduce((a, x) => a + x.valor, 0);
  // Si la cobertura del archivo por documento difiere, «Sin detalle de líneas» no se compara: su base queda «No disponible»
  // y los totales de comparación y variación la excluyen (coinciden con la variación sin esos documentos del aviso).
  const filasCat = [...new Set([...gAct.keys(), ...gAnt.keys()])].sort(ordenCat).map((cat) => {
    const a = gAct.get(cat)?.valor ?? 0;
    const noComparable = !!compSin && cat === catSinDetalle;
    const b = itemsAnt && !noComparable ? (gAnt.get(cat)?.valor ?? 0) : null;
    const v = variacion(a, b);
    const its = gAct.get(cat)?.items || [];
    const enGrupo = (g) => its.filter((x) => (x.grupo || 'sin_grupo') === g).reduce((s, x) => s + x.valor, 0);
    return { categoria: cat, valor: a, part: totalAct ? a / totalAct : null, anterior: b, varAbs: v.abs, varPct: v.pct,
      vCompras: enGrupo('compras'), vGastos: enGrupo('gastos'), vSinGrupo: enGrupo('sin_grupo'),
      motivo: noComparable ? 'No comparable: cobertura distinta del archivo por documento' : v.motivo, noComparable, items: its,
      regla: its[0]?.regla || '' };
  });
  // Sin filtro de grupo, cada categoría muestra cuánto viene de compras y cuánto de gastos (una categoría puede tener ambos).
  const hayGrupo = (g) => !f.grupo && items.some((x) => (x.grupo || 'sin_grupo') === g);
  const colsGrupoCat = [
    hayGrupo('compras') ? { id: 'vCompras', titulo: 'De compras', tipo: 'moneda', movil: false } : null,
    hayGrupo('gastos') ? { id: 'vGastos', titulo: 'De gastos', tipo: 'moneda', movil: false } : null,
    hayGrupo('sin_grupo') ? { id: 'vSinGrupo', titulo: 'Sin grupo', tipo: 'moneda', movil: false } : null].filter(Boolean);
  const colsCat = [
    { id: 'categoria', titulo: 'Categoría', principal: true }, ...colsGrupoCat, { id: 'valor', titulo: T.netas, tipo: 'moneda', destacada: true }, { id: 'part', titulo: 'Participación', tipo: 'pct', total: true, barra: true },
    ...(hayComparacion ? [
      { id: 'anterior', titulo: 'Período de comparación', tipo: 'moneda', movil: false }, { id: 'varAbs', titulo: 'Variación', tipo: 'moneda', signo: true },
      { id: 'varPct', titulo: 'Variación %', tipo: 'pct', signo: (v, r) => (r.noComparable ? null : v), formato: (v, r) => (r.noComparable ? 'No comparable' : v === null ? 'Base cero: no aplica' : pct(v)) }] : [])];
  const notaCatSin = compSin && filasCat.some((r) => r.noComparable)
    ? ` «${catSinDetalle}» no se compara porque el archivo por documento no cubre igual los dos períodos; los totales de comparación y de variación la excluyen.` : '';
  raiz.appendChild(tarjeta(`${T.titulo} por categoría`, opc({ id: 'sec-categorias',
    nota: `Clasificación por reglas editables en Configuración (prefijo de la referencia: cuenta PUC o código de artículo). La categoría describe qué se compró; el grupo (compras o gastos) depende de la serie del documento.${colsGrupoCat.length ? ' Las columnas «De compras» y «De gastos» reparten cada categoría por grupo.' : ''} ${hayComparacion ? `Comparación con ${rangoTexto(c.pc.anterior)}.` : textoComparacion}${notaCatSin}` }),
  graficoRanking({ id: `${pre}-categorias`, titulo: `${T.netas} por categoría`, filas: filasCat, etiqueta: (r) => r.categoria, colorDe: (r) => colorCategoria(r.categoria, filasCat.indexOf(r)),
    ejeX: 'Categoría', serie: T.netas, alClic: (r) => r.items.length && det(`${T.titulo}: ${r.categoria}`, `Σ valor sin IVA de las líneas clasificadas como ${r.categoria} en el período y filtros activos`, r.items, 'categoria') }),
  tabla({ buscar: false, leyenda: `${T.titulo} por categoría`, columnas: colsCat, filas: filasCat, etiquetaFila: (r) => `Ver líneas de ${r.categoria}`,
    alClic: (r) => r.items.length && det(`${T.titulo}: ${r.categoria}`, `Σ valor sin IVA de las líneas clasificadas como ${r.categoria} en el período y filtros activos`, r.items, 'categoria'),
    alDescargar: descargar(`${pre}_categorias`, `${T.titulo} por categoría`, (filas) => [
      { nombre: 'Categorías', columnas: hayComparacion ? [...colsCat, { id: 'motivo', titulo: 'Observación' }] : colsCat, filas },
      { nombre: 'Detalle', columnas: COLS_COMPRAS_ITEM, filas: lineasDe(filas) }], compSin ? [['Cobertura', compSin.texto]] : []) })));

  // ---- Proveedores
  const rk = ranking(items, (x) => x.terceroId, (x) => x.tercero);
  const con = concentracion(rk);
  const colsProv = [
    { id: 'pos', titulo: '#', tipo: 'numero', total: false }, { id: 'nombre', titulo: 'Proveedor', principal: true },
    !f.grupo ? { id: 'grupos', titulo: 'Grupo', valor: (r) => ORDEN_GRUPOS.filter((g) => r.items.some((x) => (x.grupo || 'sin_grupo') === g)).map((g) => GRUPOS_COMPRA[g].split(' (')[0]).join(' y ') } : null,
    { id: 'cats', titulo: 'Categorías', valor: (r) => [...new Set(r.items.map((x) => x.categoria))].sort(ordenCat).join(', ') },
    { id: 'docs', titulo: 'Documentos', tipo: 'numero' }, { id: 'valor', titulo: T.netas, tipo: 'moneda', destacada: true },
    { id: 'part', titulo: 'Participación', tipo: 'pct', barra: true }, { id: 'acum', titulo: 'Acumulado', tipo: 'pct', movil: false }, { id: 'clase', titulo: 'Clase', insignia: 'abc' }].filter(Boolean);
  raiz.appendChild(tarjeta(`Proveedores por valor (${T.nombre})`, opc({ id: 'sec-proveedores', nota: `Clasificación ABC: A = proveedores que acumulan el primer 80 % de ${T.netas.toLowerCase()}; B = hasta 95 %; C = resto.` }),
    h('div', { class: 'mini-kpis' },
      h('div', null, h('span', null, 'Principal proveedor'), h('strong', null, pct(con.top1))),
      h('div', null, h('span', null, '5 principales'), h('strong', null, pct(con.top5))),
      h('div', null, h('span', null, '10 principales'), h('strong', null, pct(con.top10))),
      h('div', null, h('span', null, 'Proveedores'), h('strong', null, rk.length.toLocaleString('es-CO')))),
    graficoRanking({ id: `${pre}-proveedores`, titulo: `${T.netas} por proveedor`, filas: rk, color: esGastos ? COLORES.gastos : COLORES.compras, ejeX: 'Proveedor', nombreResto: 'Demás proveedores', serie: T.netas,
      alClic: (r) => { const ks = new Set(r.items.map((x) => x.docK)); detDocs(`Documentos de ${r.nombre}`, `${docTxt} del proveedor (clic en un documento para ver sus líneas)`, m.compras.docs.filter((d) => ks.has(d.docK) && (!f.grupo || d.grupo === f.grupo)), 'proveedor_documentos', true); } }),
    tabla({ leyenda: `Proveedores por valor (${T.nombre})`, columnas: colsProv, filas: rk, resumenMovil: 5, etiquetaFila: (r) => `Ver documentos de ${r.nombre}`,
      alClic: (r) => {
        const ks = new Set(r.items.map((x) => x.docK));
        // El modal ya es de un solo proveedor: la columna «Proveedor» se omite en pantalla.
        detDocs(`Documentos de ${r.nombre}`, `${docTxt} del proveedor (clic en un documento para ver sus líneas)`, m.compras.docs.filter((d) => ks.has(d.docK) && (!f.grupo || d.grupo === f.grupo)), 'proveedor_documentos', true);
      },
      alDescargar: descargar(`${pre}_proveedores`, `Proveedores por valor (${T.nombre})`, (filas) => [
        { nombre: 'Proveedores', columnas: colsProv, filas }, { nombre: 'Detalle', columnas: COLS_COMPRAS_ITEM, filas: lineasDe(filas) }]) })));

  // ---- Referencias
  const conRef = items.filter((x) => x.referencia);
  const rkR = ranking(conRef, (x) => x.referencia, (x) => x.descripcion);
  const colsRef = [
    { id: 'id', titulo: 'Referencia' }, { id: 'nombre', titulo: 'Descripción', principal: true },
    { id: 'categoria', titulo: 'Categoría', valor: (r) => r.items[0].categoria },
    { id: 'unidades', titulo: 'Unidades', tipo: 'numero', total: false, valor: (r) => (r.items.some((x) => typeof x.unidades === 'number') ? r.items.reduce((a, x) => a + (x.unidades || 0), 0) : null) },
    { id: 'valor', titulo: T.netas, tipo: 'moneda', destacada: true }, { id: 'part', titulo: 'Participación', tipo: 'pct', barra: true }, { id: 'clase', titulo: 'Clase', insignia: 'abc' }];
  raiz.appendChild(tarjeta(`${T.titulo} por referencia`, opc({ id: 'sec-referencias',
    nota: 'La referencia puede ser un código de artículo (mercancía, materias primas, empaque) o una cuenta contable (gastos, servicios, activos). Las unidades se muestran por referencia y no se suman entre referencias, porque el archivo no informa la unidad de medida.' }),
  graficoRanking({ id: `${pre}-referencias`, titulo: `${T.netas} por referencia`, filas: rkR, etiqueta: (r) => `${r.id} · ${r.nombre}`, color: esGastos ? COLORES.gastos : COLORES.compras, ejeX: 'Referencia', nombreResto: 'Demás referencias', serie: T.netas,
    alClic: (r) => det(`${T.titulo} de ${r.id}`, `Σ valor sin IVA de las líneas de la referencia ${r.id} en el período y filtros activos`, r.items, 'referencia') }),
  tabla({ leyenda: `${T.titulo} por referencia`, columnas: colsRef, filas: rkR, resumenMovil: 5, etiquetaFila: (r) => `Ver líneas de la referencia ${r.id}: ${r.nombre}`,
    alClic: (r) => det(`${T.titulo} de ${r.id}`, `Σ valor sin IVA de las líneas de la referencia ${r.id} en el período y filtros activos`, r.items, 'referencia'),
    alDescargar: descargar(`${pre}_referencias`, `${T.titulo} por referencia`, (filas) => [
      { nombre: 'Referencias', columnas: colsRef, filas }, { nombre: 'Detalle', columnas: COLS_COMPRAS_ITEM, filas: lineasDe(filas) }]) })));

  // ---- Documentos y diferencias detalle vs documento
  const conDif = docs.filter((d) => typeof d.diferencia === 'number' && Math.abs(d.diferencia) > 1);
  const parcialDocs = notaParcial(docs);
  raiz.appendChild(tarjeta('Detalle por documento', opc({ id: 'sec-documentos',
    nota: `Valor = suma del detalle por referencia; si el documento no tiene detalle, su base imponible. Pulse un documento para ver sus líneas y su registro de origen. ${conDif.length ? `${conDif.length} documento(s) con diferencia entre el detalle y el archivo por documento (suma ${monedaCorta(conDif.reduce((a, d) => a + d.diferencia, 0))}).` : 'Sin diferencias entre detalle y documento en la selección.'}${parcialDocs ? ` ${parcialDocs}` : ''}` }),
  conDif.length ? h('p', null, h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => detDocs('Documentos con diferencia detalle − documento', 'Suma del detalle − base del archivo por documento (|diferencia| > $ 1)', conDif, 'diferencias_compras') }, `Ver ${conDif.length} documento(s) con diferencia`)) : null,
  tabla({ columnas: colsDoc(docs), filas: docs, ordenInicial: { id: 'fecha', dir: 'desc' }, leyenda: `Documentos (${T.nombre})`, alClic: abrirDocumento, resumenMovil: 5, etiquetaFila: etiquetaDoc,
    alDescargar: descargar(`${pre}_documentos`, 'Detalle por documento', (filas) => {
      const ks = new Set(filas.map((d) => d.docK));
      const parcial = filas.some(esParcial);
      // Hoja de líneas: todas las de cada documento; si alguno queda partido, cada línea indica si está en la selección.
      return [{ nombre: 'Documentos', columnas: colsDoc(filas), filas },
        { nombre: 'Líneas', columnas: parcial ? conEnSel(COLS_COMPRAS_ITEM) : COLS_COMPRAS_ITEM, filas: m.compras.items.filter((x) => ks.has(x.docK)) }];
    }) })));

  // ---- Entradas sin factura (de inventario: solo en Compras)
  if (esGastos) return;
  const sf = c.cc.sinFactura;
  raiz.appendChild(tarjeta('Entradas de almacén sin factura', opc({ id: 'sec-sin-factura',
    nota: 'Registros del detalle sin número de factura (series de entrada con número −1). No se suman a las compras para no duplicar la factura posterior; se muestran como referencia.' }),
  sf.length ? tabla({ columnas: COLS_COMPRAS_ITEM, filas: sf, leyenda: 'Entradas sin factura', alClic: (x) => ctx.registro(x), resumenMovil: 5,
    etiquetaFila: (x) => `Ver registro de origen: ${x.descripcion || x.referencia || 'entrada'} · ${x.tercero || ''}`.replace(/ · $/, ''),
    alDescargar: descargar('entradas_sin_factura', 'Entradas de almacén sin factura', (filas) => [{ nombre: 'Entradas sin factura', columnas: COLS_COMPRAS_ITEM, filas }]) })
    : vacio('No hay entradas sin factura en la selección.')));
}
