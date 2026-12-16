// Filtros combinables, métricas, agrupaciones, cobertura y comparaciones.
import { unirIntervalos } from './datos.js';

export const FILTROS_VACIOS = {
  anio: '', mes: '', desde: '', hasta: '',
  cliente: '', segmento: '', proveedor: '', vendedor: '', linea: '', producto: '', grupo: '', categoria: '', banco: '', cuenta: '',
};

// Qué filtros aplican a cada módulo (un filtro sin relación válida no altera el módulo).
export const APLICA = {
  cliente: ['ventas'], segmento: ['ventas'], proveedor: ['compras'], vendedor: ['ventas'], linea: ['ventas', 'compras', 'inventario'], producto: ['ventas', 'compras', 'inventario'],
  grupo: ['compras'], categoria: ['compras'], banco: ['bancos'], cuenta: ['bancos'],
};

// Inventario: último corte en o antes del fin del período (es una foto: no se suma entre fechas).
// Los filtros de línea y producto actúan sobre las referencias del corte.
export function consultarInventario(m, f) {
  const limite = rangoFiltro(f).hasta;
  const cortes = m.inventario.cortes.filter((c) => c <= limite);
  const corte = cortes.length ? cortes[cortes.length - 1] : null;
  const pasa = (x) => (!f.linea || x.linea === f.linea) && (!f.producto || x.referencia === f.producto);
  return {
    corte, cortes,
    items: corte ? m.inventario.items.filter((x) => x.corte === corte && pasa(x)) : [],
    porCorte: (c) => m.inventario.items.filter((x) => x.corte === c && pasa(x)),
    posterior: m.inventario.cortes.find((c) => c > limite) || null,
  };
}

// Cliente y segmento comercial (el segmento es el del cliente: aplica igual a documentos y a líneas de venta).
export const pasaCliente = (x, f) => (!f.cliente || x.terceroId === f.cliente) && (!f.segmento || x.segmento === f.segmento);

export function pasaFecha(fecha, f) {
  if (f.anio && fecha.slice(0, 4) !== f.anio) return false;
  if (f.mes && fecha.slice(5, 7) !== f.mes) return false;
  if (f.desde && fecha < f.desde) return false;
  if (f.hasta && fecha > f.hasta) return false;
  return true;
}

export function rangoFiltro(f) {
  let desde = f.desde || '0000-01-01';
  let hasta = f.hasta || '9999-12-31';
  if (f.anio) {
    if (`${f.anio}-01-01` > desde) desde = `${f.anio}-01-01`;
    if (`${f.anio}-12-31` < hasta) hasta = `${f.anio}-12-31`;
    if (f.mes) {
      const fin = new Date(Date.UTC(+f.anio, +f.mes, 0)).getUTCDate();
      if (`${f.anio}-${f.mes}-01` > desde) desde = `${f.anio}-${f.mes}-01`;
      if (`${f.anio}-${f.mes}-${String(fin).padStart(2, '0')}` < hasta) hasta = `${f.anio}-${f.mes}-${String(fin).padStart(2, '0')}`;
    }
  }
  return { desde, hasta };
}

export const hayPeriodo = (f) => !!(f.anio || f.desde || f.hasta);

export function restarAnio(iso, n = 1) {
  const [y, m, d] = iso.split('-').map(Number);
  const fin = new Date(Date.UTC(y - n, m, 0)).getUTCDate();
  return `${y - n}-${String(m).padStart(2, '0')}-${String(Math.min(d, fin)).padStart(2, '0')}`;
}

const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;

// Días cubiertos por los intervalos dentro de [desde, hasta].
export function diasCubiertos(intervalos, desde, hasta) {
  let n = 0;
  for (const [a, b] of intervalos) {
    const x = a > desde ? a : desde;
    const y = b < hasta ? b : hasta;
    if (x <= y) n += diasEntre(x, y);
  }
  return n;
}

