// Construye el modelo analítico a partir de los registros publicados.
// Reglas clave:
//  - Ventas: valor = base sin IVA. Las notas crédito ya vienen en negativo: se suman, no se restan otra vez.
//  - Compras: valor = importe sin IVA por referencia (detalle). Cada línea va a Compras o a Gastos según su referencia
//    (no según la serie del documento); ver agruparCompra. Los documentos que solo existen en el
//    archivo por documento se incorporan con su base, en la categoría «Sin detalle de líneas».
//  - Entradas de almacén sin factura no suman a compras: se muestran aparte.
import { ORDEN_CATEGORIAS, ORDEN_GRUPOS, GRUPOS_COMPRA, grupoDeSerie, grupoDeCategoria, FINALIDAD_PENDIENTE, SIN_DETALLE } from './config_defecto.js';
import { segmentarVentas } from './segmentos.js';

const aMes = (f) => f.slice(0, 7);
// Mismo orden de categorías en filtros, tablas y gráficos; las no previstas van al final, alfabéticamente.
const ordenCategoria = (a, b) => {
  const ia = ORDEN_CATEGORIAS.indexOf(a), ib = ORDEN_CATEGORIAS.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'es');
};

// Código de barras (EAN/GTIN): solo dígitos, de 12 a 14. Las cuentas PUC tienen hasta 10 dígitos.
const esCodigoBarras = (r) => /^\d{12,14}$/.test(r);
const empiezaPor = (r, prefijos) => (prefijos || []).some((p) => p && r.startsWith(String(p).trim().toUpperCase()));

// Paso 1: categoría de la referencia (qué se compró).
export function clasificarCompra(referencia, config) {
  const r = String(referencia || '').trim().toUpperCase();
  const exc = config.excepciones_categoria || {};
  if (exc[r]) return { categoria: exc[r], regla: 'Excepción por referencia' };
  for (const regla of config.reglas_categoria || []) {
    const ok = regla.alfabetico ? /^[A-Z]/.test(r) : regla.codigo_barras ? esCodigoBarras(r) : empiezaPor(r, regla.prefijos);
    if (ok) return { categoria: regla.categoria, regla: regla.nota || (regla.alfabetico ? 'Código alfabético' : regla.codigo_barras ? 'Código de barras' : `Empieza por ${regla.prefijos.join(', ')}`) };
  }
  return { categoria: 'Sin clasificar', regla: 'Ninguna regla coincide' };
}

// Pasos 2 y 3: grupo (por la categoría) y, en Gastos, finalidad (por la cuenta PUC). Devuelve la categoría que ve cada
// sección: en Compras, el material o la mercancía; en Gastos, la finalidad. «concepto» conserva la categoría de la regla
// (p. ej. «Servicios»), solo como dato: un servicio administrativo se cuenta una vez, como gasto administrativo.
export function agruparCompra(referencia, config) {
  const cat = clasificarCompra(referencia, config);
  const grupo = grupoDeCategoria(cat.categoria, config);
  const base = { concepto: cat.categoria, regla: cat.regla, grupo, reglaGrupo: `Categoría «${cat.categoria}» → ${GRUPOS_COMPRA[grupo]}` };
  if (grupo !== 'gastos') return { ...base, categoria: cat.categoria };
  const r = String(referencia || '').trim().toUpperCase();
  const fin = (config.reglas_finalidad || []).find((x) => empiezaPor(r, x.prefijos));
  return { ...base, categoria: fin ? fin.finalidad : FINALIDAD_PENDIENTE, reglaFinalidad: fin ? (fin.nota || `Empieza por ${fin.prefijos.join(', ')}`) : 'Ninguna regla de finalidad coincide con la cuenta' };
}

// Prioridad: línea del archivo → asignación por referencia exacta → regla por prefijo → «Sin línea».
export function asignarLinea(referencia, lineaArchivo, config) {
  if (lineaArchivo) return { linea: lineaArchivo, origen: 'archivo' };
  const r = String(referencia || '').trim().toUpperCase();
  const exacta = config.excepciones_linea?.[r];
  if (exacta) return { linea: exacta, origen: 'referencia' };
  for (const regla of config.reglas_linea || []) {
    if ((regla.prefijos || []).some((p) => p && r.startsWith(String(p).toUpperCase()))) return { linea: regla.linea, origen: 'regla' };
  }
  return { linea: 'Sin línea', origen: 'sin' };
}

