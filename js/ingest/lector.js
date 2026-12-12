// Lectura de Excel/CSV, detección de hojas, encabezados y perfil, e interpretación de filas.
import { PERFILES } from './perfiles.js';
import { normalizarTexto, hoyISO } from '../util/formato.js';

export async function sha256(buffer) {
  const h = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- Conversión de valores ----------
export function aNumero(v) {
  if (v === null || v === undefined || v === '') return { valor: null, vacio: true };
  if (typeof v === 'number') return Number.isFinite(v) ? { valor: v } : { valor: null, invalido: true };
  let s = String(v).trim().replace(/[\s $]|COP/gi, '');
  if (!s) return { valor: null, vacio: true };
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = !neg; s = s.slice(0, -1); }
  if (/^[-−]/.test(s)) { neg = !neg; s = s.slice(1); }
  const p = s.lastIndexOf('.'); const c = s.lastIndexOf(',');
  if (p >= 0 && c >= 0) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (p >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d*\.?\d+$/.test(s)) return { valor: null, invalido: true };
  const n = Number(s);
  return { valor: neg ? -n : n, desdeTexto: true };
}

const pad = (n) => String(n).padStart(2, '0');
function isoValida(y, m, d) {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function aFecha(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null; // serial de Excel entre 1954 y 2119
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return isoValida(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  if (v instanceof Date) return isNaN(v) ? null : isoValida(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return isoValida(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return isoValida(y, +m[2], +m[1]); }
  if (/^\d{5}(\.\d+)?$/.test(s)) return aFecha(Number(s));
  return null;
}

function aTexto(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v).replace(/\s+/g, ' ').trim();
}

// ---------- Libro ----------
export async function leerLibro(archivo) {
  const buffer = await archivo.arrayBuffer();
  const hash = await sha256(buffer);
  const esCsv = /\.(csv|txt)$/i.test(archivo.name);
  let wb;
  try {
    wb = window.XLSX.read(buffer, { type: 'array', cellDates: false, raw: esCsv, dense: false });
  } catch (e) {
    throw new Error(`No se pudo leer el archivo como Excel: ${e.message}`);
  }
  const hojas = wb.SheetNames.map((nombre) => {
    const ws = wb.Sheets[nombre];
    const ref = ws['!ref'];
    if (!ref) return { nombre, filas: [], inicio: 0 };
    const rango = window.XLSX.utils.decode_range(ref);
    const filas = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
    return { nombre, filas, inicio: rango.s.r, columnasInicio: rango.s.c };
  });
  return { hash, hojas, tamano: archivo.size };
}

export function detectarEncabezado(filas) {
  let mejor = 0, puntaje = -1;
  for (let i = 0; i < Math.min(filas.length, 25); i++) {
    const f = filas[i] || [];
    const textos = f.filter((c) => typeof c === 'string' && c.trim() && !/^\d+([.,]\d+)?$/.test(c.trim())).length;
    if (textos > puntaje) { puntaje = textos; mejor = i; }
  }
  return mejor;
}

export function encabezadosDe(filas, filaEnc) {
  const f = filas[filaEnc] || [];
  const ancho = Math.max(...filas.slice(filaEnc, filaEnc + 50).map((r) => (r || []).length), f.length);
  return Array.from({ length: ancho }, (_, i) => {
    const t = aTexto(f[i]);
    return t || `Columna ${i + 1}`;
  });
}

export function detectarMapeo(encabezados, perfil) {
  const norm = encabezados.map(normalizarTexto);
  const usados = new Set();
  const mapeo = {};
  for (const campo of perfil.campos) {
    for (const s of campo.sin) {
      const i = norm.findIndex((h, j) => !usados.has(j) && h === s);
      if (i >= 0) { mapeo[campo.id] = i; usados.add(i); break; }
    }
  }
  for (const campo of perfil.campos) {
    if (mapeo[campo.id] !== undefined) continue;
    for (const s of campo.sin) {
      const re = new RegExp(`(^| )${s}( |$)`);
      const i = norm.findIndex((h, j) => !usados.has(j) && re.test(h));
      if (i >= 0) { mapeo[campo.id] = i; usados.add(i); break; }
    }
  }
  // Si un encabezado aparece una sola vez y lo tomó un campo opcional listado antes, pasa al campo obligatorio que
  // también lo nombra. Ejemplo: el detalle de compras sin albarán trae una sola «Serie», que es la de la factura.
  for (const campo of perfil.campos) {
    if (!campo.req || mapeo[campo.id] !== undefined) continue;
    const opcional = perfil.campos.find((o) => !o.req && mapeo[o.id] !== undefined && campo.sin.includes(norm[mapeo[o.id]]));
    if (opcional) { mapeo[campo.id] = mapeo[opcional.id]; delete mapeo[opcional.id]; }
  }
  return mapeo;
}

export function detectarPerfil(encabezados) {
  const resultados = Object.values(PERFILES).map((p) => {
    const mapeo = detectarMapeo(encabezados, p);
    const req = p.campos.filter((c) => c.req);
    const okReq = req.filter((c) => mapeo[c.id] !== undefined).length;
    const okOpc = p.campos.filter((c) => !c.req && mapeo[c.id] !== undefined).length;
    return { perfil: p.id, mapeo, faltantes: req.filter((c) => mapeo[c.id] === undefined).map((c) => c.etiqueta), puntaje: okReq * 10 + okOpc - (req.length - okReq) * 15 };
  });
  resultados.sort((a, b) => b.puntaje - a.puntaje);
  return resultados;
}

// ---------- Interpretación ----------
function nuevoRegistro() { return { errores: {}, advertencias: {} }; }
function anotar(dic, clave, texto, fila, monto) {
  const e = (dic[clave] ||= { texto, n: 0, filas: [], monto: 0 });
  e.n++;
  if (e.filas.length < 15) e.filas.push(fila);
  if (typeof monto === 'number') e.monto += monto;
}

/**
 * Convierte filas de una hoja en registros normalizados.
 * @returns {{registros, excluidas, control, notas, resumen}}
 */
export function interpretar({ filas, inicio, filaEnc, mapeo, perfilId, config, fechaCorte = null, almacen = '' }) {
  const perfil = PERFILES[perfilId];
  if (perfil.corte) return interpretarCorte({ filas, inicio, filaEnc, mapeo, perfil, fechaCorte, almacen });
  const notas = nuevoRegistro();
  const registros = [];
  const excluidas = [];
  const control = [];
  const hoy = hoyISO();
  const secuencias = new Map();
  const clavesDoc = new Map();
  const series = perfil.fuente === 'ventas' ? (config.series_ventas || {}) : (config.series_compras || {});

  for (let i = filaEnc + 1; i < filas.length; i++) {
    const f = filas[i];
    const filaExcel = inicio + i + 1;
    if (!f || f.every((c) => c === null || c === '')) continue;
    const crudo = {};
    for (const campo of perfil.campos) {
      const col = mapeo[campo.id];
      crudo[campo.id] = col === undefined || col === null || col === '' ? null : f[col];
    }
    const d = {};
    const errs = [];
    for (const campo of perfil.campos) {
      const v = crudo[campo.id];
      if (campo.tipo === 'numero') {
        const n = aNumero(v);
        d[campo.id] = n.valor;
        if (n.invalido) errs.push(`${campo.etiqueta}: valor no numérico («${v}»)`);
        else if (n.desdeTexto) anotar(notas.advertencias, `texto_num_${campo.id}`, `${campo.etiqueta}: números escritos como texto (verifique separadores de miles y decimales)`, filaExcel);
      } else if (campo.tipo === 'fecha') {
        d[campo.id] = aFecha(v);
        if (v !== null && v !== '' && !d[campo.id]) errs.push(`Fecha inválida («${v}»)`);
      } else {
        d[campo.id] = aTexto(v);
      }
    }
    const vc = perfil.valorCampo;
    const esLinea = perfilId === 'compras_det' || perfilId === 'ventas_det';
    // Fila de totales o de control: sin identificadores ni fecha, pero con valores.
    const sinIdent = esLinea ? (!d.referencia && !d.fecha && !d.numero) : (!d.serie && !d.numero && !d.fecha);
    if (sinIdent) {
      if (typeof d[vc] === 'number') control.push({ fila: filaExcel, valor: d[vc], datos: d });
      continue;
    }
    // Línea de detalle sin producto, cantidad ni valor (p. ej. renglones de comentario): se omite sin afectar totales.
    if (esLinea && !errs.length && !d.referencia && !d[vc] && !d.cantidad && !d.unidades) {
      anotar(notas.advertencias, 'linea_vacia', 'Líneas sin producto, cantidad ni valor (se omiten; no afectan los totales)', filaExcel);
      continue;
    }
    if (!d.fecha && !errs.some((e) => e.startsWith('Fecha'))) errs.push('Fecha vacía');
    if (d[vc] === null && !errs.some((e) => e.includes('no numérico'))) errs.push(`${perfil.campos.find((c) => c.id === vc).etiqueta} vacío`);
    if (esLinea && !d.referencia && !errs.length) {
      d.referencia = 'SIN CÓDIGO';
      anotar(notas.advertencias, 'sin_codigo', 'Líneas con valor pero sin código de producto (se conservan como «SIN CÓDIGO»)', filaExcel, d[vc]);
    }

    let sinFactura = false;
    if (perfilId === 'compras_det') {
      sinFactura = !d.serie || !d.numero || d.numero === '-1' || d.numero === '0';
    } else if (!d.numero) errs.push('Número de documento vacío');
    if (errs.length) {
      excluidas.push({ fila: filaExcel, errores: errs, datos: d });
      for (const e of errs) anotar(notas.errores, e.replace(/«.*»/, '').trim(), e.replace(/\s*\(«.*»\)/, ''), filaExcel);
      continue;
    }

    // Clave natural (para detectar duplicados al publicar)
    let clave;
    if (perfilId === 'compras_det') {
      const base = sinFactura
        ? `ALB|${d.serie_alb}|${d.num_alb}|${d.referencia}|${d.talla}|${d.color}`
        : `${d.serie}|${d.numero}|${d.serie_alb}|${d.num_alb}|${d.referencia}|${d.talla}|${d.color}`;
      const s = (secuencias.get(base) || 0) + 1;
      secuencias.set(base, s);
      if (s > 1) anotar(notas.advertencias, 'linea_repetida', 'Líneas con la misma referencia repetidas en un documento (se conservan todas)', filaExcel);
      clave = `${base}#${s}`;
      if (sinFactura) anotar(notas.advertencias, 'sin_factura', 'Entradas de almacén sin factura asociada (se mostrarán aparte, no suman a compras)', filaExcel, d.importe);
    } else if (perfilId === 'ventas_det') {
      const base = `${d.serie}|${d.numero}|${d.referencia}`;
      const s = (secuencias.get(base) || 0) + 1;
      secuencias.set(base, s);
      clave = `${base}#${s}`;
      if (!d.linea) anotar(notas.advertencias, 'sin_linea', 'Productos sin línea informada (se asignarán por reglas o quedarán «Sin línea»)', filaExcel);
    } else {
      clave = `${d.serie}|${d.numero}`;
      if (clavesDoc.has(clave)) {
        excluidas.push({ fila: filaExcel, errores: [`Documento repetido en el archivo (primera aparición en la fila ${clavesDoc.get(clave)})`], datos: d });
        anotar(notas.errores, 'doc_repetido', 'Documento repetido dentro del archivo (se conserva la primera aparición)', filaExcel);
        continue;
      }
      clavesDoc.set(clave, filaExcel);
      if (typeof d.impuestos === 'number' && typeof d.total === 'number' && Math.abs(d.base + d.impuestos - d.total) > 2) {
        anotar(notas.advertencias, 'total_distinto',
          'Total distinto de base + IVA (por ejemplo, retenciones). No afecta: el tablero usa la base sin IVA', filaExcel, d.total - d.base - d.impuestos);
      }
    }

    // Advertencias de contenido
    if (d.fecha > hoy) anotar(notas.advertencias, 'fecha_futura', 'Fechas posteriores a hoy', filaExcel);
    if (!sinFactura && d.serie) {
      const conf = series[d.serie];
      if (!conf) anotar(notas.advertencias, `serie_${d.serie}`, `Serie «${d.serie}» sin configurar (se clasificará por el signo del valor; revise Configuración)`, filaExcel, d[vc]);
      else if (conf.tipo === 'factura' && d[vc] < 0) anotar(notas.advertencias, 'factura_negativa', 'Documentos de tipo factura con valor negativo', filaExcel, d[vc]);
    }
    if (perfil.fuente === 'ventas' && !d.nif && !d.codigo) anotar(notas.advertencias, 'sin_id_tercero', 'Clientes sin NIT ni código', filaExcel);

    // Compras: el ámbito es la serie del documento («ALB» para entradas sin factura). Una carga «solo gastos» declara las
    // series de gastos y, al sustituir, solo retira lo publicado de esas series.
    const ambito = perfil.fuente === 'compras' ? (sinFactura ? 'ALB' : String(d.serie)) : '*';
    registros.push({ tipo: perfilId, clave, ambito, fecha: d.fecha, valor: d[vc], fila: filaExcel, datos: d, sinFactura });
  }

  const suma = registros.reduce((a, r) => a + (r.valor || 0), 0);
  const sumaExcluidas = excluidas.reduce((a, r) => a + (typeof r.datos[perfil.valorCampo] === 'number' ? r.datos[perfil.valorCampo] : 0), 0);
  const fechas = registros.map((r) => r.fecha).sort();
  const resumen = {
    perfil: perfilId,
    registros: registros.length,
    excluidas: excluidas.length,
    suma,
    suma_excluidas: sumaExcluidas,
    fecha_min: fechas[0] || null,
    fecha_max: fechas[fechas.length - 1] || null,
    control: control.length ? control.map((c) => ({ fila: c.fila, valor: c.valor })) : [],
  };
  if (control.length === 1) {
    resumen.total_control = control[0].valor;
    resumen.diferencia_control = suma + sumaExcluidas - control[0].valor;
  }
  return { registros, excluidas, control, notas, resumen };
}

// Inventario a una fecha de corte: una fila por referencia (y talla/color), sin fecha en las filas.
// «.» o «-» en talla y color significan «sin dato». La valoración se guarda redondeada a centavos.
function interpretarCorte({ filas, inicio, filaEnc, mapeo, perfil, fechaCorte, almacen }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaCorte || '')) throw new Error('Indique la fecha de corte del inventario.');
  const notas = nuevoRegistro();
  const registros = [];
  const excluidas = [];
  const control = [];
  const secuencias = new Map();
  const sinSimbolo = (s) => (/^[.\-–]$/.test(s) ? '' : s);
  const alm = String(almacen || '').trim();
  const conValoracion = mapeo.valoracion !== undefined && mapeo.valoracion !== null && mapeo.valoracion !== '';

  for (let i = filaEnc + 1; i < filas.length; i++) {
    const f = filas[i];
    const filaExcel = inicio + i + 1;
    if (!f || f.every((c) => c === null || c === '')) continue;
    const d = {};
    const errs = [];
    for (const campo of perfil.campos) {
      const col = mapeo[campo.id];
      const v = col === undefined || col === null || col === '' ? null : f[col];
      if (campo.tipo === 'numero') {
        const n = aNumero(v);
        d[campo.id] = n.valor;
        if (n.invalido) errs.push(`${campo.etiqueta}: valor no numérico («${v}»)`);
        else if (n.desdeTexto) anotar(notas.advertencias, `texto_num_${campo.id}`, `${campo.etiqueta}: números escritos como texto (verifique separadores de miles y decimales)`, filaExcel);
      } else {
        d[campo.id] = aTexto(v);
      }
    }
    d.talla = sinSimbolo(d.talla);
    d.color = sinSimbolo(d.color);
    d.almacen = d.almacen || alm;
    // Fila de totales: sin referencia, con existencias o valoración.
    if (!d.referencia) {
      if (typeof d.cantidad === 'number' || typeof d.valoracion === 'number') control.push({ fila: filaExcel, valor: d.valoracion, cantidad: d.cantidad });
      else anotar(notas.advertencias, 'fila_sin_ref', 'Filas sin referencia ni valores (se omiten)', filaExcel);
      continue;
    }
    if (d.cantidad === null && !errs.length) errs.push('Existencia vacía');
    if (errs.length) {
      excluidas.push({ fila: filaExcel, errores: errs, datos: d });
      for (const e of errs) anotar(notas.errores, e.replace(/«.*»/, '').trim(), e.replace(/\s*\(«.*»\)/, ''), filaExcel);
      continue;
    }
    if (conValoracion && d.valoracion === null) anotar(notas.advertencias, 'sin_valoracion', 'Referencias sin valoración (se muestran como «No disponible», no como cero)', filaExcel);
    if (d.cantidad < 0) anotar(notas.advertencias, 'stock_negativo', 'Referencias con existencia negativa (se conservan tal como vienen; revise el sistema de inventario)', filaExcel, d.valoracion ?? undefined);
    if (d.cantidad === 0 && d.valoracion) anotar(notas.advertencias, 'cero_con_valor', 'Referencias con existencia cero y valoración distinta de cero', filaExcel, d.valoracion);
    if (d.cantidad > 0 && d.valoracion < 0) anotar(notas.advertencias, 'valor_negativo', 'Referencias con existencia positiva y valoración negativa', filaExcel, d.valoracion);

    const base = `${fechaCorte}|${d.almacen}|${d.referencia}|${d.talla}|${d.color}`;
    const s = (secuencias.get(base) || 0) + 1;
    secuencias.set(base, s);
    if (s > 1) anotar(notas.advertencias, 'ref_repetida', 'Referencias repetidas con la misma talla y color (se conservan todas y se suman)', filaExcel);
    const valor = typeof d.valoracion === 'number' ? Math.round(d.valoracion * 100) / 100 : null;
    registros.push({ tipo: perfil.id, clave: `${base}#${s}`, ambito: d.almacen || '*', fecha: fechaCorte, valor, fila: filaExcel, datos: d });
  }

  const sumar = (arr, f) => arr.reduce((a, x) => a + (typeof f(x) === 'number' ? f(x) : 0), 0);
  const suma = sumar(registros, (r) => r.valor);
  const sumaExcluidas = sumar(excluidas, (r) => r.datos.valoracion);
  const sumaCantidad = sumar(registros, (r) => r.datos.cantidad);
  const sumaCantidadExcluidas = sumar(excluidas, (r) => r.datos.cantidad);
  const resumen = {
    perfil: perfil.id,
    registros: registros.length,
    excluidas: excluidas.length,
    suma,
    suma_excluidas: sumaExcluidas,
    suma_cantidad: sumaCantidad,
    suma_cantidad_excluidas: sumaCantidadExcluidas,
    referencias: new Set(registros.map((r) => r.datos.referencia)).size,
    fecha_corte: fechaCorte,
    almacen: alm,
    fecha_min: registros.length ? fechaCorte : null,
    fecha_max: registros.length ? fechaCorte : null,
    control: control.map((c) => ({ fila: c.fila, valor: c.valor, cantidad: c.cantidad })),
  };
  if (control.length === 1) {
    if (typeof control[0].valor === 'number') {
      resumen.total_control = control[0].valor;
      resumen.diferencia_control = suma + sumaExcluidas - control[0].valor;
    }
    if (typeof control[0].cantidad === 'number') {
      resumen.total_control_cantidad = control[0].cantidad;
      resumen.diferencia_control_cantidad = sumaCantidad + sumaCantidadExcluidas - control[0].cantidad;
    }
  }
  return { registros, excluidas, control, notas, resumen };
}