export function estadoCobertura(intervalos, desde, hasta) {
  const total = diasEntre(desde, hasta);
  const cub = diasCubiertos(intervalos, desde, hasta);
  return { total, cubiertos: cub, estado: cub === 0 ? 'sin' : cub >= total ? 'completo' : 'parcial' };
}

// Período efectivo = filtro ∩ extremo de la cobertura de la fuente.
export function rangoEfectivo(f, intervalos) {
  if (!intervalos.length) return null;
  const r = rangoFiltro(f);
  const desde = r.desde > intervalos[0][0] ? r.desde : intervalos[0][0];
  const finCob = intervalos[intervalos.length - 1][1];
  const hasta = r.hasta < finCob ? r.hasta : finCob;
  return desde <= hasta ? { desde, hasta } : null;
}

// Período de comparación con cobertura equivalente: el mismo tramo un año antes.
export function periodoComparacion(f, intervalos) {
  const actual = rangoEfectivo(f, intervalos);
  if (!actual) return { actual: null, anterior: null, motivo: 'Sin datos en el período seleccionado' };
  if (!hayPeriodo(f)) return { actual, anterior: null, motivo: 'Seleccione un año, mes o rango de fechas para comparar' };
  const anterior = { desde: restarAnio(actual.desde), hasta: restarAnio(actual.hasta) };
  const cobA = estadoCobertura(intervalos, anterior.desde, anterior.hasta);
  if (cobA.estado === 'sin') return { actual, anterior, motivo: 'Sin datos en el período de comparación', cobAnterior: cobA };
  return { actual, anterior, motivo: null, cobAnterior: cobA };
}

export function filtrosParaRango(f, r) {
  return { ...f, anio: '', mes: f.mes, desde: r.desde, hasta: r.hasta };
}

// ---------------- Ventas ----------------
export function consultarVentas(m, f) {
  const usaDetalle = !!(f.vendedor || f.linea || f.producto);
  if (usaDetalle) {
    if (!m.ventas.tieneDetalle) {
      return { disponible: false, items: [], fuente: 'detalle', motivo: 'El filtro de vendedor, línea o producto requiere el detalle de ventas por artículo, que aún no se ha cargado.' };
    }
    const items = m.ventas.lineas.filter((x) => pasaFecha(x.fecha, f)
      && pasaCliente(x, f) && (!f.vendedor || x.vendedor === f.vendedor)
      && (!f.linea || x.linea === f.linea) && (!f.producto || x.referencia === f.producto));
    return { disponible: true, items, fuente: 'detalle', motivo: null };
  }
  const items = m.ventas.docs.filter((x) => pasaFecha(x.fecha, f) && pasaCliente(x, f));
  return { disponible: true, items, fuente: 'documentos', motivo: null };
}

export function metricasVentas(items) {
  let brutas = 0, nc = 0, otras = 0;
  const facturas = new Set(), notas = new Set(), clientes = new Set();
  for (const x of items) {
    if (x.tipoDoc === 'factura') { brutas += x.valor; facturas.add(x.docK); clientes.add(x.terceroId); }
    else if (x.tipoDoc === 'nota_credito') { nc += x.valor; notas.add(x.docK); }
    else otras += x.valor;
  }
  const netas = brutas + nc + otras;
  return {
    brutas, nc, netas, facturas: facturas.size, notas: notas.size, clientes: clientes.size,
    ticket: facturas.size ? brutas / facturas.size : null,
    pctNc: brutas ? Math.abs(nc) / brutas : null,
  };
}

// Cantidades por unidad de medida (nunca se suman unidades distintas).
export function cantidadesPorUnidad(lineas) {
  const m = new Map();
  for (const l of lineas) {
    if (typeof l.cantidad !== 'number') continue;
    const u = m.get(l.unidad) || { unidad: l.unidad, vendidas: 0, devueltas: 0, netas: 0 };
    if (l.tipoDoc === 'nota_credito' || l.cantidad < 0) u.devueltas += l.cantidad; else u.vendidas += l.cantidad;
    u.netas += l.cantidad;
    m.set(l.unidad, u);
  }
  return [...m.values()];
}