const unDia = 86400000;
const diaMas = (iso, n = 1) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * unDia).toISOString().slice(0, 10);

export function unirIntervalos(iv) {
  const ord = iv.filter(([a, b]) => a && b && a <= b).sort((x, y) => x[0].localeCompare(y[0]));
  const out = [];
  for (const [a, b] of ord) {
    const ult = out[out.length - 1];
    if (ult && a <= diaMas(ult[1])) { if (b > ult[1]) ult[1] = b; } else out.push([a, b]);
  }
  return out;
}

// Días cubiertos a la vez por dos listas de intervalos ya unidas (ordenadas y sin solapes).
export function intersecarIntervalos(a, b) {
  const out = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const x = a[i][0] > b[j][0] ? a[i][0] : b[j][0];
    const y = a[i][1] < b[j][1] ? a[i][1] : b[j][1];
    if (x <= y) out.push([x, y]);
    if (a[i][1] < b[j][1]) i++; else j++;
  }
  return unirIntervalos(out);
}

// Contenido declarado de una carga de compras: el reporte completo («*») o un solo grupo
// («grupo:gastos» o «grupo:compras» dentro de sus ámbitos; el resto de ámbitos son las series que puede sustituir).
export const PREFIJO_GRUPO = 'grupo:';
export function alcanceCarga(c) {
  const g = (c.ambitos || []).find((a) => a.startsWith(PREFIJO_GRUPO));
  return g ? g.slice(PREFIJO_GRUPO.length) : '*';
}