// Fecha de corte en el nombre del archivo: «30112026», «30-11-2026», «2026-11-30» o «20261130».
export function fechaEnNombre(nombre) {
  const s = String(nombre || '');
  let m = s.match(/(?:^|\D)(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:\D|$)/);
  if (m) { const r = isoValida(+m[1], +m[2], +m[3]); if (r) return r; }
  m = s.match(/(?:^|\D)(\d{2})[-_.]?(\d{2})[-_.]?(20\d{2})(?:\D|$)/);
  if (m) return isoValida(+m[3], +m[2], +m[1]);
  return null;
}

// Período sugerido: desde el primer día del mes de la primera fecha hasta la última fecha.
export function periodoSugerido(fechaMin, fechaMax) {
  if (!fechaMin || !fechaMax) return { desde: null, hasta: null };
  return { desde: `${fechaMin.slice(0, 7)}-01`, hasta: fechaMax };
}

// Período principal: el bloque de meses consecutivos con más registros. Evita que una fecha
// aislada (p. ej. un documento de 2021 dentro de un archivo de 2025) amplíe la cobertura declarada.
export function periodoPrincipal(registros) {
  if (!registros.length) return { desde: null, hasta: null, fuera: 0 };
  const porMes = new Map();
  for (const r of registros) { const ym = r.fecha.slice(0, 7); porMes.set(ym, (porMes.get(ym) || 0) + 1); }
  const meses = [...porMes.keys()].sort();
  const sig = (ym) => { let [y, m] = ym.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${String(m).padStart(2, '0')}`; };
  let mejor = null, actual = null;
  for (const ym of meses) {
    if (actual && sig(actual.fin) === ym) { actual.fin = ym; actual.n += porMes.get(ym); }
    else { actual = { ini: ym, fin: ym, n: porMes.get(ym) }; }
    if (!mejor || actual.n > mejor.n) mejor = { ...actual };
  }
  const desde = `${mejor.ini}-01`;
  const dentro = registros.filter((r) => r.fecha.slice(0, 7) >= mejor.ini && r.fecha.slice(0, 7) <= mejor.fin);
  const hasta = dentro.map((r) => r.fecha).sort().pop();
  return { desde, hasta, fuera: registros.length - dentro.length };
}

export const finDeMes = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
