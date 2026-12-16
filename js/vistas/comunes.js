// Definiciones compartidas por las vistas.
import { h } from '../util/dom.js';
import { GRUPOS_COMPRA } from '../modelo/config_defecto.js';
import { fecha, mesCorto, monedaCorta, pct, numero, variacion, textoVariacion } from '../util/formato.js';
import { grafico } from '../ui/graficos.js';
import { consultarVentas, consultarCompras, metricasVentas, metricasCompras, periodoComparacion, filtrosParaRango, rangoEfectivo, rangoFiltro, diasCubiertos, coberturaCompras, coberturaComprasDoc, textosGrupo } from '../modelo/consultas.js';

export const TIPO_DOC = {
  factura: 'Factura', nota_credito: 'Nota crédito', documento_soporte: 'Documento soporte', ajuste: 'Ajuste / devolución',
  sin_factura: 'Entrada sin factura', otro: 'Otro',
};

// En celular, archivo y fila de origen no se muestran en cada tarjeta: se consultan al abrir el registro (y van en la descarga).
const origenCols = [
  { id: 'archivo', titulo: 'Archivo de origen', valor: (x) => x.origen?.archivo || '', ancho: 30, movil: false },
  { id: 'fila', titulo: 'Fila', tipo: 'numero', total: false, valor: (x) => x.origen?.fila ?? null, movil: false },
];

// Inventario: la existencia se muestra con hasta 2 decimales (las materias primas vienen fraccionadas) y no se
// totaliza: el archivo no informa la unidad de medida y no se suman cantidades de unidades distintas.
export const COLS_INVENTARIO = [
  { id: 'referencia', titulo: 'Referencia' },
  { id: 'descripcion', titulo: 'Descripción', ancho: 36, principal: true },
  { id: 'talla', titulo: 'Talla', movil: false },
  { id: 'color', titulo: 'Color', movil: false },
  { id: 'linea', titulo: 'Línea' },
  { id: 'existencia', titulo: 'Existencia', tipo: 'decimal', total: false },
  { id: 'unidad', titulo: 'Unidad', movil: false },
  { id: 'valoracion', titulo: 'Valoración', tipo: 'moneda', total: true, destacada: true, resumen: true },
  { id: 'costoUnitario', titulo: 'Valoración ÷ existencia', tipo: 'moneda', total: false, movil: false },
  { id: 'corte', titulo: 'Fecha de corte', tipo: 'fecha', movil: false },
  { id: 'almacen', titulo: 'Almacén', movil: false },
  ...origenCols,
];