export function construirModelo(registros, cargasTodas, config) {
  const cargas = cargasTodas.filter((c) => c.estado === 'publicada');
  const cargaPorId = new Map(cargasTodas.map((c) => [c.id, c]));
  const origen = (r) => ({ carga: r.carga_id, archivo: cargaPorId.get(r.carga_id)?.archivo || '', fila: r.fila, ruta: cargaPorId.get(r.carga_id)?.ruta_original || null });
  const tipos = { ventas_doc: [], ventas_det: [], compras_doc: [], compras_det: [], banco: [], inventario: [] };
  for (const r of registros) tipos[r.tipo]?.push(r);

  const nombres = new Map();
  const contar = (id, nombre) => {
    if (!nombre) return;
    let m = nombres.get(id);
    if (!m) nombres.set(id, (m = new Map()));
    m.set(nombre, (m.get(nombre) || 0) + 1);
  };

  // ---------------- Ventas ----------------
  const sv = config.series_ventas || {};
  const tipoVenta = (serie, valor) => sv[serie]?.tipo || (valor < 0 ? 'nota_credito' : 'factura');
  const canalVenta = (serie, nif) => config.canales_nif?.[nif] || sv[serie]?.canal || 'Sin identificar';
  // Los archivos por artículo no traen NIT: se toma del archivo por documento cuando el código del
  // cliente corresponde a un único NIT, para que un mismo cliente tenga la misma identificación en todas las fuentes.
  const nifsPorCodigo = new Map();
  for (const r of tipos.ventas_doc) {
    const { codigo, nif } = r.datos;
    if (!codigo || !nif) continue;
    if (!nifsPorCodigo.has(codigo)) nifsPorCodigo.set(codigo, new Set());
    nifsPorCodigo.get(codigo).add(nif);
  }
  const nifDe = (d) => d.nif || (nifsPorCodigo.get(d.codigo)?.size === 1 ? [...nifsPorCodigo.get(d.codigo)][0] : '');
  const idCliente = (d) => { const nif = nifDe(d); return nif ? `NIT:${nif}` : `COD:${d.codigo || d.tercero}`; };

  const ventasDocs = [];
  const docsVenta = new Map();
  for (const r of tipos.ventas_doc) {
    const d = r.datos;
    const k = `${d.serie}|${d.numero}`;
    const doc = {
      k, docK: k, fecha: r.fecha, ym: aMes(r.fecha), serie: d.serie, numero: d.numero,
      tipoDoc: tipoVenta(d.serie, r.valor), serieConfigurada: !!sv[d.serie], canal: canalVenta(d.serie, d.nif),
      terceroId: idCliente(d), nif: d.nif || '', codigo: d.codigo || '', nombreOriginal: d.tercero,
      valor: r.valor, impuestos: d.impuestos ?? null, total: d.total ?? null, fuente: 'Documento', origen: origen(r), tieneDetalle: false,
    };
    contar(doc.terceroId, d.tercero);
    ventasDocs.push(doc);
    docsVenta.set(k, doc);
  }
  const ventasLineas = [];
  for (const r of tipos.ventas_det) {
    const d = r.datos;
    const docK = `${d.serie}|${d.numero}`;
    const l = asignarLinea(d.referencia, d.linea, config);
    const it = {
      k: r.clave, docK, fecha: r.fecha, ym: aMes(r.fecha), serie: d.serie, numero: d.numero,
      tipoDoc: tipoVenta(d.serie, r.valor), serieConfigurada: !!sv[d.serie], canal: canalVenta(d.serie, nifDe(d)),
      terceroId: idCliente(d), nif: nifDe(d), nifOrigen: d.nif ? 'archivo' : (nifDe(d) ? 'archivo por documento (por código de cliente)' : ''), codigo: d.codigo || '', nombreOriginal: d.tercero,
      vendedor: d.vendedor || 'Sin vendedor', referencia: d.referencia, descripcion: d.descripcion || '',
      lineaOriginal: d.linea || '', linea: l.linea, origenLinea: l.origen, unidad: d.unidad || 'Unidades (el archivo no informa unidad de medida)',
      cantidad: d.cantidad ?? null, valor: r.valor, impuestos: d.impuestos ?? null, origen: origen(r),
    };
    contar(it.terceroId, d.tercero);
    ventasLineas.push(it);
  }
  const derivados = new Map();
  for (const l of ventasLineas) {
    const doc = docsVenta.get(l.docK);
    if (doc) { doc.tieneDetalle = true; continue; }
    let dd = derivados.get(l.docK);
    if (!dd) {
      dd = { ...l, k: l.docK, valor: 0, impuestos: 0, total: null, fuente: 'Derivado del detalle', tieneDetalle: true };
      delete dd.referencia; delete dd.descripcion; delete dd.cantidad;
      derivados.set(l.docK, dd);
    }
    dd.valor += l.valor;
    dd.impuestos += l.impuestos || 0;
  }
  ventasDocs.push(...derivados.values());

  // ---------------- Compras ----------------
  // Cada línea pertenece a un solo grupo (Compras, Gastos o pendiente), según su referencia (agruparCompra): una factura
  // con materiales y servicios reparte sus líneas, y un proveedor puede tener compras y gastos. La serie del documento
  // solo decide el grupo de los documentos sin detalle de líneas («grupoSerie» se conserva para trazabilidad y para el
  // alcance de las cargas «solo gastos» o «solo compras»).
  const sc = config.series_compras || {};
  const tipoCompra = (serie, valor) => sc[serie]?.tipo || (valor < 0 ? 'ajuste' : 'factura');
  const idProv = (d) => `PROV:${d.codigo || d.nif || d.tercero}`;
  const docsArchivo = new Map();
  for (const r of tipos.compras_doc) {
    const d = r.datos;
    const k = `${d.serie}|${d.numero}`;
    const doc = {
      k, docK: k, fecha: r.fecha, ym: aMes(r.fecha), serie: d.serie, numero: d.numero, tipoDoc: tipoCompra(d.serie, r.valor), grupoSerie: grupoDeSerie(d.serie, config),
      serieConfigurada: !!sc[d.serie], terceroId: idProv(d), nif: d.nif || '', codigo: d.codigo || '', nombreOriginal: d.tercero,
      baseDoc: r.valor, impuestos: d.impuestos ?? null, total: d.total ?? null, origen: origen(r),
    };
    contar(doc.terceroId, d.tercero);
    docsArchivo.set(k, doc);
  }
  const lineasCompra = [];
  const sinFactura = [];
  for (const r of tipos.compras_det) {
    const d = r.datos;
    const sinFac = !d.serie || !d.numero || d.numero === '-1' || d.numero === '0';
    const cl = agruparCompra(d.referencia, config);
    const lin = asignarLinea(d.referencia, '', config);
    const it = {
      k: r.clave, docK: `${d.serie}|${d.numero}`, fecha: r.fecha, ym: aMes(r.fecha), serie: d.serie, numero: d.numero,
      tipoDoc: sinFac ? 'sin_factura' : tipoCompra(d.serie, r.valor), grupoSerie: sinFac ? 'compras' : grupoDeSerie(d.serie, config), serieConfigurada: sinFac || !!sc[d.serie],
      terceroId: idProv(d), nif: docsArchivo.get(`${d.serie}|${d.numero}`)?.nif || '', codigo: d.codigo || '', nombreOriginal: d.tercero,
      referencia: d.referencia, descripcion: d.descripcion || '', talla: d.talla || '', color: d.color || '',
      albaran: [d.serie_alb, d.num_alb].filter(Boolean).join('-'), unidades: d.unidades ?? null,
      valor: r.valor, ...cl, linea: lin.linea, origenLinea: lin.origen, origen: origen(r),
    };
    contar(it.terceroId, d.tercero);
    (sinFac ? sinFactura : lineasCompra).push(it);
  }
  const docsCompra = new Map();
  for (const l of lineasCompra) {
    let dc = docsCompra.get(l.docK);
    if (!dc) {
      const a = docsArchivo.get(l.docK);
      dc = {
        k: l.docK, docK: l.docK, fecha: a?.fecha || l.fecha, ym: a?.ym || l.ym, serie: l.serie, numero: l.numero, tipoDoc: l.tipoDoc, grupoSerie: l.grupoSerie,
        serieConfigurada: l.serieConfigurada, terceroId: l.terceroId, nif: a?.nif || '', codigo: l.codigo,
        baseDoc: a ? a.baseDoc : null, impuestos: a?.impuestos ?? null, sumaLineas: 0, nLineas: 0, valorGrupo: {},
        enArchivoDocumento: !!a, origen: a?.origen || l.origen,
      };
      docsCompra.set(l.docK, dc);
    }
    dc.sumaLineas += l.valor;
    dc.nLineas++;
    dc.valorGrupo[l.grupo] = (dc.valorGrupo[l.grupo] || 0) + l.valor;
  }
  const itemsCompra = [...lineasCompra];
  // Documentos sin detalle de líneas: su grupo es el de la serie (sin otra evidencia); en Gastos su finalidad queda pendiente.
  for (const [k, a] of docsArchivo) {
    if (docsCompra.has(k)) continue;
    const g = a.grupoSerie;
    itemsCompra.push({
      k: `${k}#documento`, docK: k, fecha: a.fecha, ym: a.ym, serie: a.serie, numero: a.numero, tipoDoc: a.tipoDoc, grupo: g, grupoSerie: g,
      serieConfigurada: a.serieConfigurada, terceroId: a.terceroId, nif: a.nif, codigo: a.codigo, nombreOriginal: a.nombreOriginal,
      referencia: '', descripcion: 'Documento sin detalle de líneas', talla: '', color: '', albaran: '', unidades: null,
      valor: a.baseDoc, categoria: SIN_DETALLE, concepto: SIN_DETALLE, regla: 'El documento no aparece en los archivos de detalle por referencia',
      reglaGrupo: g === 'sin_grupo' ? `La serie ${a.serie} no tiene grupo en Configuración` : `Sin líneas: se usa el grupo de la serie ${a.serie} (${GRUPOS_COMPRA[g]})`,
      ...(g === 'gastos' ? { reglaFinalidad: `${FINALIDAD_PENDIENTE}: el documento no tiene detalle de cuentas` } : {}),
      linea: 'Sin línea', origenLinea: 'sin', sinLineas: true, origen: a.origen,
    });
    docsCompra.set(k, { ...a, sumaLineas: null, nLineas: 0, valorGrupo: { [g]: a.baseDoc } });
  }
  for (const dc of docsCompra.values()) {
    dc.valor = dc.sumaLineas ?? dc.baseDoc;
    dc.diferencia = dc.sumaLineas !== null && dc.baseDoc !== null ? dc.sumaLineas - dc.baseDoc : null;
    // Grupos a los que pertenecen sus líneas (un documento puede tener compras y gastos).
    dc.grupos = ORDEN_GRUPOS.filter((g) => g in dc.valorGrupo);
  }

  // ---------------- Bancos ----------------
  const extractos = tipos.banco.map((r) => {
    const d = r.datos;
    return {
      k: r.clave, banco: d.banco, cuenta4: d.cuenta4, cuentaId: `${d.banco} ****${d.cuenta4}`, tipoCuenta: d.tipo_cuenta || '',
      desde: d.desde, hasta: d.hasta, fecha: d.hasta, ym: aMes(d.hasta), saldoInicial: d.saldo_inicial, saldoFinal: d.saldo_final,
      variacion: d.saldo_final - d.saldo_inicial, paginaInicial: d.pagina_saldo_inicial ?? null, paginaFinal: d.pagina_saldo_final ?? null,
      ingreso: d.ingreso || '', origen: origen(r),
    };
  }).sort((a, b) => a.cuentaId.localeCompare(b.cuentaId) || a.desde.localeCompare(b.desde));

  // ---------------- Inventario ----------------
  // Foto de existencias a una fecha de corte. La línea se asigna con la misma parametrización que ventas
  // (catálogo maestro → reglas → «Sin línea»). La valoración es la del archivo: no es costo de ventas.
  const inventario = tipos.inventario.map((r) => {
    const d = r.datos;
    const l = asignarLinea(d.referencia, '', config);
    const val = typeof r.valor === 'number' ? r.valor : null;
    return {
      k: r.clave, corte: r.fecha, fecha: r.fecha, ym: aMes(r.fecha), ambito: r.ambito, almacen: d.almacen || (r.ambito !== '*' ? r.ambito : 'Sin almacén'),
      referencia: d.referencia, descripcion: d.descripcion || '', talla: d.talla || '', color: d.color || '', codBarras: d.cod_barras || '',
      unidad: d.unidad || '', existencia: typeof d.cantidad === 'number' ? d.cantidad : null, valoracion: val,
      costoUnitario: val !== null && d.cantidad > 0 ? val / d.cantidad : null,
      linea: l.linea, origenLinea: l.origen, origen: origen(r),
    };
  });
  const cortesInventario = [...new Set(inventario.map((x) => x.corte))].sort();

  // ---------------- Nombres canónicos ----------------
  const nombreDe = (id) => {
    const m = nombres.get(id);
    if (!m) return id.replace(/^[A-Z]+:/, '');
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  };
  for (const col of [ventasDocs, ventasLineas, itemsCompra, sinFactura, [...docsCompra.values()]]) {
    for (const x of col) x.tercero = nombreDe(x.terceroId);
  }
  // Segmento comercial de cada documento y línea de venta, por su cliente (ver segmentos.js).
  const segmentos = segmentarVentas(ventasDocs, ventasLineas, config);

  // ---------------- Cobertura y cortes ----------------
  const intervalos = (ts) => unirIntervalos(cargas.filter((c) => ts.includes(c.tipo)).map((c) => [c.periodo_desde, c.periodo_hasta]));
  // Compras: un grupo queda cubierto por las cargas del reporte completo y por las declaradas solo para ese grupo
  // (por ejemplo, un archivo «solo gastos» no cubre las compras de inventario de esas fechas: siguen sin datos).
  const ivCompras = (ts, g) => unirIntervalos(cargas.filter((c) => ts.includes(c.tipo) && [g, '*'].includes(alcanceCarga(c))).map((c) => [c.periodo_desde, c.periodo_hasta]));
  const porGrupo = (ts) => Object.fromEntries(ORDEN_GRUPOS.map((g) => [g, ivCompras(ts, g)]));
  const comprasGrupo = porGrupo(['compras_doc', 'compras_det']);
  const comprasDocGrupo = porGrupo(['compras_doc']);
  const cobertura = {
    ventas: intervalos(['ventas_doc', 'ventas_det']),
    ventasDetalle: intervalos(['ventas_det']),
    ventasDocumento: intervalos(['ventas_doc']),
    // Compras y gastos juntos: solo el período común, en que ambos grupos tienen información.
    compras: intersecarIntervalos(comprasGrupo.compras, comprasGrupo.gastos),
    comprasGrupo,
    comprasDetalle: intervalos(['compras_det']),
    comprasDocumento: intersecarIntervalos(comprasDocGrupo.compras, comprasDocGrupo.gastos),
    comprasDocGrupo,
    bancos: unirIntervalos(extractos.map((e) => [e.desde, e.hasta])),
  };
  const fin = (iv) => (iv.length ? iv[iv.length - 1][1] : null);
  const fechaCorte = { ventas: fin(cobertura.ventas), compras: fin(cobertura.compras), bancos: extractos.length ? extractos.map((e) => e.hasta).sort().pop() : null,
    comprasGrupo: { compras: fin(comprasGrupo.compras), gastos: fin(comprasGrupo.gastos) },
    inventario: cortesInventario.length ? cortesInventario[cortesInventario.length - 1] : null };
  const ultimaActualizacion = cargas.map((c) => c.publicado_en).filter(Boolean).sort().pop() || null;

  // ---------------- Listas para filtros ----------------
  const unico = (arr, idF, nomF) => {
    const m = new Map();
    for (const x of arr) { const id = idF(x); if (id && !m.has(id)) m.set(id, nomF(x)); }
    return [...m.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  };
  const productos = new Map();
  for (const x of [...ventasLineas, ...lineasCompra, ...inventario]) if (x.referencia && !productos.has(x.referencia)) productos.set(x.referencia, x.descripcion);
  const anios = [...new Set([...ventasDocs, ...itemsCompra, ...extractos, ...inventario].map((x) => x.fecha.slice(0, 4)))].sort();

  const listas = {
    clientes: unico(ventasDocs, (x) => x.terceroId, (x) => `${x.tercero}${x.nif ? ` · ${x.nif}` : ''}`),
    // Segmentos comerciales en su orden de presentación (todos los definidos, aunque no tengan ventas en el período).
    segmentos: segmentos.segmentos.map((s) => ({ id: s.id, nombre: s.nombre })),
    proveedores: unico([...itemsCompra, ...sinFactura], (x) => x.terceroId, (x) => x.tercero),
    vendedores: unico(ventasLineas, (x) => x.vendedor, (x) => x.vendedor),
    lineas: unico([...ventasLineas, ...lineasCompra.filter((l) => l.origenLinea !== 'sin'), ...inventario], (x) => x.linea, (x) => x.linea),
    productos: [...productos.entries()].map(([id, d]) => ({ id, nombre: `${id} · ${d}` })).sort((a, b) => a.id.localeCompare(b.id)),
    categorias: [...new Set(itemsCompra.map((x) => x.categoria))].sort(ordenCategoria).map((c) => ({ id: c, nombre: c })),
    // Cada sección (Compras, Gastos) ofrece solo sus categorías: nunca una lista universal con ceros.
    categoriasPorGrupo: Object.fromEntries(ORDEN_GRUPOS.map((g) => [g, [...new Set(itemsCompra.filter((x) => x.grupo === g).map((x) => x.categoria))].sort(ordenCategoria).map((c) => ({ id: c, nombre: c }))])),
    grupos: ORDEN_GRUPOS.filter((g) => itemsCompra.some((x) => x.grupo === g)).map((g) => ({ id: g, nombre: GRUPOS_COMPRA[g] })),
    bancos: unico(extractos, (x) => x.banco, (x) => x.banco),
    cuentas: unico(extractos, (x) => x.cuentaId, (x) => x.cuentaId),
  };

  return {
    ventas: { docs: ventasDocs, lineas: ventasLineas, tieneDetalle: ventasLineas.length > 0 },
    segmentos,
    compras: { items: itemsCompra, lineas: lineasCompra, docs: [...docsCompra.values()], docsArchivo, sinFactura },
    bancos: { extractos },
    inventario: { items: inventario, cortes: cortesInventario },
    cobertura, fechaCorte, ultimaActualizacion, cargas, cargaPorId, listas, anios,
    vacio: registros.length === 0,
  };
}
