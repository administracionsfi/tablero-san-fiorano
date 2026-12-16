// Configuración editable por Gestión: series, reglas de categoría y de línea, canales y catálogo de líneas.
// Los cambios no modifican los registros publicados: cambian cómo se interpretan al construir el tablero.
import { h, aviso } from '../util/dom.js';
import { moneda, numero, pct, fechaHora } from '../util/formato.js';
import { tarjeta, opc, avisoCaja, confirmar } from '../ui/componentes.js';
import { CONFIG_DEFECTO, ORDEN_CATEGORIAS, GRUPOS_COMPRA, ORDEN_GRUPOS, grupoDeSerie, grupoDeCategoria, FINALIDADES_GASTO, FINALIDAD_PENDIENTE } from '../modelo/config_defecto.js';
import { agrupar } from '../modelo/consultas.js';

const TIPOS_VENTA = [['factura', 'Factura'], ['nota_credito', 'Nota crédito'], ['otro', 'Otro']];
const TIPOS_COMPRA = [['factura', 'Factura'], ['documento_soporte', 'Documento soporte'], ['ajuste', 'Ajuste / devolución'], ['otro', 'Otro']];
// Grupo de una serie: solo para documentos sin detalle y para el alcance de las cargas «solo compras» o «solo gastos».
const GRUPOS = [['compras', 'Compras'], ['gastos', 'Gastos'], ['sin_grupo', 'Sin grupo']];
// Grupo de una categoría: decide en qué sección (Compras, Gastos o Activos) se presenta cada línea.
const GRUPOS_CAT = [['compras', 'Compras'], ['gastos', 'Gastos'], ['activos', 'Activos'], ['sin_grupo', 'Pendiente de determinar']];
// Tipo de regla de categoría: por inicio de la referencia, por código de barras (12 a 14 dígitos) o por código alfabético.
const TIPOS_REGLA = [['prefijos', 'Empieza por'], ['codigo_barras', 'Código de barras'], ['alfabetico', 'Código alfabético']];