export const COLS_VENTAS_DOC = [
  { id: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
  { id: 'serie', titulo: 'Serie' },
  { id: 'numero', titulo: 'Número' },
  { id: 'tipo', titulo: 'Tipo', valor: (x) => TIPO_DOC[x.tipoDoc] || x.tipoDoc },
  { id: 'tercero', titulo: 'Cliente', ancho: 34, principal: true },
  { id: 'nif', titulo: 'NIT' },
  { id: 'canal', titulo: 'Canal' },
  { id: 'segmentoNombre', titulo: 'Segmento comercial' },
  { id: 'paisDestino', titulo: 'País de destino', movil: false },
  { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda', destacada: true },
  { id: 'impuestos', titulo: 'IVA', tipo: 'moneda' },
  ...origenCols,
];

export const COLS_VENTAS_LINEA = [
  { id: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
  { id: 'doc', titulo: 'Documento', valor: (x) => `${x.serie}-${x.numero}` },
  { id: 'tipo', titulo: 'Tipo', valor: (x) => TIPO_DOC[x.tipoDoc] || x.tipoDoc },
  { id: 'tercero', titulo: 'Cliente', ancho: 30 },
  { id: 'segmentoNombre', titulo: 'Segmento comercial' },
  { id: 'vendedor', titulo: 'Vendedor' },
  { id: 'referencia', titulo: 'Código' },
  { id: 'descripcion', titulo: 'Descripción', ancho: 30, principal: true },
  { id: 'linea', titulo: 'Línea' },
  { id: 'unidad', titulo: 'Unidad' },
  { id: 'cantidad', titulo: 'Cantidad', tipo: 'numero', total: false },
  { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda', destacada: true },
  ...origenCols,
];

export const COLS_COMPRAS_ITEM = [
  { id: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
  { id: 'doc', titulo: 'Documento', valor: (x) => `${x.serie}-${x.numero}` },
  { id: 'tipo', titulo: 'Tipo', valor: (x) => TIPO_DOC[x.tipoDoc] || x.tipoDoc },
  { id: 'grupo', titulo: 'Grupo', valor: (x) => GRUPOS_COMPRA[x.grupo] || x.grupo || '' },
  { id: 'tercero', titulo: 'Proveedor', ancho: 30 },
  { id: 'referencia', titulo: 'Referencia' },
  { id: 'descripcion', titulo: 'Descripción', ancho: 30, principal: true },
  // En Gastos la categoría es la finalidad; el concepto es la clase de la regla (p. ej. «Servicios»), solo como dato.
  { id: 'categoria', titulo: 'Categoría o finalidad' },
  { id: 'concepto', titulo: 'Concepto', valor: (x) => x.concepto || x.categoria },
  { id: 'unidades', titulo: 'Unidades', tipo: 'numero', total: false },
  { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda', destacada: true },
  ...origenCols,
];

// En celular, base, diferencia e IVA del documento se consultan al abrir el documento (y van en la descarga).
export const COLS_COMPRAS_DOC = [
  { id: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
  { id: 'serie', titulo: 'Serie' },
  { id: 'numero', titulo: 'Número' },
  { id: 'tipo', titulo: 'Tipo', valor: (x) => TIPO_DOC[x.tipoDoc] || x.tipoDoc },
  // Un documento puede tener líneas de compras y de gastos.
  { id: 'grupo', titulo: 'Grupo de sus líneas', valor: (x) => (x.grupos || [x.grupoSerie]).map((g) => GRUPOS_COMPRA[g] || g).join(' y ') },
  { id: 'tercero', titulo: 'Proveedor', ancho: 30, principal: true },
  { id: 'nLineas', titulo: 'Líneas', tipo: 'numero', total: false },
  { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda', destacada: true },
  { id: 'baseDoc', titulo: 'Base en archivo por documento', tipo: 'moneda', total: false, movil: false },
  { id: 'diferencia', titulo: 'Diferencia detalle − documento', tipo: 'moneda', total: false, movil: false },
  { id: 'impuestos', titulo: 'IVA', tipo: 'moneda', movil: false },
  ...origenCols,
];

export const COLS_EXTRACTOS = [
  { id: 'banco', titulo: 'Banco' },
  { id: 'cuenta', titulo: 'Cuenta', valor: (x) => `****${x.cuenta4}` },
  { id: 'tipoCuenta', titulo: 'Tipo' },
  { id: 'desde', titulo: 'Desde', tipo: 'fecha' },
  { id: 'hasta', titulo: 'Hasta (corte)', tipo: 'fecha' },
  { id: 'saldoInicial', titulo: 'Saldo inicial', tipo: 'moneda', total: false },
  { id: 'saldoFinal', titulo: 'Saldo final', tipo: 'moneda', total: false },
  { id: 'variacion', titulo: 'Variación del saldo', tipo: 'moneda', total: false, signo: true },
  { id: 'archivo', titulo: 'PDF de origen', valor: (x) => x.origen?.archivo || '' },
  { id: 'paginas', titulo: 'Página(s)', valor: (x) => [x.paginaInicial, x.paginaFinal].filter(Boolean).join(' / ') },
  { id: 'ingreso', titulo: 'Forma de captura' },
];

export const rangoTexto = (r) => (r ? `${fecha(r.desde)} – ${fecha(r.hasta)}` : 'sin datos');

// Métricas actuales y del período de comparación para ventas y compras.
export function comparativos(m, f) {
  const cv = consultarVentas(m, f);
  const cc = consultarCompras(m, f);
  const ivC = coberturaCompras(m, f.grupo);
  const pv = periodoComparacion(f, m.cobertura.ventas);
  const pc = periodoComparacion(f, ivC);
  const mv = cv.disponible ? metricasVentas(cv.items) : null;
  const mc = metricasCompras(cc.items);
  let mvAnt = null, mcAnt = null;
  if (cv.disponible && pv.anterior && !pv.motivo) mvAnt = metricasVentas(consultarVentas(m, filtrosParaRango(f, pv.anterior)).items);
  if (pc.anterior && !pc.motivo) mcAnt = metricasCompras(consultarCompras(m, filtrosParaRango(f, pc.anterior)).items);
  return {
    cv, cc, mv, mc, mvAnt, mcAnt, pv, pc,
    rv: rangoEfectivo(f, m.cobertura.ventas), rc: rangoEfectivo(f, ivC),
    etiquetaV: pv.anterior ? `vs ${rangoTexto(pv.anterior)}` : '', etiquetaC: pc.anterior ? `vs ${rangoTexto(pc.anterior)}` : '',
    motivoV: pv.motivo, motivoC: pc.motivo,
  };
}

// Un grupo de compras (compras de inventario, gastos) con su propia cobertura: puede llegar más lejos que el período común.
export function comparativoGrupo(m, f, g) {
  const fg = { ...f, grupo: g };
  const iv = coberturaCompras(m, g);
  const cc = consultarCompras(m, fg);
  const pc = periodoComparacion(fg, iv);
  const mcAnt = pc.anterior && !pc.motivo ? metricasCompras(consultarCompras(m, filtrosParaRango(fg, pc.anterior)).items) : null;
  return { cc, mc: metricasCompras(cc.items), mcAnt, pc, rc: rangoEfectivo(fg, iv), etiqueta: pc.anterior ? `vs ${rangoTexto(pc.anterior)}` : '' };
}

// Compras de inventario y gastos con períodos cargados distintos dentro del período consultado (por ejemplo, un archivo
// «solo gastos» de un mes más). Devuelve null si coinciden.
export function difCoberturaGrupos(m, f) {
  const cg = m.cobertura.comprasGrupo;
  if (!cg) return null;
  const r = rangoFiltro(f);
  const recorte = (iv) => iv.map(([a, b]) => [a > r.desde ? a : r.desde, b < r.hasta ? b : r.hasta]).filter(([a, b]) => a <= b);
  const ivC = recorte(cg.compras), ivG = recorte(cg.gastos);
  if (JSON.stringify(ivC) === JSON.stringify(ivG)) return null;
  const txt = (iv) => (iv.length ? iv.map(([a, b]) => `${fecha(a)} – ${fecha(b)}`).join(', ') : 'sin datos');
  const comun = recorte(m.cobertura.compras);
  const base = `Compras de inventario y gastos tienen períodos cargados distintos: compras de inventario ${txt(ivC)}; gastos ${txt(ivG)}.`;
  return {
    compras: txt(ivC), gastos: txt(ivG), comun: txt(comun), hayComun: comun.length > 0, base,
    texto: comun.length
      ? `${base} Las cifras de compras y gastos juntos usan solo el período común (${txt(comun)}); cada grupo por separado usa su propio período.`
      : `${base} En el período consultado no hay un tramo común: las cifras de compras y gastos juntos no están disponibles. Consulte cada grupo por separado.`,
  };
}

// Los documentos sin detalle de líneas solo se identifican con el archivo de compras por documento.
// Si ese archivo no cubre por igual los dos períodos (respecto de los días con compras), esa parte no es comparable:
// se avisa y se informa la variación de las compras netas sin esos documentos. Devuelve null si la comparación es equivalente.
const COB_DOC = { completo: 'cubre todo el', parcial: 'cubre solo parte del', sin: 'no cubre el' };
export function comparabilidadSinDetalle(m, rA, rB, mA, mB, [etA, etB] = ['período actual', 'período de comparación'], grupo = '') {
  if (!rA || !rB || !mA || !mB) return null;
  const estado = (r) => {
    const conCompras = diasCubiertos(coberturaCompras(m, grupo), r.desde, r.hasta);
    const conDoc = diasCubiertos(coberturaComprasDoc(m, grupo), r.desde, r.hasta);
    return { conCompras, estado: conDoc === 0 ? 'sin' : conDoc >= conCompras ? 'completo' : 'parcial' };
  };
  const a = estado(rA), b = estado(rB);
  if (!a.conCompras || !b.conCompras) return null;
  if (a.estado === b.estado && a.estado !== 'parcial') return null;
  if (!mA.docsSinDetalle && !mB.docsSinDetalle) return null;
  const netasA = mA.netas - mA.sinDetalle, netasB = mB.netas - mB.sinDetalle;
  const v = variacion(netasA, netasB);
  const desc = (e, n, valor) => (e === 'sin' ? 'no identificables'
    : `${n.toLocaleString('es-CO')} documento${n === 1 ? '' : 's'} (${monedaCorta(valor)})${e === 'parcial' ? ' en la parte cubierta' : ''}`);
  const hayResto = !!(netasA || netasB);
  // «las compras netas», «los gastos netos», «las compras de activos netas» o, sin grupo, todas juntas.
  const netasTxt = grupo === 'gastos' ? 'los gastos netos' : grupo === 'compras' ? 'las compras netas' : `las ${textosGrupo(grupo).netas.toLowerCase()}`;
  const sinEllos = hayResto ? ` Sin esos documentos, ${netasTxt} varían ${textoVariacion(v)}.` : '';
  const explicacion = `Los documentos sin detalle de líneas solo se identifican con el archivo de compras por documento, que ${COB_DOC[a.estado]} ${etA} y ${COB_DOC[b.estado]} ${etB}. ${etA[0].toUpperCase()}${etA.slice(1)}: ${desc(a.estado, mA.docsSinDetalle, mA.sinDetalle)}; ${etB}: ${desc(b.estado, mB.docsSinDetalle, mB.sinDetalle)}.`;
  return {
    estadoA: a.estado, estadoB: b.estado, netasA, netasB, variacion: v, explicacion,
    // Versión corta (para avisos plegables) y completa (Resumen, Comparaciones y descargas).
    resumen: hayResto ? `Cobertura no equivalente: sin los documentos sin detalle de líneas, ${netasTxt} varían ${textoVariacion(v)}.` : 'Cobertura no equivalente en los documentos sin detalle de líneas.',
    texto: `Cobertura no equivalente. ${explicacion}${sinEllos}`,
  };
}

export function notaCobertura(texto) {
  return texto ? h('p', { class: 'nota nota-cobertura' }, texto) : document.createTextNode('');
}

export function enlaceSeccion(id, texto, ctx, vista) {
  return h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA(vista, { seccion: id }) }, texto);
}

export const etiquetasMes = (meses) => meses.map(mesCorto);
export { monedaCorta, pct };

// Gráfica de un informe de clasificación (clientes, proveedores, productos, vendedores…): los `top` principales en
// barras o líneas, y en la torta además «el resto», para que represente el total completo. filas: todas las del
// informe (no solo las visibles), con valor numérico; alClic recibe la fila pulsada.
export function graficoRanking({ id, titulo, filas, etiqueta = (r) => r.nombre, valor = (r) => r.valor, top = 10, color, colorDe = null, ejeX, nombreResto = 'Resto', serie = 'Valor sin IVA', alClic = null, tipoValor = 'moneda', tipoInicial = null }) {
  const ordenadas = filas.filter((r) => typeof valor(r) === 'number').sort((a, b) => valor(b) - valor(a));
  const sel = ordenadas.slice(0, top);
  if (!sel.length) return null;
  const n = ordenadas.length - sel.length;
  const total = ordenadas.reduce((a, r) => a + valor(r), 0);
  const restoValor = total - sel.reduce((a, r) => a + valor(r), 0);
  const fmt = tipoValor === 'moneda' ? monedaCorta : (v) => numero(v);
  return grafico({
    id, titulo, etiquetas: sel.map(etiqueta), series: [{ nombre: serie, datos: sel.map(valor), color: colorDe ? sel.map(colorDe) : color }],
    horizontal: true, alto: Math.max(200, Math.min(260, 70 + sel.length * 20)), ejeX, tipoValor, tipoInicial,
    resto: n > 0 ? { nombre: `${nombreResto} (${numero(n)})`, valor: restoValor } : null,
    nota: n > 0 ? `Se muestran los ${sel.length} principales de ${numero(ordenadas.length)}; los demás suman ${fmt(restoValor)}${total ? ` (${pct(restoValor / total)})` : ''}.` : null,
    alClic: alClic ? (i) => { if (sel[i]) alClic(sel[i]); } : null,
  });
}

// Ventas por segmento comercial en el orden fijo de los segmentos (Configuración), con su color propio y, si hay
// período de comparación, el valor de ese período. Con filtro de segmento, solo ese segmento.
export function filasSegmentos(m, items, itemsAnt = null, segFiltro = '') {
  const segs = (m.segmentos?.segmentos || []).filter((s) => !segFiltro || s.id === segFiltro);
  const total = items.reduce((a, x) => a + x.valor, 0);
  const suma = (arr, id) => arr.filter((x) => x.segmento === id).reduce((a, x) => a + x.valor, 0);
  return segs.map((s) => {
    const its = items.filter((x) => x.segmento === s.id);
    const valor = its.reduce((a, x) => a + x.valor, 0);
    const anterior = itemsAnt ? suma(itemsAnt, s.id) : null;
    const v = variacion(valor, anterior);
    return {
      id: s.id, nombre: s.nombre, color: s.color, orden: s.orden, items: its, valor,
      clientes: new Set(its.filter((x) => x.tipoDoc === 'factura').map((x) => x.terceroId)).size,
      docs: new Set(its.map((x) => x.docK)).size,
      part: total ? valor / total : null, anterior, varAbs: v.abs, varPct: v.pct, motivo: v.motivo || '',
    };
  });
}

// Gráfica de ventas netas por segmento (Ventas y Resumen): todos los segmentos con ventas, sin agrupar en «Otros»,
// cada uno con su color fijo y en el orden del catálogo. alClic recibe la fila del segmento.
export function graficoSegmentos({ id, filas, alClic = null }) {
  const conVentas = filas.filter((r) => r.valor !== 0);
  if (!conVentas.length) return null;
  return grafico({ id, tipoInicial: 'torta', titulo: 'Ventas netas por segmento comercial', etiquetas: conVentas.map((r) => r.nombre),
    series: [{ nombre: 'Ventas netas', datos: conVentas.map((r) => r.valor), color: conVentas.map((r) => r.color) }],
    horizontal: true, alto: Math.max(200, Math.min(300, 70 + conVentas.length * 20)), ejeX: 'Segmento', maxPorciones: conVentas.length,
    alClic: alClic ? (i) => alClic(conVentas[i]) : null });
}

// Homologación cliente → segmento (descargas): identificador, nombre original, alias verificado, segmento y regla.
export const COLS_SEGMENTO_CLIENTE = [
  { id: 'terceroId', titulo: 'Identificador' },
  { id: 'codigos', titulo: 'Código de cliente', valor: (r) => (r.codigos || []).join(', ') },
  { id: 'nits', titulo: 'NIT', valor: (r) => (r.nits || []).join(', ') },
  { id: 'nombres', titulo: 'Nombre original', valor: (r) => (r.nombres || []).join(' | ') },
  { id: 'alias', titulo: 'Alias verificado' },
  { id: 'segmentoNombre', titulo: 'Segmento comercial', valor: (r) => r.segmentoNombre || '' },
  { id: 'pais', titulo: 'País de destino' },
  { id: 'regla', titulo: 'Regla aplicada' },
  { id: 'valor', titulo: 'Ventas netas sin IVA', tipo: 'moneda' },
];