// ---------------- Compras ----------------
export const enIntervalos = (fecha, iv) => iv.some(([a, b]) => fecha >= a && fecha <= b);

// Cobertura de compras según el grupo elegido: la de ese grupo; sin grupo, el período común de compras de inventario
// y gastos (si los gastos se cargaron un mes más, ese mes no entra en los totales de ambos, que quedarían incompletos).
export function coberturaCompras(m, grupo = '') {
  return grupo ? (m.cobertura.comprasGrupo?.[grupo] || []) : m.cobertura.compras;
}
export function coberturaComprasDoc(m, grupo = '') {
  return grupo ? (m.cobertura.comprasDocGrupo?.[grupo] || []) : m.cobertura.comprasDocumento;
}
export function corteCompras(m, grupo = '') {
  const iv = coberturaCompras(m, grupo);
  return iv.length ? iv[iv.length - 1][1] : null;
}

// La categoría es propia de cada grupo (en Gastos es la finalidad). Con un grupo elegido, una categoría del otro grupo
// no aplica: se ignora (y la sección lo avisa) en lugar de dejar la sección en cero.
export function categoriaAplica(m, grupo, categoria) {
  if (!categoria) return false;
  if (!grupo) return true;
  return (m.listas.categoriasPorGrupo?.[grupo] || []).some((c) => c.id === categoria);
}

// todos: true devuelve también lo que queda fuera del período común (cada registro sigue dentro de la cobertura de su
// grupo); sirve para listados cronológicos, no para totales de compras y gastos juntos.
export function consultarCompras(m, f, { todos = false } = {}) {
  const iv = coberturaCompras(m, f.grupo);
  const enCob = (x) => todos || enIntervalos(x.fecha, iv);
  const cat = categoriaAplica(m, f.grupo, f.categoria) ? f.categoria : '';
  const items = m.compras.items.filter((x) => pasaFecha(x.fecha, f) && (!f.grupo || x.grupo === f.grupo)
    && (!f.proveedor || x.terceroId === f.proveedor) && (!cat || x.categoria === cat)
    && (!f.producto || x.referencia === f.producto) && (!f.linea || x.linea === f.linea) && enCob(x));
  const sinFactura = m.compras.sinFactura.filter((x) => pasaFecha(x.fecha, f) && (!f.grupo || x.grupo === f.grupo)
    && (!f.proveedor || x.terceroId === f.proveedor) && (!cat || x.categoria === cat)
    && (!f.producto || x.referencia === f.producto) && enCob(x));
  return { disponible: true, items, sinFactura };
}

// grupos: brutas, ajustes y netas de cada grupo (compras de inventario, gastos, sin grupo); suman el total.
export function metricasCompras(items) {
  let brutas = 0, ajustes = 0, sinDetalle = 0;
  const docs = new Set(), prov = new Set(), docsSin = new Set();
  const grupos = {};
  for (const x of items) {
    const g = (grupos[x.grupo || 'sin_grupo'] ||= { brutas: 0, ajustes: 0, netas: 0, n: 0 });
    if (x.tipoDoc === 'ajuste') { ajustes += x.valor; g.ajustes += x.valor; } else { brutas += x.valor; g.brutas += x.valor; }
    g.netas += x.valor; g.n++;
    if (x.sinLineas) { sinDetalle += x.valor; docsSin.add(x.docK); }
    docs.add(x.docK);
    prov.add(x.terceroId);
  }
  return { brutas, ajustes, netas: brutas + ajustes, documentos: docs.size, proveedores: prov.size, sinDetalle, docsSinDetalle: docsSin.size, grupos };
}