// Editor genérico de filas con campos de texto o selección.
function editor({ filas, campos, ordenable = false, nuevo }) {
  const datos = filas.map((f) => ({ ...f }));
  const cuerpo = h('tbody');
  const pintar = () => {
    cuerpo.replaceChildren(...datos.map((fila, i) => h('tr', null,
      campos.map((c) => h('td', { 'data-titulo': c.etiqueta }, c.opciones
        ? h('select', { class: 'campo campo-peq', 'aria-label': c.etiqueta, onchange: (e) => { fila[c.id] = c.booleano ? e.target.value === 'si' : e.target.value; } },
          c.opciones.map(([v, t]) => h('option', { value: v, selected: String(c.booleano ? (fila[c.id] ? 'si' : 'no') : fila[c.id] ?? '') === v }, t)))
        : h('input', { class: 'campo campo-peq', 'aria-label': c.etiqueta, value: fila[c.id] ?? '', placeholder: c.ayuda || '', onchange: (e) => { fila[c.id] = e.target.value; } }))),
      h('td', { class: 'celda-acciones' },
        ordenable ? h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Subir', disabled: i === 0, onclick: () => { [datos[i - 1], datos[i]] = [datos[i], datos[i - 1]]; pintar(); } }, '↑') : null,
        ordenable ? h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Bajar', disabled: i === datos.length - 1, onclick: () => { [datos[i + 1], datos[i]] = [datos[i], datos[i + 1]]; pintar(); } }, '↓') : null,
        h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Eliminar fila', onclick: () => { datos.splice(i, 1); pintar(); } }, '✕')))));
  };
  pintar();
  const el = h('div', null,
    h('div', { class: 'tabla-contenedor' }, h('table', { class: 'tabla tabla-editor' },
      h('thead', null, h('tr', null, campos.map((c) => h('th', { scope: 'col' }, c.etiqueta)), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Acciones')))), cuerpo)),
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { datos.push(nuevo()); pintar(); } }, '+ Agregar fila'));
  el.datos = datos;
  return el;
}

async function guardar(ctx, clave, valor, boton) {
  boton.disabled = true;
  try { await ctx.almacen.guardarConfig(clave, valor); aviso('Configuración guardada. Se recalculó el tablero.', 'ok'); await ctx.recargar('Aplicando la configuración…'); }
  catch (e) { aviso(e.message, 'error'); boton.disabled = false; }
}

function pie(ctx, clave, obtener, validar) {
  const b = h('button', { type: 'button', class: 'btn btn-pri', onclick: (e) => {
    const v = obtener();
    const err = validar ? validar(v) : null;
    if (err) { aviso(err, 'error'); return; }
    guardar(ctx, clave, v, e.currentTarget);
  } }, 'Guardar');
  const r = h('button', { type: 'button', class: 'btn btn-sec', onclick: async (e) => {
    const bt = e.currentTarget;
    if (await confirmar('Restablecer', 'Se restablecerán los valores iniciales de esta sección.', { aceptar: 'Restablecer' })) guardar(ctx, clave, structuredClone(CONFIG_DEFECTO[clave]), bt);
  } }, 'Valores iniciales');
  return h('div', { class: 'acciones' }, r, b);
}

export function render(raiz, ctx) {
  const { m, config } = ctx;
  // Los umbrales de alertas se editan en Calidad y alertas: un acceso en el encabezado (no ocupa un cuadro del mosaico).
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Configuración'),
    h('button', { type: 'button', class: 'btn-enlace cab-enlace', onclick: () => ctx.irA('calidad', { seccion: 'umbrales' }) }, 'Umbrales de alertas'),
    h('p', { class: 'nota' }, 'Estas reglas definen cómo se interpretan los archivos. Los valores marcados «por confirmar» son propuestas del diagnóstico. Guardar no modifica los registros publicados ni el archivo original; el tablero se recalcula con las nuevas reglas.')));

  // ---- Series de ventas
  const seriesV = Object.entries(config.series_ventas).map(([serie, v]) => ({ serie, ...v }));
  const sinConfV = [...new Set(m.ventas.docs.filter((d) => !d.serieConfigurada).map((d) => d.serie))];
  const edV = editor({ filas: seriesV, nuevo: () => ({ serie: '', tipo: 'factura', canal: 'Nacional', nombre: '' }), campos: [
    { id: 'serie', etiqueta: 'Serie' }, { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_VENTA }, { id: 'canal', etiqueta: 'Canal' }, { id: 'nombre', etiqueta: 'Descripción' }] });
  raiz.appendChild(tarjeta('Series de documentos de venta', opc({ id: 'sec-series-ventas', nota: 'El tipo define si el documento suma como factura o como nota crédito. Las notas crédito ya vienen en negativo en el archivo: no se restan dos veces.' }),
    sinConfV.length ? avisoCaja(`Series en los datos sin configurar: ${sinConfV.join(', ')}.`, 'aviso') : null, edV,
    pie(ctx, 'series_ventas', () => Object.fromEntries(edV.datos.filter((s) => s.serie.trim()).map(({ serie, ...r }) => [serie.trim().toUpperCase(), r])),
      (v) => (Object.keys(v).length ? null : 'Debe existir al menos una serie.'))));

  // ---- Series de compras
  // El grupo de configuraciones guardadas antes de existir este campo toma el valor inicial de la serie.
  const seriesC = Object.entries(config.series_compras).map(([serie, v]) => ({ serie, ...v, grupo: grupoDeSerie(serie, config) }));
  const sinConfC = [...new Set(m.compras.items.filter((d) => !d.serieConfigurada).map((d) => d.serie))];
  const edC = editor({ filas: seriesC, nuevo: () => ({ serie: '', tipo: 'factura', grupo: 'sin_grupo', nombre: '' }), campos: [
    { id: 'serie', etiqueta: 'Serie' }, { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_COMPRA }, { id: 'grupo', etiqueta: 'Grupo', opciones: GRUPOS }, { id: 'nombre', etiqueta: 'Descripción' }] });
  const porGrupo = [...agrupar(m.compras.items, (x) => x.grupo).values()].sort((a, b) => ORDEN_GRUPOS.indexOf(a.k) - ORDEN_GRUPOS.indexOf(b.k));
  raiz.appendChild(tarjeta('Series de documentos de compra', opc({ id: 'sec-series-compras', nota: 'El tipo define si el documento suma como factura o documento soporte, o si es un ajuste (devoluciones y notas, que restan). El grupo separa en el tablero las compras de inventario de los gastos.' }),
    sinConfC.length ? avisoCaja(`Series en los datos sin configurar: ${sinConfC.join(', ')}.`, 'aviso') : null,
    h('p', { class: 'nota' }, `Resultado actual: ${porGrupo.map((g) => `${GRUPOS_COMPRA[g.k] || g.k} ${moneda(g.valor)}`).join(' · ') || 'sin compras'}.`), edC,
    pie(ctx, 'series_compras', () => Object.fromEntries(edC.datos.filter((s) => s.serie.trim()).map(({ serie, ...r }) => [serie.trim().toUpperCase(), r])))));

  // ---- Reglas de categoría de compra
  // El tipo conserva las reglas por código de barras y por código alfabético al guardar (no se pierden).
  const reglas = config.reglas_categoria.map((r) => ({ tipo: r.alfabetico ? 'alfabetico' : r.codigo_barras ? 'codigo_barras' : 'prefijos', prefijos: (r.prefijos || []).join(', '), categoria: r.categoria, nota: r.nota || '' }));
  const edR = editor({ filas: reglas, ordenable: true, nuevo: () => ({ tipo: 'prefijos', prefijos: '', categoria: '', nota: '' }), campos: [
    { id: 'tipo', etiqueta: 'Tipo de regla', opciones: TIPOS_REGLA },
    { id: 'prefijos', etiqueta: 'Empieza por (separados por coma)', ayuda: 'p. ej. 5110, 5120' },
    { id: 'categoria', etiqueta: 'Categoría', ayuda: ORDEN_CATEGORIAS.slice(0, 5).join(', ') }, { id: 'nota', etiqueta: 'Nota' }] });
  const porCat = [...agrupar(m.compras.items, (x) => x.categoria).values()].sort((a, b) => b.valor - a.valor);
  raiz.appendChild(tarjeta('Categorías de compra', opc({ id: 'sec-categorias', nota: 'Se aplica la primera regla (de arriba hacia abajo) cuyo prefijo coincide con el inicio de la referencia. Las referencias son códigos de artículo o cuentas PUC.' }),
    h('p', { class: 'nota' }, `Resultado actual: ${porCat.map((g) => `${g.k} ${moneda(g.valor)}`).join(' · ') || 'sin compras'}.`), edR,
    pie(ctx, 'reglas_categoria', () => edR.datos.filter((r) => r.categoria.trim() && (r.tipo !== 'prefijos' || r.prefijos.trim())).map((r) => ({
      ...(r.tipo === 'alfabetico' ? { alfabetico: true } : r.tipo === 'codigo_barras' ? { codigo_barras: true } : { prefijos: r.prefijos.split(',').map((p) => p.trim()).filter(Boolean) }),
      categoria: r.categoria.trim(), nota: r.nota })))));

  // ---- Grupo de cada categoría (Compras, Gastos o Activos). Una categoría sin grupo queda pendiente de determinar.
  const catsConocidas = [...new Set([...config.reglas_categoria.map((r) => r.categoria), ...Object.values(config.excepciones_categoria || {}),
    ...Object.keys(CONFIG_DEFECTO.grupos_categoria), ...Object.keys(config.grupos_categoria || {})].filter(Boolean))];
  const edG = editor({ filas: catsConocidas.map((categoria) => ({ categoria, grupo: grupoDeCategoria(categoria, config) })), nuevo: () => ({ categoria: '', grupo: 'sin_grupo' }),
    campos: [{ id: 'categoria', etiqueta: 'Categoría' }, { id: 'grupo', etiqueta: 'Grupo', opciones: GRUPOS_CAT }] });
  raiz.appendChild(tarjeta('Grupo de cada categoría', opc({ id: 'sec-grupos-categoria', nota: 'Decide en qué sección se presenta cada línea: Compras (materias primas, envase, empaque y mercancía), Gastos (servicios y gastos de funcionamiento o apoyo) o Activos (maquinaria y equipo y otros activos). Las líneas de una categoría «Pendiente de determinar» no se suman en ninguna sección y se señalan en Calidad y alertas.' }), edG,
    pie(ctx, 'grupos_categoria', () => Object.fromEntries(edG.datos.filter((x) => x.categoria.trim()).map((x) => [x.categoria.trim(), x.grupo])))));

  // ---- Finalidad de los gastos (por la cuenta PUC de la línea). Sin regla que coincida: finalidad pendiente de asignación.
  const edF = editor({ filas: (config.reglas_finalidad || []).map((r) => ({ prefijos: (r.prefijos || []).join(', '), finalidad: r.finalidad, nota: r.nota || '' })), ordenable: true,
    nuevo: () => ({ prefijos: '', finalidad: FINALIDADES_GASTO[0], nota: '' }), campos: [
      { id: 'prefijos', etiqueta: 'Cuenta empieza por (separados por coma)', ayuda: 'p. ej. 51' },
      { id: 'finalidad', etiqueta: 'Finalidad', opciones: FINALIDADES_GASTO.map((x) => [x, x]) }, { id: 'nota', etiqueta: 'Nota' }] });
  raiz.appendChild(tarjeta('Finalidad de los gastos', opc({ id: 'sec-finalidad', nota: `Se aplica la primera regla (de arriba hacia abajo) cuyo prefijo coincide con el inicio de la cuenta PUC del gasto. Si ninguna coincide, el gasto sigue en Gastos como «${FINALIDAD_PENDIENTE}».` }), edF,
    pie(ctx, 'reglas_finalidad', () => edF.datos.filter((r) => r.prefijos.trim()).map((r) => ({ prefijos: r.prefijos.split(',').map((p) => p.trim()).filter(Boolean), finalidad: r.finalidad, nota: r.nota })))));

  // ---- Excepciones por referencia
  const exc = Object.entries(config.excepciones_categoria || {}).map(([referencia, categoria]) => ({ referencia, categoria }));
  const edE = editor({ filas: exc, nuevo: () => ({ referencia: '', categoria: '' }), campos: [{ id: 'referencia', etiqueta: 'Referencia exacta' }, { id: 'categoria', etiqueta: 'Categoría' }] });
  raiz.appendChild(tarjeta('Excepciones de categoría por referencia', opc({ nota: 'Corrige la categoría de una referencia puntual sin cambiar las reglas generales. La clasificación original se conserva en el registro.' }), edE,
    pie(ctx, 'excepciones_categoria', () => Object.fromEntries(edE.datos.filter((x) => x.referencia.trim() && x.categoria.trim()).map((x) => [x.referencia.trim().toUpperCase(), x.categoria.trim()])))));

  // ---- Líneas
  const edCat = editor({ filas: config.lineas.map((l) => ({ linea: l })), nuevo: () => ({ linea: '' }), campos: [{ id: 'linea', etiqueta: 'Línea' }] });
  raiz.appendChild(tarjeta('Catálogo de líneas', opc({ nota: 'Las líneas que lleguen en los archivos y no estén aquí se presentan para revisión en «Líneas y productos».' }), edCat,
    pie(ctx, 'lineas', () => edCat.datos.map((x) => x.linea.trim()).filter(Boolean))));

  seccionLineaReferencia(raiz, ctx);

  const edL = editor({ filas: (config.reglas_linea || []).map((r) => ({ prefijos: (r.prefijos || []).join(', '), linea: r.linea })), ordenable: true, nuevo: () => ({ prefijos: '', linea: '' }),
    campos: [{ id: 'prefijos', etiqueta: 'Código empieza por (separados por coma)' }, { id: 'linea', etiqueta: 'Línea asignada' }] });
  raiz.appendChild(tarjeta('Asignación de línea por código', opc({ id: 'sec-reglas-linea', nota: 'Solo se usa cuando el archivo no informa la línea. La línea del archivo siempre tiene prioridad y se conserva.' }), edL,
    pie(ctx, 'reglas_linea', () => edL.datos.filter((r) => r.prefijos.trim() && r.linea.trim()).map((r) => ({ prefijos: r.prefijos.split(',').map((p) => p.trim()).filter(Boolean), linea: r.linea.trim() })))));

  // ---- Canales por NIT
  const canales = Object.entries(config.canales_nif || {}).map(([nif, canal]) => ({ nif, canal }));
  const ventasNif = new Map([...agrupar(m.ventas.docs, (d) => d.nif).values()].map((g) => [g.k, g]));
  const edN = editor({ filas: canales, nuevo: () => ({ nif: '', canal: '' }), campos: [{ id: 'nif', etiqueta: 'NIT' }, { id: 'canal', etiqueta: 'Canal' }] });
  raiz.appendChild(tarjeta('Canal por NIT de cliente', opc({ nota: `Para NIT genéricos (por ejemplo, ventas a consumidor final por la web). ${canales.map((c) => `${c.nif}: ${numero(ventasNif.get(c.nif)?.n || 0)} documentos, ${moneda(ventasNif.get(c.nif)?.valor || 0)}`).join(' · ')} (por confirmar).` }), edN,
    pie(ctx, 'canales_nif', () => Object.fromEntries(edN.datos.filter((x) => x.nif.trim() && x.canal.trim()).map((x) => [x.nif.trim(), x.canal.trim()])))));

}

// Encabezados aceptados para cargar la línea por referencia: la plantilla del tablero («Referencia», «Línea»)
// o el catálogo maestro de productos («id_producto», «categoria», «estado_clasificacion»).
const sinTilde = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s_]+/g, ' ');
const ENC_REF = ['referencia', 'codigo', 'id producto', 'referencia original', 'codigo producto'];
const ENC_LINEA = ['linea', 'linea de producto'];
const ENC_CATEGORIA = ['categoria', 'categoria de producto'];

function leerAsignacion(wb) {
  for (const hoja of wb.SheetNames) {
    const fs = window.XLSX.utils.sheet_to_json(wb.Sheets[hoja], { header: 1, defval: '' });
    const enc = (fs[0] || []).map(sinTilde);
    const iR = enc.findIndex((x) => ENC_REF.includes(x));
    let iL = enc.findIndex((x) => ENC_LINEA.includes(x));
    if (iL < 0) iL = enc.findIndex((x) => ENC_CATEGORIA.includes(x));
    if (iR < 0 || iL < 0) continue;
    const iE = enc.findIndex((x) => x === 'estado clasificacion' || x === 'estado');
    const filas = [], conflictos = [];
    const vistas = new Map();
    let vacias = 0;
    fs.slice(1).forEach((fila, i) => {
      const ref = String(fila[iR] ?? '').trim().toUpperCase();
      const lin = String(fila[iL] ?? '').trim();
      if (!ref || ref === 'TOTAL') return;
      if (!lin) { vacias++; return; }
      const previa = vistas.get(ref);
      if (previa && previa !== lin) { conflictos.push(`${ref} (${previa} / ${lin}, fila ${i + 2})`); return; }
      vistas.set(ref, lin);
      filas.push({ ref, lin, estado: iE >= 0 ? String(fila[iE] ?? '').trim().toUpperCase() : '' });
    });
    return { hoja, colRef: fs[0][iR], colLinea: fs[0][iL], filas, vacias, conflictos };
  }
  return null;
}

// Línea por referencia exacta: plantilla descargable con las referencias vendidas y carga desde Excel.
function seccionLineaReferencia(raiz, ctx) {
  const { m, config } = ctx;
  const actual = config.excepciones_linea || {};
  const refs = new Map();
  for (const l of m.ventas.lineas) {
    const r = refs.get(l.referencia) || { referencia: l.referencia, descripcion: l.descripcion, valor: 0, lineaArchivo: l.lineaOriginal, asignada: actual[String(l.referencia).toUpperCase()] || '' };
    r.valor += l.valor;
    refs.set(l.referencia, r);
  }
  const lista = [...refs.values()].sort((a, b) => b.valor - a.valor);
  const sinLinea = lista.filter((r) => !r.lineaArchivo && !r.asignada);
  const n = Object.keys(actual).length;

  const entrada = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', class: 'sr-only', id: 'archivo-lineas' });
  entrada.addEventListener('change', async () => {
    const f = entrada.files[0];
    if (!f) return;
    try {
      const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
      // Se busca la hoja que tenga ambas columnas (la plantilla trae primero la hoja «Información»).
      const a = leerAsignacion(wb);
      if (!a) throw new Error('El archivo debe tener una hoja con la referencia («Referencia» o «id_producto») y la línea («Línea» o «categoria») en la primera fila.');
      if (a.conflictos.length) throw new Error(`Hay referencias repetidas con líneas distintas; corrija el archivo antes de cargarlo: ${a.conflictos.slice(0, 5).join('; ')}${a.conflictos.length > 5 ? '…' : ''}.`);
      if (!a.filas.length) throw new Error('El archivo no trae ninguna referencia con línea.');
      const nuevo = { ...actual };
      for (const x of a.filas) nuevo[x.ref] = x.lin;
      // Validación contra las ventas publicadas: cuánto queda con línea después de la carga.
      const totalV = lista.reduce((s, r) => s + r.valor, 0);
      const cubiertas = lista.filter((r) => r.lineaArchivo || nuevo[String(r.referencia).toUpperCase()]);
      const valorCub = cubiertas.reduce((s, r) => s + r.valor, 0);
      const provisionales = a.filas.filter((x) => x.estado === 'PROVISIONAL').map((x) => x.ref);
      const otras = [...new Set(a.filas.map((x) => x.lin))].filter((l) => !config.lineas.includes(l));
      const texto = [
        `Hoja «${a.hoja}»: columnas «${a.colRef}» y «${a.colLinea}». Se asignarán ${numero(a.filas.length)} referencias${a.vacias ? ` (${numero(a.vacias)} filas sin línea se ignoran)` : ''}.`,
        `Ventas por artículo con línea después de la carga: ${numero(cubiertas.length)} de ${numero(lista.length)} referencias vendidas, ${totalV ? pct(valorCub / totalV) : '—'} del valor. Las demás quedan «Sin línea».`,
        provisionales.length ? `${numero(provisionales.length)} referencias vienen marcadas como provisionales en el archivo.` : '',
        otras.length ? `Líneas que no están en el catálogo de líneas (se mostrarán para revisión): ${otras.join(', ')}.` : '',
        'Los registros originales no se modifican.',
      ].filter(Boolean).join(' ');
      if (!await confirmar('Asignar líneas por referencia', texto, { aceptar: 'Guardar asignación' })) { entrada.value = ''; return; }
      entrada.disabled = true;
      await ctx.almacen.guardarConfig('excepciones_linea', nuevo);
      await ctx.almacen.guardarConfig('fuente_lineas', { archivo: f.name, hoja: a.hoja, columnas: [a.colRef, a.colLinea], fecha: new Date().toISOString(), referencias: a.filas.length, provisionales });
      aviso(`Líneas asignadas a ${numero(a.filas.length)} referencias. Se recalculó el tablero.`, 'ok', 8000);
      await ctx.recargar('Aplicando la asignación de líneas…');
    } catch (e) { aviso(e.message, 'error', 12000); entrada.disabled = false; }
    entrada.value = '';
  });
  const fuente = config.fuente_lineas?.archivo ? config.fuente_lineas : null;

  raiz.appendChild(tarjeta('Línea por referencia', opc({ id: 'sec-linea-referencia', nota: 'Los archivos de ventas por artículo no informan la línea. Cargue el catálogo maestro de productos (columnas «id_producto» y «categoria») o la plantilla de este tablero con la línea de cada referencia. La línea del archivo de ventas, si existe, siempre tiene prioridad.' }),
    fuente ? h('p', { class: 'nota' }, `Última asignación cargada: «${fuente.archivo}» (hoja «${fuente.hoja}»), ${fechaHora(fuente.fecha)}: ${numero(fuente.referencias)} referencias${fuente.provisionales?.length ? `, ${numero(fuente.provisionales.length)} marcadas como provisionales en el archivo` : ''}.`) : null,
    h('div', { class: 'mini-kpis' },
      h('div', null, h('span', null, 'Referencias vendidas'), h('strong', null, numero(lista.length))),
      h('div', null, h('span', null, 'Con línea asignada'), h('strong', null, numero(lista.length - sinLinea.length))),
      h('div', null, h('span', null, 'Sin línea'), h('strong', null, numero(sinLinea.length))),
      h('div', null, h('span', null, 'Ventas sin línea'), h('strong', null, moneda(sinLinea.reduce((a, r) => a + r.valor, 0))))),
    h('div', { class: 'acciones' },
      h('button', { type: 'button', class: 'btn btn-sec', onclick: () => ctx.descargar({ nombre: 'plantilla_lineas', hojas: [{ nombre: 'Lineas', columnas: [
        { id: 'referencia', titulo: 'Referencia' }, { id: 'descripcion', titulo: 'Descripción' }, { id: 'valor', titulo: 'Ventas netas sin IVA (informativo)', tipo: 'moneda', total: false },
        { id: 'linea', titulo: 'Línea', valor: (r) => r.lineaArchivo || r.asignada || '' }], filas: lista }], extra: [['Instrucciones', 'Complete la columna «Línea» y cargue el archivo en Configuración → Línea por referencia. No cambie la columna «Referencia».']] }) }, 'Descargar plantilla'),
      h('label', { class: 'btn btn-pri', for: 'archivo-lineas', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter') entrada.click(); } }, 'Cargar asignación desde Excel', entrada),
      n ? h('button', { type: 'button', class: 'btn btn-sec', onclick: async (e) => {
        const b = e.currentTarget;
        if (!await confirmar('Quitar asignaciones', `Se quitarán las ${numero(n)} asignaciones de línea por referencia.`, { aceptar: 'Quitar', peligro: true })) return;
        try { await ctx.almacen.guardarConfig('fuente_lineas', {}); } catch { /* la fuente es informativa */ }
        guardar(ctx, 'excepciones_linea', {}, b);
      } }, 'Quitar asignaciones') : null)));
}