// Textos de compras según el filtro de grupo: «Compras», «Gastos», «Activos» o, sin grupo, todas juntas.
export function textosGrupo(grupo) {
  if (grupo === 'compras') return { netas: 'Compras netas', brutas: 'Compras brutas', ajustes: 'Ajustes de compras', nombre: 'compras', titulo: 'Compras' };
  if (grupo === 'gastos') return { netas: 'Gastos netos', brutas: 'Gastos brutos', ajustes: 'Ajustes de gastos', nombre: 'gastos', titulo: 'Gastos' };
  // Activos: compras de maquinaria, equipo y otros activos (no es el valor contable de los activos ni su depreciación).
  if (grupo === 'activos') return { netas: 'Compras de activos netas', brutas: 'Compras de activos brutas', ajustes: 'Ajustes de compras de activos', nombre: 'compras de activos', titulo: 'Activos' };
  if (grupo === 'sin_grupo') return { netas: 'Pendientes de grupo', brutas: 'Pendientes de grupo (brutos)', ajustes: 'Ajustes pendientes de grupo', nombre: 'líneas pendientes de grupo', titulo: 'Pendiente de determinar grupo' };
  // Sin grupo elegido: todas las líneas (compras, gastos, activos y las pendientes de grupo, si las hay).
  return { netas: 'Compras, gastos y activos netos', brutas: 'Compras, gastos y activos brutos', ajustes: 'Ajustes de compras, gastos y activos', nombre: 'compras, gastos y activos', titulo: 'Compras, gastos y activos' };
}

// ---------------- Bancos ----------------
export function consultarBancos(m, f) {
  return m.bancos.extractos.filter((e) => pasaFecha(e.hasta, f) && (!f.banco || e.banco === f.banco) && (!f.cuenta || e.cuentaId === f.cuenta));
}

// Último saldo de cada cuenta con corte en o antes de la fecha límite.
// Solo se consolida (suma) si todas las cuentas tienen la misma fecha de corte.
export function saldosAlCierre(extractos, fechaLimite) {
  const porCuenta = new Map();
  for (const e of extractos) {
    if (fechaLimite && e.hasta > fechaLimite) continue;
    const act = porCuenta.get(e.cuentaId);
    if (!act || e.hasta > act.hasta) porCuenta.set(e.cuentaId, e);
  }
  const cuentas = [...porCuenta.values()].sort((a, b) => a.cuentaId.localeCompare(b.cuentaId));
  const fechas = [...new Set(cuentas.map((c) => c.hasta))];
  const misma = fechas.length === 1;
  // Cuentas conocidas que aún no tienen extracto con corte en o antes de la fecha límite: el total no las incluye.
  const sinCorte = [...new Map(extractos.filter((e) => !porCuenta.has(e.cuentaId)).map((e) => [e.cuentaId, `${e.banco} ****${e.cuenta4}`])).values()];
  return { cuentas, mismaFecha: misma, fecha: misma ? fechas[0] : null, fechas, sinCorte, total: misma ? cuentas.reduce((a, c) => a + c.saldoFinal, 0) : null };
}

export function textoCuentasSinCorte(cierre) {
  return cierre.sinCorte?.length ? `Incluye ${cierre.cuentas.length} de ${cierre.cuentas.length + cierre.sinCorte.length} cuentas. Sin extracto a esa fecha: ${cierre.sinCorte.join(', ')}.` : null;
}

export function continuidadBancaria(extractos, tolerancia = 1) {
  const hallazgos = [];
  const porCuenta = new Map();
  for (const e of extractos) { if (!porCuenta.has(e.cuentaId)) porCuenta.set(e.cuentaId, []); porCuenta.get(e.cuentaId).push(e); }
  for (const [cuenta, lista] of porCuenta) {
    lista.sort((a, b) => a.desde.localeCompare(b.desde));
    for (let i = 1; i < lista.length; i++) {
      const a = lista[i - 1], b = lista[i];
      // Contiguos: el siguiente inicia el día después del corte, o el mismo día del corte (así lo hace Bancolombia).
      const sig = new Date(Date.parse(`${a.hasta}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
      if (b.desde > sig) hallazgos.push({ tipo: 'periodo_faltante', cuenta, desde: sig, hasta: b.desde, anterior: a, siguiente: b, texto: `Falta el extracto entre ${sig} y ${b.desde}` });
      else if (b.desde < a.hasta) hallazgos.push({ tipo: 'superposicion', cuenta, anterior: a, siguiente: b, texto: `Los extractos se superponen (${a.desde}–${a.hasta} y ${b.desde}–${b.hasta})` });
      const dif = b.saldoInicial - a.saldoFinal;
      if (b.desde <= sig && Math.abs(dif) > tolerancia) hallazgos.push({ tipo: 'diferencia_saldo', cuenta, anterior: a, siguiente: b, diferencia: dif, texto: 'El saldo inicial no coincide con el saldo final del extracto anterior' });
    }
  }
  return hallazgos;
}

// ---------------- Agrupaciones ----------------
export function agrupar(items, claveF, valorF = (x) => x.valor) {
  const m = new Map();
  for (const x of items) {
    const k = claveF(x);
    let g = m.get(k);
    if (!g) m.set(k, (g = { k, valor: 0, n: 0, items: [] }));
    g.valor += valorF(x);
    g.n++;
    g.items.push(x);
  }
  return m;
}

// Clasificación por valor con participación, acumulado y clase ABC (A ≤ 80 %, B ≤ 95 %, C resto).
export function ranking(items, claveF, nombreF, valorF = (x) => x.valor) {
  const g = [...agrupar(items, claveF, valorF).values()];
  const total = g.reduce((a, x) => a + x.valor, 0);
  g.sort((a, b) => b.valor - a.valor);
  let acum = 0;
  return g.map((x, i) => {
    acum += x.valor;
    const pctAcum = total ? acum / total : null;
    const anteriorAcum = total ? (acum - x.valor) / total : 0;
    return {
      pos: i + 1, id: x.k, nombre: nombreF(x.items[0]), valor: x.valor, n: x.n, items: x.items,
      docs: new Set(x.items.map((y) => y.docK)).size,
      part: total ? x.valor / total : null, acum: pctAcum,
      clase: anteriorAcum < 0.8 ? 'A' : anteriorAcum < 0.95 ? 'B' : 'C',
    };
  });
}

export function concentracion(rank) {
  const total = rank.reduce((a, x) => a + x.valor, 0);
  if (!total || total <= 0) return { top1: null, top5: null, top10: null, n: rank.length };
  const s = (n) => rank.slice(0, n).reduce((a, x) => a + x.valor, 0) / total;
  return { top1: s(1), top5: s(5), top10: s(10), n: rank.length };
}

// Meses del rango; valor null cuando la fuente no tiene cobertura (dato no disponible, no cero).
export function mesesDeRango(desde, hasta, mesFiltro = '') {
  const out = [];
  let [y, mo] = desde.slice(0, 7).split('-').map(Number);
  const [yf, mf] = hasta.slice(0, 7).split('-').map(Number);
  while (y < yf || (y === yf && mo <= mf)) {
    const ym = `${y}-${String(mo).padStart(2, '0')}`;
    if (!mesFiltro || ym.slice(5) === mesFiltro) out.push(ym);
    mo++; if (mo > 12) { mo = 1; y++; }
  }
  return out;
}

export function serieMensual(items, meses, intervalos, valorF = (x) => x.valor) {
  const suma = new Map();
  for (const x of items) suma.set(x.ym, (suma.get(x.ym) || 0) + valorF(x));
  return meses.map((ym) => {
    const [y, mo] = ym.split('-').map(Number);
    const fin = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const cob = estadoCobertura(intervalos, `${ym}-01`, `${ym}-${String(fin).padStart(2, '0')}`);
    return { ym, valor: cob.estado === 'sin' ? null : (suma.get(ym) || 0), cobertura: cob.estado, cob };
  });
}

export const intervalosDe = unirIntervalos;
