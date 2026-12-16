// Carga de archivos: Excel (ventas y compras) y extractos bancarios en PDF.
// Flujo: seleccionar → detectar hoja/encabezados/perfil → mapear → previsualizar y validar →
// guardar borrador → publicar. Nada se publica hasta confirmar; una carga fallida no altera lo publicado.
import { h, limpiar, aviso } from '../util/dom.js';
import { moneda, numero, fecha, fechaHora, pct } from '../util/formato.js';
import { asignarLinea, PREFIJO_GRUPO } from '../modelo/datos.js';
import { grupoDeSerie } from '../modelo/config_defecto.js';
import { tarjeta, opc, tabla, avisoCaja, cargando, confirmar, selector } from '../ui/componentes.js';
import { leerLibro, detectarEncabezado, encabezadosDe, detectarPerfil, detectarMapeo, interpretar, periodoPrincipal, finDeMes, aNumero, aFecha, fechaEnNombre } from '../ingest/lector.js';
import { PERFILES, TIPOS_CARGA } from '../ingest/perfiles.js';
import { leerExtracto, BANCOS } from '../ingest/pdfbanco.js';

const est = { cola: [], actual: null };
let secuencia = 0;

const esPdf = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const esExcel = (f) => /\.(xlsx|xlsm|xls|csv)$/i.test(f.name);
const ESTADO = { pendiente: 'Pendiente de revisión', procesando: 'Leyendo y verificando…', revision: 'Requiere revisión', duplicado: 'Ya estaba publicado',
  borrador: 'Guardado como borrador', publicada: 'Publicado', descartado: 'Descartado', error: 'No se pudo cargar' };
const porRevisar = (it) => it.estado === 'pendiente' || it.estado === 'revision';

export function render(raiz, ctx) {
  // Solo se repinta si el usuario sigue en esta sección (las lecturas de archivos son asíncronas).
  const repintar = () => { if (!/^#\/cargar/.test(location.hash)) return; limpiar(raiz); render(raiz, ctx); };
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Cargar datos'),
    h('p', { class: 'nota' }, 'Los Excel se revisan antes de publicarse. Los extractos bancarios en PDF se publican solos cuando todos sus datos se leen con seguridad y los saldos cuadran; si no, quedan para revisión. Volver a cargar el mismo documento no lo duplica.')));
  if (est.actual) {
    const it = est.cola.find((x) => x.id === est.actual);
    if (it) { (it.tipo === 'pdf' ? asistentePdf : asistenteExcel)(raiz, ctx, it, repintar); return; }
    est.actual = null;
  }
  seleccion(raiz, ctx, repintar);
}

// ------------------------------------------------------------------ Selección y cola
function seleccion(raiz, ctx, repintar) {
  const entrada = h('input', { type: 'file', multiple: true, accept: '.xlsx,.xlsm,.xls,.csv,.pdf', class: 'sr-only', id: 'archivos-carga' });
  const agregar = (files) => {
    const pdfs = [];
    for (const f of files) {
      const tipo = esPdf(f) ? 'pdf' : esExcel(f) ? 'excel' : null;
      if (!tipo) { aviso(`«${f.name}»: formato no admitido. Use Excel (.xlsx, .xls, .csv) o PDF.`, 'error'); continue; }
      const it = { id: ++secuencia, file: f, nombre: tipo === 'pdf' ? enmascararNombre(f.name) : f.name, tipo, estado: 'pendiente', mensaje: '' };
      est.cola.push(it);
      if (tipo === 'pdf') pdfs.push(it);
    }
    // La cola de archivos aparece como un cuadro más del mosaico, junto a la selección.
    if (pdfs.length) encolarExtractos(ctx, pdfs, repintar); else repintar();
  };
  entrada.addEventListener('change', () => agregar([...entrada.files]));
  const zona = h('label', { class: 'zona-carga', for: 'archivos-carga', tabindex: '0' },
    h('span', { class: 'zona-icono', 'aria-hidden': 'true' }, '⇪'),
    h('strong', null, 'Seleccione o arrastre aquí uno o varios archivos'),
    h('span', { class: 'nota' }, 'Excel de ventas, compras o inventario (.xlsx, .xls, .csv) y extractos bancarios en PDF.'), entrada);
  zona.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); entrada.click(); } });
  zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('arrastrando'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('arrastrando'));
  zona.addEventListener('drop', (e) => { e.preventDefault(); zona.classList.remove('arrastrando'); agregar([...e.dataTransfer.files]); });

  raiz.appendChild(tarjeta('1. Seleccionar archivos', zona,
    h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-sec', onclick: () => { est.cola.push({ id: ++secuencia, file: null, nombre: 'Extracto digitado manualmente', tipo: 'pdf', manual: true, estado: 'pendiente' }); est.actual = secuencia; repintar(); } }, 'Registrar un saldo bancario sin PDF'))));

  if (est.cola.length) {
    const enCurso = (x) => porRevisar(x) || x.estado === 'procesando';
    raiz.appendChild(tarjeta('Archivos seleccionados', opc({ nota: 'Los Excel se revisan uno a uno: puede guardarlos como borrador o publicarlos. Los extractos PDF se publican solos si pasan la verificación; los que no, indican el motivo y quedan para revisión.' }),
      h('ul', { class: 'lista-cola', 'aria-live': 'polite' }, est.cola.map((it) => h('li', { class: `cola-item cola-${it.estado}` },
        h('span', { class: 'cola-tipo' }, it.tipo === 'pdf' ? 'PDF' : 'Excel'),
        h('span', { class: 'cola-nombre' }, it.nombre, it.mensaje ? h('small', null, ` · ${it.mensaje}`) : null),
        h('span', { class: 'cola-estado' }, ESTADO[it.estado]),
        porRevisar(it) ? h('button', { type: 'button', class: 'btn btn-pri btn-peq', onclick: () => { est.actual = it.id; repintar(); } }, 'Revisar') : null,
        it.estado === 'procesando' ? null : h('button', { type: 'button', class: 'btn-icono', 'aria-label': `Quitar ${it.nombre} de la lista`, onclick: () => { est.cola = est.cola.filter((x) => x !== it); repintar(); } }, '✕')))),
      est.cola.some((x) => !enCurso(x)) ? h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { est.cola = est.cola.filter(enCurso); repintar(); } }, 'Limpiar archivos procesados')) : null));
  }
  raiz.appendChild(tarjeta('Archivos esperados', h('ul', { class: 'lista-simple' },
    Object.values(PERFILES).map((p) => h('li', null, h('strong', null, `${p.nombre}: `), p.descripcion)),
    h('li', null, h('strong', null, 'Extracto bancario: '), 'PDF descargado del banco, un archivo por cuenta y período. Puede soltar varios a la vez: se leen en orden de fecha y se publican solos cuando saldo inicial + abonos − cargos = saldo final.')),
  h('p', null, h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('historial') }, 'Ver historial de cargas'))));
}

// ------------------------------------------------------------------ Utilidades comunes
function publicadosDeTipo(m, tipo) {
  switch (tipo) {
    case 'ventas_doc': return m.ventas.docs.filter((d) => d.fuente === 'Documento').map((d) => ({ k: d.k, fecha: d.fecha, valor: d.valor, ambito: '*' }));
    case 'ventas_det': return m.ventas.lineas.map((d) => ({ k: d.k, fecha: d.fecha, valor: d.valor, ambito: '*' }));
    // El alcance de una carga «solo gastos» o «solo compras» son las series de ese grupo (grupoSerie), no el grupo de cada línea.
    case 'compras_doc': return [...m.compras.docsArchivo.values()].map((d) => ({ k: d.k, fecha: d.fecha, valor: d.baseDoc, ambito: d.serie, grupo: d.grupoSerie }));
    case 'compras_det': return [...m.compras.lineas, ...m.compras.sinFactura].map((d) => ({ k: d.k, fecha: d.fecha, valor: d.valor, ambito: d.serie, grupo: d.grupoSerie }));
    case 'banco': return m.bancos.extractos.map((e) => ({ k: e.k, fecha: e.hasta, valor: e.saldoFinal, ambito: `${e.banco}|${e.cuenta4}` }));
    case 'inventario': return m.inventario.items.map((d) => ({ k: d.k, fecha: d.corte, valor: d.valoracion, ambito: d.ambito }));
    default: return [];
  }
}

async function revisarArchivoRepetido(ctx, hash) {
  try {
    const cargas = await ctx.almacen.listarCargas();
    return cargas.filter((c) => c.hash_archivo === hash && c.estado !== 'revertida');
  } catch { return []; }
}

async function cargasDeTipo(ctx, tipo) {
  try { return (await ctx.almacen.listarCargas()).filter((c) => c.tipo === tipo && c.estado === 'publicada'); } catch { return []; }
}

// ------------------------------------------------------------------ Extractos: utilidades
// Los nombres de los PDF del banco suelen traer el número de cuenta completo: se enmascaran antes de guardarlos.
const enmascararNombre = (n) => n.replace(/\d{6,}/g, (d) => `****${d.slice(-4)}`);

function armarExtracto(x) {
  const ambito = `${x.banco}|${x.cuenta4}`;
  return {
    registro: {
      tipo: 'banco', clave: `${x.banco}|${x.cuenta4}|${x.desde}|${x.hasta}`, ambito, fecha: x.hasta, valor: x.sf, fila: null,
      datos: { banco: x.banco, cuenta4: x.cuenta4, tipo_cuenta: x.tipoCuenta || '', desde: x.desde, hasta: x.hasta, saldo_inicial: x.si, saldo_final: x.sf,
        pagina_saldo_inicial: x.pagSI || null, pagina_saldo_final: x.pagSF || null, ingreso: x.ingreso, confianza: x.confianza || null, verificacion: x.verificacion || null },
    },
    carga: {
      tipo: 'banco', archivo: x.archivo, hoja: null, hash_archivo: x.hash, tamano: x.tamano || null,
      modo: x.modo || 'agregar', periodo_desde: x.desde, periodo_hasta: x.hasta, ambitos: [ambito], registros: 1,
      resumen: { perfil: 'banco', registros: 1, suma: x.sf, fecha_min: x.desde, fecha_max: x.hasta, paginas: x.numPaginas || null }, mapeo: {},
    },
  };
}

// Extracto anterior de la misma cuenta. Algunos bancos (p. ej. Bancolombia) inician el período
// el mismo día del corte anterior, por eso se acepta hasta ≤ desde.
function anteriorDe(extractos, banco, cuenta4, desde, hasta) {
  return extractos.filter((e) => e.banco === banco && e.cuenta4 === cuenta4 && e.hasta <= desde && !(e.desde === desde && e.hasta === hasta))
    .sort((a, b) => b.hasta.localeCompare(a.hasta))[0] || null;
}

const NOMBRE_DATO = { banco: 'el banco', cuenta: 'el número de cuenta', desde: 'la fecha inicial', hasta: 'la fecha de corte', saldoInicial: 'el saldo inicial', saldoFinal: 'el saldo final' };

// Regla para publicar sin revisión: todos los datos encontrados sin confianza baja y el cuadre
// saldo inicial + abonos − cargos = saldo final verificado. Si el PDF no trae totales, todos los datos deben tener confianza alta.
function evaluarAutomatico(p) {
  if (!p) return ['No se pudo leer el PDF.'];
  if (p.requiereClave) return ['El PDF está protegido con contraseña.'];
  if (!p.propuesta) return [p.error || 'El PDF no tiene texto legible.'];
  const r = p.propuesta;
  const motivos = [];
  for (const [k, n] of Object.entries(NOMBRE_DATO)) {
    if (!r[k]) motivos.push(`No se encontró ${n}.`);
    else if (r[k].confianza === 'baja') motivos.push(`Confianza baja en ${n}.`);
  }
  if (!motivos.length && r.desde.valor > r.hasta.valor) motivos.push('El período leído no es válido.');
  if (!motivos.length) {
    if (r.cuadre && !r.cuadre.ok) motivos.push(`Los saldos no cuadran: saldo inicial + abonos − cargos difiere del saldo final en ${moneda(r.cuadre.diferencia)}.`);
    else if (!r.cuadre && Object.keys(NOMBRE_DATO).some((k) => r[k].confianza !== 'alta')) motivos.push('El extracto no trae totales de abonos y cargos para verificar los saldos, y algún dato tiene confianza media.');
  }
  return motivos;
}

// Lee, verifica y publica extractos sin revisión manual. Los que no cumplen la regla quedan «Requiere revisión».
let procesoExtractos = Promise.resolve();
function encolarExtractos(ctx, items, repintar) {
  for (const it of items) { it.estado = 'procesando'; it.mensaje = 'Leyendo y verificando…'; }
  repintar();
  procesoExtractos = procesoExtractos.then(() => procesarExtractos(ctx, items, repintar)).catch((e) => aviso(e.message, 'error', 12000));
  return procesoExtractos;
}

async function procesarExtractos(ctx, items, repintar) {
  for (const it of items) {
    try { it.p = await leerExtracto(it.file); } catch (e) { it.p = { error: `No se pudo leer el PDF: ${e.message}` }; }
  }
  // En orden de fecha de corte, para verificar la continuidad entre extractos del mismo lote.
  const ordenados = [...items].sort((a, b) => (a.p?.propuesta?.hasta?.valor || '9999').localeCompare(b.p?.propuesta?.hasta?.valor || '9999'));
  const publicados = ctx.m.bancos.extractos.map((e) => ({ banco: e.banco, cuenta4: e.cuenta4, desde: e.desde, hasta: e.hasta, saldoFinal: e.saldoFinal }));
  const hashes = new Set(), enBorrador = new Set();
  try {
    for (const c of await ctx.almacen.listarCargas()) {
      if (c.estado === 'publicada') hashes.add(c.hash_archivo);
      else if (c.estado === 'borrador') enBorrador.add(c.hash_archivo);
    }
  } catch { /* se valida por cuenta y período */ }
  const tol = ctx.config.umbrales?.tolerancia_saldos ?? 1;
  const cuenta = { publicados: 0, revision: 0, duplicados: 0, errores: 0 };

  for (const it of ordenados) {
    if (!est.cola.includes(it)) continue; // se quitó de la lista mientras se leía
    const motivos = evaluarAutomatico(it.p);
    if (!motivos.length && enBorrador.has(it.p.hash)) motivos.push('Ya existe un borrador de este archivo: publíquelo o descártelo desde el historial de cargas.');
    if (motivos.length) { it.estado = 'revision'; it.mensaje = motivos.join(' '); cuenta.revision++; repintar(); continue; }
    const r = it.p.propuesta;
    const d = { banco: r.banco.valor, cuenta4: r.cuenta.valor, desde: r.desde.valor, hasta: r.hasta.valor, si: r.saldoInicial.valor, sf: r.saldoFinal.valor };
    const etiqueta = `${d.banco} ****${d.cuenta4} · ${fecha(d.desde)} – ${fecha(d.hasta)}`;
    const mismo = publicados.find((e) => e.banco === d.banco && e.cuenta4 === d.cuenta4 && e.desde === d.desde && e.hasta === d.hasta);
    if (mismo && !hashes.has(it.p.hash) && Math.abs(mismo.saldoFinal - d.sf) > tol) {
      it.estado = 'revision'; it.mensaje = `Ya hay un extracto publicado de ${etiqueta} con otro saldo final (${moneda(mismo.saldoFinal)}). Revíselo y, si corresponde, use «Sustituir».`;
      cuenta.revision++; repintar(); continue;
    }
    if (hashes.has(it.p.hash) || mismo) {
      it.estado = 'duplicado'; it.mensaje = `${etiqueta} ya estaba publicado; no se duplicó.`; cuenta.duplicados++; repintar(); continue;
    }
    const prev = anteriorDe(publicados, d.banco, d.cuenta4, d.desde, d.hasta);
    const notaCont = prev && Math.abs(d.si - prev.saldoFinal) > tol ? ` Atención: el saldo inicial difiere en ${moneda(d.si - prev.saldoFinal)} del saldo final del extracto anterior (se verá en Calidad).` : '';
    const { carga, registro } = armarExtracto({
      ...d, tipoCuenta: r.tipoCuenta, pagSI: r.saldoInicial.pagina, pagSF: r.saldoFinal.pagina,
      ingreso: r.cuadre ? 'Extraído del PDF y verificado automáticamente (saldo inicial + abonos − cargos = saldo final)' : 'Extraído del PDF automáticamente (todos los datos con confianza alta)',
      confianza: Object.fromEntries(Object.keys(NOMBRE_DATO).map((k) => [k, r[k].confianza])),
      verificacion: r.cuadre ? { total_abonos: r.totalAbonos.valor, total_cargos: r.totalCargos.valor, diferencia: r.cuadre.diferencia } : null,
      archivo: it.nombre, hash: it.p.hash, tamano: it.file?.size, numPaginas: it.p.numPaginas,
    });
    let id = null;
    try {
      id = await ctx.almacen.crearBorrador(carga, [registro], it.file);
      await ctx.almacen.publicar(id);
      it.estado = 'publicada'; it.mensaje = `${etiqueta} · saldo final ${moneda(d.sf)}.${notaCont}`;
      publicados.push({ ...d, saldoFinal: d.sf }); hashes.add(it.p.hash); cuenta.publicados++;
    } catch (e) {
      it.estado = 'error'; it.mensaje = `${e.message}${id ? ' El borrador quedó guardado; puede publicarlo o descartarlo desde el historial.' : ' No se modificó la información publicada.'}`; cuenta.errores++;
    }
    repintar();
  }
  if (cuenta.publicados) await ctx.recargar('Actualizando la información publicada…');
  const partes = [`${numero(cuenta.publicados)} extracto(s) publicado(s)`];
  if (cuenta.duplicados) partes.push(`${numero(cuenta.duplicados)} ya estaban publicados`);
  if (cuenta.revision) partes.push(`${numero(cuenta.revision)} requieren revisión`);
  if (cuenta.errores) partes.push(`${numero(cuenta.errores)} con error`);
  aviso(`${partes.join(' · ')}.`, cuenta.revision || cuenta.errores ? 'aviso' : 'ok', 10000);
  repintar();
}

function lista(notas, clase) {
  const items = Object.values(notas);
  if (!items.length) return null;
  return h('ul', { class: `lista-notas ${clase}` }, items.map((e) => h('li', null, h('strong', null, `${e.texto}: `), `${numero(e.n)} fila(s)`,
    e.monto ? ` · ${moneda(e.monto)}` : '', e.filas.length ? h('small', null, ` (filas ${e.filas.join(', ')}${e.n > e.filas.length ? '…' : ''})`) : null)));
}

async function guardarYPublicar(ctx, it, carga, registros, publicar, boton) {
  boton.disabled = true;
  const original = boton.textContent;
  boton.textContent = 'Guardando…';
  let id = null;
  try {
    id = await ctx.almacen.crearBorrador(carga, registros, it.file, (p) => { boton.textContent = `Guardando… ${Math.round(p * 100)} %`; });
    it.estado = 'borrador';
    it.mensaje = `${numero(registros.length)} registros en borrador`;
    if (publicar) {
      boton.textContent = 'Publicando…';
      const r = await ctx.almacen.publicar(id);
      it.estado = 'publicada';
      it.mensaje = `${numero(r.nuevos)} nuevos · ${numero(r.duplicados)} ya existían (no se duplicaron) · ${numero(r.reemplazados)} sustituidos`;
      aviso(`Publicado: ${it.mensaje}.`, 'ok', 9000);
    } else {
      aviso('Borrador guardado. Publíquelo desde el historial de cargas cuando esté listo.', 'ok', 8000);
    }
    est.actual = null;
    await ctx.recargar('Actualizando la información publicada…');
  } catch (e) {
    const extra = id && publicar ? ' El borrador quedó guardado; puede publicarlo o descartarlo desde el historial.' : ' No se modificó la información publicada.';
    aviso(`${e.message}${extra}`, 'error', 12000);
    if (id && publicar) {
      // El borrador existe: se saca del asistente para no crear un segundo borrador del mismo archivo.
      it.estado = 'borrador'; it.mensaje = 'Borrador guardado; la publicación falló';
      est.actual = null;
      await ctx.recargar();
    } else { boton.disabled = false; boton.textContent = original; }
  }
}

function bloquePeriodo(x, alCambiar) {
  const campo = (etq, k) => h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, etq),
    h('input', { type: 'date', class: 'campo', value: x.periodo[k] || '', onchange: (e) => { x.periodo[k] = e.target.value; alCambiar(); } }));
  const fin = x.periodo.hasta && /^\d{4}-\d{2}-\d{2}$/.test(x.periodo.hasta) ? finDeMes(x.periodo.hasta) : null;
  return h('div', null, h('div', { class: 'filtros-periodo' }, campo('Período desde', 'desde'), campo('Período hasta', 'hasta'),
    selector({ etiqueta: 'Modo de incorporación', todos: null, valor: x.modo, alCambiar: (v) => { x.modo = v; alCambiar(); }, opciones: [
      { id: 'agregar', nombre: 'Agregar (omite lo ya publicado)' }, { id: 'sustituir', nombre: 'Sustituir el período' }] })),
  fin && fin !== x.periodo.hasta ? h('p', { class: 'nota' }, `La última fecha con datos es ${fecha(x.periodo.hasta)}. Si el archivo cubre el mes completo (por ejemplo, no hubo documentos el último día), `,
    h('button', { type: 'button', class: 'btn-enlace', onclick: () => { x.periodo.hasta = fin; alCambiar(); } }, `declare el período hasta ${fecha(fin)}`), '.') : null);
}

// ------------------------------------------------------------------ Asistente Excel
function asistenteExcel(raiz, ctx, it, repintar) {
  const cab = h('div', { class: 'tarjeta-cab' }, h('h2', null, `Archivo: ${it.nombre}`),
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { est.actual = null; repintar(); } }, '← Volver a la lista'));
  raiz.appendChild(cab);
  if (!it.x) {
    raiz.appendChild(cargando('Leyendo el archivo…'));
    leerLibro(it.file).then((libro) => {
      const conDatos = libro.hojas.map((hj, i) => ({ i, n: hj.filas.length })).sort((a, b) => b.n - a.n);
      const corte = fechaEnNombre(it.nombre);
      it.x = { libro, hojaIdx: conDatos[0]?.i ?? 0, modo: 'agregar', alcance: '*', periodo: {}, corte: corte || '', corteOrigen: corte ? 'nombre' : '', almacen: '', almacenOrigen: '' };
      prepararHoja(it.x, ctx);
      repintar();
    }).catch((e) => { it.estado = 'error'; it.mensaje = e.message; est.actual = null; aviso(e.message, 'error'); repintar(); });
    return;
  }
  const x = it.x;
  const hoja = x.libro.hojas[x.hojaIdx];
  if (!hoja.filas.length) { raiz.appendChild(avisoCaja('La hoja seleccionada está vacía.', 'error')); }

  // Paso 2: hoja, encabezados y tipo
  const perfil = PERFILES[x.perfilId];
  raiz.appendChild(tarjeta('2. Hoja, encabezados y tipo de archivo', opc({ nota: 'Detectados automáticamente; corrija si es necesario.' }),
    h('div', { class: 'filtros-periodo' },
      selector({ etiqueta: 'Hoja', todos: null, valor: String(x.hojaIdx), opciones: x.libro.hojas.map((hj, i) => ({ id: String(i), nombre: `${hj.nombre} (${numero(hj.filas.length)} filas)` })),
        alCambiar: (v) => { x.hojaIdx = +v; prepararHoja(x, ctx); repintar(); } }),
      h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Fila de encabezados'),
        h('input', { type: 'number', class: 'campo', min: '1', value: hoja.inicio + x.filaEnc + 1, onchange: (e) => { x.filaEnc = Math.max(0, +e.target.value - 1 - hoja.inicio); x.encabezados = encabezadosDe(hoja.filas, x.filaEnc); x.mapeo = detectarMapeo(x.encabezados, PERFILES[x.perfilId]); x.resultado = null; repintar(); } })),
      selector({ etiqueta: 'Tipo de archivo', todos: null, valor: x.perfilId, opciones: Object.values(PERFILES).map((p) => ({ id: p.id, nombre: `${p.nombre}${x.puntajes?.[0]?.perfil === p.id ? ' (detectado)' : ''}` })),
        alCambiar: (v) => { x.perfilId = v; x.mapeo = detectarMapeo(x.encabezados, PERFILES[v]); x.modo = PERFILES[v].corte ? 'sustituir' : 'agregar'; x.alcance = '*'; x.resultado = null; repintar(); } }),
      // Inventario: la fecha de corte y el almacén no vienen en las filas.
      perfil.corte ? h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Fecha de corte del inventario *'),
        h('input', { type: 'date', class: 'campo', value: x.corte || '', onchange: (e) => { x.corte = e.target.value; x.corteOrigen = 'manual'; x.resultado = null; repintar(); } })) : null,
      perfil.corte ? h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Almacén / bodega'),
        h('input', { type: 'text', class: 'campo', value: x.almacen || '', placeholder: 'Ej.: 51: SAN FIORANO', onchange: (e) => { x.almacen = e.target.value.replace(/\s+/g, ' ').trim(); x.almacenOrigen = 'manual'; x.resultado = null; repintar(); } })) : null),
    h('p', { class: 'nota' }, perfil.descripcion),
    perfil.corte ? h('p', { class: 'nota' }, x.corte
      ? `Fecha de corte ${x.corteOrigen === 'nombre' ? 'tomada del nombre del archivo' : 'indicada'}: ${fecha(x.corte)}. Verifíquela antes de continuar.`
      : 'No se encontró la fecha de corte en el nombre del archivo: indíquela.',
    x.almacen ? ` Almacén ${x.almacenOrigen === 'titulo' ? 'tomado del título del archivo' : 'indicado'}: ${x.almacen}.` : '') : null));

  // Paso 3: mapeo de columnas
  const opciones = [{ id: '', nombre: '— No disponible —' }, ...x.encabezados.map((e, i) => ({ id: String(i), nombre: `${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''} · ${e}` }))];
  const faltan = perfil.campos.filter((c) => c.req && (x.mapeo[c.id] === undefined || x.mapeo[c.id] === null));
  if (perfil.corte && !x.corte) faltan.push({ etiqueta: 'Fecha de corte del inventario (paso 2)' });
  raiz.appendChild(tarjeta('3. Columnas', opc({ nota: 'Asigne cada dato a una columna del archivo. Los marcados con * son obligatorios. Si cambian los encabezados del archivo, corrija aquí la asignación.' }),
    h('div', { class: 'rejilla-campos' }, perfil.campos.map((c) => {
      const muestra = x.mapeo[c.id] !== undefined ? hoja.filas.slice(x.filaEnc + 1, x.filaEnc + 4).map((f) => f?.[x.mapeo[c.id]]).filter((v) => v !== null && v !== undefined).join(' | ') : '';
      return h('div', null, selector({ etiqueta: `${c.etiqueta}${c.req ? ' *' : ''}`, todos: null, valor: x.mapeo[c.id] === undefined ? '' : String(x.mapeo[c.id]), opciones,
        alCambiar: (v) => { if (v === '') delete x.mapeo[c.id]; else x.mapeo[c.id] = +v; x.resultado = null; repintar(); } }),
      muestra ? h('small', { class: 'nota' }, `Ejemplo: ${String(muestra).slice(0, 80)}`) : null);
    })),
    faltan.length ? avisoCaja(`Faltan columnas obligatorias: ${faltan.map((c) => c.etiqueta).join(', ')}.`, 'error') : null,
    h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-pri', disabled: faltan.length > 0, onclick: () => interpretarYRevisar(x, ctx, repintar) }, x.resultado ? 'Volver a interpretar' : 'Interpretar y validar'))));

  if (x.resultado) vistaPrevia(raiz, ctx, it, repintar);
}

function prepararHoja(x, ctx) {
  const hoja = x.libro.hojas[x.hojaIdx];
  x.filaEnc = detectarEncabezado(hoja.filas);
  x.encabezados = encabezadosDe(hoja.filas, x.filaEnc);
  x.puntajes = detectarPerfil(x.encabezados);
  x.perfilId = x.puntajes[0].perfil;
  x.mapeo = { ...x.puntajes[0].mapeo };
  x.resultado = null;
  // Inventario: una foto a la fecha de corte reemplaza la del mismo almacén y fecha (con «Agregar», una
  // referencia que ya existe no se actualizaría). El almacén suele venir en el título: «51:  SAN FIORANO».
  if (PERFILES[x.perfilId].corte) {
    x.modo = 'sustituir';
    if (!x.almacen) {
      for (const f of hoja.filas.slice(0, x.filaEnc)) {
        const t = (f || []).find((c) => typeof c === 'string' && /^\s*\d+\s*:\s*\S/.test(c));
        if (t) { const mm = t.match(/^\s*(\d+)\s*:\s*(.+?)\s*$/); x.almacen = `${mm[1]}: ${mm[2].replace(/\s+/g, ' ')}`; x.almacenOrigen = 'titulo'; break; }
      }
    }
  }
}

async function interpretarYRevisar(x, ctx, repintar) {
  const hoja = x.libro.hojas[x.hojaIdx];
  try {
    x.resultado = interpretar({ filas: hoja.filas, inicio: hoja.inicio, filaEnc: x.filaEnc, mapeo: x.mapeo, perfilId: x.perfilId, config: ctx.config, fechaCorte: x.corte, almacen: x.almacen });
  } catch (e) { aviso(e.message, 'error'); return; }
  const p = PERFILES[x.perfilId].corte ? { desde: x.corte, hasta: x.corte } : periodoPrincipal(x.resultado.registros);
  x.periodo = { desde: p.desde, hasta: p.hasta };
  x.excluirFuera = false;
  x.repetido = await revisarArchivoRepetido(ctx, x.libro.hash);
  x.cargasTipo = await cargasDeTipo(ctx, x.perfilId);
  repintar();
}

function vistaPrevia(raiz, ctx, it, repintar) {
  const x = it.x;
  const res = x.resultado;
  const r = res.resumen;
  const perfil = PERFILES[x.perfilId];
  const vc = perfil.valorCampo;

  // Duplicados frente a lo publicado y efecto de sustituir
  const pub = publicadosDeTipo(ctx.m, x.perfilId);
  const clavesPub = new Set(pub.map((p) => p.k));
  const yaPublicados = res.registros.filter((reg) => clavesPub.has(reg.clave));
  const corte = !!perfil.corte;
  // Compras: el archivo puede ser el reporte completo o traer un solo grupo (por ejemplo, solo gastos). Un archivo de un
  // solo grupo cubre solo ese grupo y, al sustituir, solo retira lo publicado de ese grupo.
  const esCompra = perfil.fuente === 'compras';
  const alcance = esCompra ? (x.alcance || '*') : '*';
  const NOMBRE_ALCANCE = { gastos: 'gastos', compras: 'compras de inventario' };
  const grupoReg = (reg) => (reg.sinFactura ? 'compras' : grupoDeSerie(reg.datos.serie, ctx.config));
  const seriesPorGrupo = new Map();
  if (esCompra) {
    for (const reg of res.registros) {
      const g = grupoReg(reg);
      const s = reg.sinFactura ? 'entradas sin factura' : reg.datos.serie;
      if (!seriesPorGrupo.has(g)) seriesPorGrupo.set(g, new Map());
      const mg = seriesPorGrupo.get(g);
      mg.set(s, (mg.get(s) || 0) + 1);
    }
  }
  const fueraAlcance = alcance === '*' ? [] : res.registros.filter((reg) => grupoReg(reg) !== alcance);
  const seriesDelGrupo = (g) => [...new Set([...Object.keys(ctx.config.series_compras || {}).filter((s) => grupoDeSerie(s, ctx.config) === g),
    ...[...(seriesPorGrupo.get(g)?.keys() || [])].filter((s) => s !== 'entradas sin factura')])];
  const ambitos = corte ? [x.almacen || '*']
    : alcance !== '*' ? [`${PREFIJO_GRUPO}${alcance}`, ...seriesDelGrupo(alcance), ...(alcance === 'compras' ? ['ALB'] : [])] : ['*'];
  const enAmbito = (p) => (alcance !== '*' ? p.grupo === alcance : ambitos.includes('*') || ambitos.includes(p.ambito));
  const enPeriodo = x.periodo.desde && x.periodo.hasta ? pub.filter((p) => p.fecha >= x.periodo.desde && p.fecha <= x.periodo.hasta && enAmbito(p)) : [];
  const fuera = res.registros.filter((reg) => x.periodo.desde && x.periodo.hasta && (reg.fecha < x.periodo.desde || reg.fecha > x.periodo.hasta));
  const solapes = (x.cargasTipo || []).filter((c) => c.periodo_desde && x.periodo.desde && c.periodo_desde <= x.periodo.hasta && c.periodo_hasta >= x.periodo.desde);

  const dato = (etq, v) => h('div', null, h('span', null, etq), h('strong', null, v));
  const resumen = corte
    ? h('div', { class: 'mini-kpis' },
      dato('Referencias leídas', numero(r.registros)), dato('Filas excluidas por error', numero(r.excluidas)),
      dato('Suma de existencias (solo para cuadrar)', numero(r.suma_cantidad, 2)), dato('Suma de la valoración', moneda(r.suma)),
      dato('Fecha de corte', fecha(r.fecha_corte)), dato('Almacén', r.almacen || 'No indicado'))
    : h('div', { class: 'mini-kpis' },
      dato('Registros válidos', numero(r.registros)), dato('Filas excluidas por error', numero(r.excluidas)),
      dato(`Suma ${perfil.campos.find((c) => c.id === vc).etiqueta}`, moneda(r.suma)),
      dato('Fechas', r.fecha_min ? `${fecha(r.fecha_min)} – ${fecha(r.fecha_max)}` : 'Sin fechas'),
      dato('Ya publicados (no se duplicarán)', numero(yaPublicados.length)));

  const okCuadre = (d) => Math.abs(d) <= 1;
  const cuadre = corte && (typeof r.total_control === 'number' || typeof r.total_control_cantidad === 'number')
    ? h('div', null,
      typeof r.total_control_cantidad === 'number' ? avisoCaja(`Existencias – fila de totales del archivo: ${numero(r.total_control_cantidad, 2)}. Suma leída (incluidas filas excluidas): ${numero(r.suma_cantidad + r.suma_cantidad_excluidas, 2)}. Diferencia: ${numero(r.diferencia_control_cantidad, 2)}.`, Math.abs(r.diferencia_control_cantidad) < 0.01 ? 'ok' : 'aviso') : null,
      typeof r.total_control === 'number' ? avisoCaja(`Valoración – fila de totales del archivo: ${moneda(r.total_control)}. Suma leída (incluidas filas excluidas): ${moneda(r.suma + r.suma_excluidas)}. Diferencia: ${moneda(r.diferencia_control)}.`, okCuadre(r.diferencia_control) ? 'ok' : 'aviso') : null)
    : typeof r.total_control === 'number'
      ? avisoCaja(`Fila de totales del archivo: ${moneda(r.total_control)}. Suma leída (incluidas filas excluidas): ${moneda(r.suma + r.suma_excluidas)}. Diferencia: ${moneda(r.diferencia_control)}.`, okCuadre(r.diferencia_control) ? 'ok' : 'aviso')
      : r.control.length > 1 ? avisoCaja(`Se encontraron ${r.control.length} filas de totales o subtotales; no se usaron como registros.`, 'info')
        : avisoCaja('El archivo no trae una fila de totales para cuadrar.', 'info');

  const avisos = [];
  if (x.repetido?.length) avisos.push(avisoCaja(`Este mismo archivo ya fue cargado (${x.repetido.map((c) => `${c.archivo}, ${c.estado}, ${fechaHora(c.publicado_en || c.creado_en)}`).join('; ')}). Si lo publica de nuevo, los documentos existentes no se duplicarán.`, 'aviso'));
  if (solapes.length) avisos.push(avisoCaja(`Ya hay información publicada de este tipo que se cruza con el período (${solapes.map((c) => `${c.archivo}: ${fecha(c.periodo_desde)} – ${fecha(c.periodo_hasta)}`).join('; ')}). «Agregar» incorpora solo lo nuevo; «Sustituir» reemplaza ${alcance !== '*' ? `solo lo publicado de ${NOMBRE_ALCANCE[alcance]}` : 'todo lo publicado'} de este tipo en el período.`, 'aviso'));
  // Contenido del archivo (compras): validación del grupo declarado y sugerencia si el archivo trae un solo grupo.
  const listaSeries = (g) => [...(seriesPorGrupo.get(g) || new Map()).entries()].map(([s, n]) => `${s} (${numero(n)})`).join(', ');
  if (fueraAlcance.length) {
    const otros = [...seriesPorGrupo.keys()].filter((g) => g !== alcance);
    avisos.push(avisoCaja(`Declaró que el archivo trae solo ${NOMBRE_ALCANCE[alcance]}, pero ${numero(fueraAlcance.length)} registro(s) son de otro grupo, por ${moneda(fueraAlcance.reduce((a, reg) => a + (reg.valor || 0), 0))}: ${otros.map((g) => `${g === 'sin_grupo' ? 'series sin grupo' : NOMBRE_ALCANCE[g] || g}: ${listaSeries(g)}`).join('; ')}. Si es el reporte completo, elija «Compras y gastos». Las series sin grupo se asignan en Configuración → Series de documentos de compra.`, 'error'));
  } else if (alcance !== '*') {
    const otro = alcance === 'gastos' ? 'compras' : 'gastos';
    const otroCubierto = x.periodo.desde && x.periodo.hasta && (ctx.m?.cobertura?.comprasGrupo?.[otro] || []).some(([a, b]) => a <= x.periodo.desde && b >= x.periodo.hasta);
    avisos.push(avisoCaja(`El período declarado cubrirá solo ${alcance === 'gastos' ? 'los gastos' : 'las compras de inventario'} (series ${listaSeries(alcance) || '—'}). ${otroCubierto
      ? `${otro === 'compras' ? 'Las compras de inventario ya publicadas' : 'Los gastos ya publicados'} de esas fechas no se modifican.`
      : `${otro === 'compras' ? 'Las compras de inventario' : 'Los gastos'} de las fechas sin archivo propio figurarán como «sin datos» hasta que se cargue, y las cifras de compras y gastos juntos usarán solo el período común.`}`, 'info'));
  } else if (esCompra) {
    const presentes = ['compras', 'gastos'].filter((g) => seriesPorGrupo.has(g));
    if (presentes.length === 1 && !seriesPorGrupo.has('sin_grupo')) {
      const g = presentes[0];
      const otro = g === 'gastos' ? 'compras de inventario' : 'gastos';
      avisos.push(avisoCaja(`Este archivo solo trae ${NOMBRE_ALCANCE[g]} (series ${listaSeries(g)}). Si es un reporte solo de ${NOMBRE_ALCANCE[g]}, elija «Solo ${NOMBRE_ALCANCE[g]}» en «Contenido del archivo»: así ${g === 'gastos' ? 'las compras de inventario' : 'los gastos'} de estas fechas figurarán como «sin datos» y no como cero. Si en el período de verdad no hubo ${otro}, deje «Compras y gastos».`, 'info'));
    }
  }
  if (fuera.length) {
    const ej = fuera.slice(0, 5).map((reg) => `fila ${reg.fila} (${fecha(reg.fecha)}, ${moneda(reg.valor)})`).join('; ');
    avisos.push(h('div', { class: `caja ${x.excluirFuera ? 'caja-aviso' : 'caja-error'}`, role: 'note' },
      `${numero(fuera.length)} registro(s) tienen fecha fuera del período declarado, por ${moneda(fuera.reduce((a, reg) => a + reg.valor, 0))}: ${ej}${fuera.length > 5 ? '…' : ''}. Amplíe el período o exclúyalos (quedarán anotados en el resumen de la carga).`,
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', checked: x.excluirFuera, onchange: (e) => { x.excluirFuera = e.target.checked; repintar(); } }), ' Excluir estos registros de la carga')));
  }
  if (x.modo === 'sustituir' && corte) {
    avisos.push(avisoCaja(enPeriodo.length
      ? `Al publicar se retirará el inventario ya publicado ${x.almacen ? `del almacén ${x.almacen} ` : ''}con corte ${fecha(x.corte)} (${numero(enPeriodo.length)} referencias, valoración ${moneda(enPeriodo.reduce((a, p) => a + (p.valor || 0), 0))}) y se reemplazará por este archivo. Se puede revertir.`
      : `No hay inventario publicado ${x.almacen ? `del almacén ${x.almacen} ` : ''}con corte ${fecha(x.corte)}: se incorporará como un corte nuevo. Los cortes de otras fechas se conservan.`, enPeriodo.length ? 'aviso' : 'info'));
  } else if (x.modo === 'sustituir') avisos.push(avisoCaja(`Al publicar se retirarán ${numero(enPeriodo.length)} registro(s) publicados de «${TIPOS_CARGA[x.perfilId]}»${alcance !== '*' ? ` (solo ${NOMBRE_ALCANCE[alcance]})` : ''} entre ${fecha(x.periodo.desde)} y ${fecha(x.periodo.hasta)} (suma ${moneda(enPeriodo.reduce((a, p) => a + (p.valor || 0), 0))}) y se reemplazarán por este archivo. Se puede revertir.`, 'aviso'));
  else if (corte && enPeriodo.length) avisos.push(avisoCaja(`Ya hay inventario publicado con corte ${fecha(x.corte)}. Con «Agregar» solo se incorporan referencias nuevas: las existentes no se actualizan aunque cambie su existencia. Para corregir el corte, use «Sustituir».`, 'aviso'));

  // Inventario: clasificación por línea según la parametrización vigente (catálogo maestro y reglas).
  let clasif = null;
  if (corte && res.registros.length) {
    const lin = res.registros.map((reg) => ({ reg, l: asignarLinea(reg.datos.referencia, '', ctx.config) }));
    const sin = lin.filter((x2) => x2.l.origen === 'sin');
    const total = lin.reduce((a, x2) => a + (x2.reg.valor || 0), 0);
    const valSin = sin.reduce((a, x2) => a + (x2.reg.valor || 0), 0);
    const porLinea = [...lin.reduce((mp, x2) => mp.set(x2.l.linea, (mp.get(x2.l.linea) || 0) + 1), new Map()).entries()].sort((a, b) => b[1] - a[1]);
    clasif = h('div', null, avisoCaja(`Línea según la parametrización (catálogo maestro en Configuración): ${numero(lin.length - sin.length)} de ${numero(lin.length)} referencias quedan con línea${total ? ` (${pct((total - valSin) / total)} de la valoración)` : ''}.${sin.length ? ` ${numero(sin.length)} quedan «Sin línea» (${moneda(valSin)}): asígnelas en Configuración → Línea por referencia.` : ''}`, sin.length ? 'aviso' : 'ok'),
      h('p', { class: 'nota' }, porLinea.map(([l, n]) => `${l}: ${numero(n)}`).join(' · ')));
  }

  const tipoCol = (c) => (c.tipo !== 'numero' ? undefined : c.id === 'unidades' ? 'numero' : c.id === 'cantidad' ? (corte ? 'decimal' : 'numero') : 'moneda');
  const colsReg = [{ id: 'fila', titulo: 'Fila', tipo: 'numero', total: false }, corte ? null : { id: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
    ...perfil.campos.filter((c) => c.id !== 'fecha' && x.mapeo[c.id] !== undefined).map((c) => ({ id: c.id, titulo: c.etiqueta, tipo: tipoCol(c), valor: (reg) => reg.datos[c.id], total: c.id === vc })),
    corte ? { id: 'linea', titulo: 'Línea (parametrización)', valor: (reg) => asignarLinea(reg.datos.referencia, '', ctx.config).linea } : null,
    { id: 'dup', titulo: 'Estado', valor: (reg) => (clavesPub.has(reg.clave) ? 'Ya publicado' : reg.sinFactura ? 'Sin factura' : 'Nuevo') }].filter(Boolean);

  const puedeGuardar = r.registros > 0 && (!fuera.length || x.excluirFuera) && !fueraAlcance.length && x.periodo.desde && x.periodo.hasta && x.periodo.desde <= x.periodo.hasta;
  const fueraSet = new Set(x.excluirFuera ? fuera : []);
  const regs = () => res.registros.filter((reg) => !fueraSet.has(reg)).map(({ sinFactura, ...reg }) => reg);
  const carga = () => ({
    tipo: x.perfilId, archivo: it.nombre, hoja: x.libro.hojas[x.hojaIdx].nombre, hash_archivo: x.libro.hash, tamano: x.libro.tamano,
    modo: x.modo, periodo_desde: x.periodo.desde, periodo_hasta: x.periodo.hasta, ambitos, registros: res.registros.length - fueraSet.size,
    resumen: { ...r, errores: Object.values(res.notas.errores).map((e) => ({ texto: e.texto, n: e.n })), advertencias: Object.values(res.notas.advertencias).map((e) => ({ texto: e.texto, n: e.n, monto: e.monto })),
      fuera_periodo: fueraSet.size, suma_fuera_periodo: [...fueraSet].reduce((a, reg) => a + reg.valor, 0), filas_fuera_periodo: [...fueraSet].slice(0, 50).map((reg) => reg.fila) },
    mapeo: { fila_encabezados: x.filaEnc, columnas: Object.fromEntries(Object.entries(x.mapeo).map(([k, i]) => [k, x.encabezados[i]])) },
  });
  const bGuardar = h('button', { type: 'button', class: 'btn btn-sec', disabled: !puedeGuardar, onclick: (e) => guardarYPublicar(ctx, it, carga(), regs(), false, e.currentTarget) }, 'Guardar como borrador');
  const bPublicar = h('button', { type: 'button', class: 'btn btn-pri', disabled: !puedeGuardar, onclick: async (e) => {
    const b = e.currentTarget;
    const texto = corte
      ? `Se publicará el inventario ${x.almacen ? `del almacén ${x.almacen} ` : ''}con corte ${fecha(x.corte)}: ${numero(regs().length)} referencias, valoración ${moneda(r.suma)}${x.modo === 'sustituir' && enPeriodo.length ? `, en reemplazo de las ${numero(enPeriodo.length)} publicadas para ese corte` : ''}. Jaime verá la información actualizada.`
      : `Se publicarán ${numero(regs().filter((reg) => !clavesPub.has(reg.clave)).length)} registro(s) nuevos de «${TIPOS_CARGA[x.perfilId]}»${alcance !== '*' ? ` (solo ${NOMBRE_ALCANCE[alcance]})` : ''} (${numero(yaPublicados.length)} ya existían y no se duplicarán)${x.modo === 'sustituir' ? ` y se sustituirán ${numero(enPeriodo.length)} registro(s) publicados del período` : ''}. Jaime verá la información actualizada.`;
    const ok = await confirmar('Publicar información', texto, { aceptar: 'Publicar' });
    if (ok) guardarYPublicar(ctx, it, carga(), regs(), true, b);
  } }, 'Guardar y publicar');

  raiz.appendChild(tarjeta('4. Vista previa y validación', resumen, cuadre, clasif,
    lista(res.notas.errores, 'notas-error'), lista(res.notas.advertencias, 'notas-aviso'),
    h('h3', null, 'Registros interpretados'),
    tabla({ descargable: false, columnas: colsReg, filas: res.registros, porPagina: 10, leyenda: 'Registros interpretados' }),
    res.excluidas.length ? h('details', null, h('summary', null, `Filas excluidas (${numero(res.excluidas.length)})`),
      tabla({ descargable: false, columnas: [{ id: 'fila', titulo: 'Fila', tipo: 'numero', total: false }, { id: 'err', titulo: 'Motivo', valor: (e) => e.errores.join('; ') },
        { id: 'v', titulo: 'Valor', tipo: 'moneda', valor: (e) => e.datos[vc] }], filas: res.excluidas, porPagina: 10 })) : null));

  raiz.appendChild(tarjeta(corte ? '5. Corte y publicación' : '5. Período y publicación', opc({ nota: corte
    ? 'El inventario es una foto a la fecha de corte: no se suma entre fechas. Cada consulta muestra el último corte disponible hasta el fin del período seleccionado.'
    : `El período declarado define la cobertura: los meses dentro del período sin documentos se mostrarán como cero; fuera del período, como «sin datos».${esCompra ? ' Indique también si el archivo trae compras y gastos, o solo uno de los dos.' : ''}` }),
    esCompra ? h('div', { class: 'filtros-periodo' }, selector({ etiqueta: 'Contenido del archivo', todos: null, valor: alcance, alCambiar: (v) => { x.alcance = v; repintar(); },
      opciones: [{ id: '*', nombre: 'Compras y gastos (reporte completo)' }, { id: 'gastos', nombre: 'Solo gastos' }, { id: 'compras', nombre: 'Solo compras de inventario' }] })) : null,
    corte ? h('div', { class: 'filtros-periodo' },
      h('div', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Fecha de corte'), h('strong', null, fecha(x.corte))),
      selector({ etiqueta: 'Modo de incorporación', todos: null, valor: x.modo, alCambiar: (v) => { x.modo = v; repintar(); }, opciones: [
        { id: 'sustituir', nombre: 'Sustituir el corte de este almacén (recomendado)' }, { id: 'agregar', nombre: 'Agregar (solo referencias nuevas)' }] }))
      : bloquePeriodo(x, repintar), ...avisos,
    h('div', { class: 'acciones' }, bGuardar, bPublicar)));
}

// ------------------------------------------------------------------ Asistente PDF (extracto bancario)
function asistentePdf(raiz, ctx, it, repintar) {
  raiz.appendChild(h('div', { class: 'tarjeta-cab' }, h('h2', null, it.manual ? 'Saldo bancario digitado' : `Extracto: ${it.nombre}`),
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { est.actual = null; repintar(); } }, '← Volver a la lista')));

  if (!it.manual && !it.p) {
    raiz.appendChild(cargando('Leyendo el PDF…'));
    leerExtracto(it.file, it.clavePdf).then((p) => { it.p = p; it.clavePdf = null; repintar(); })
      .catch((e) => { it.p = { error: `No se pudo leer el PDF: ${e.message}` }; repintar(); });
    return;
  }
  const p = it.p || {};
  if (p.requiereClave) {
    const clave = h('input', { type: 'password', class: 'campo', autocomplete: 'off', id: 'clave-pdf' });
    raiz.appendChild(tarjeta('El PDF está protegido', avisoCaja(p.claveIncorrecta ? 'La contraseña no es correcta. Intente de nuevo.' : 'El banco protegió el extracto con contraseña. Escríbala para abrirlo en este navegador; no se guarda.', p.claveIncorrecta ? 'error' : 'info'),
      h('label', { class: 'campo-grupo', for: 'clave-pdf' }, h('span', { class: 'campo-etiqueta' }, 'Contraseña del PDF'), clave),
      h('div', { class: 'acciones' },
        h('button', { type: 'button', class: 'btn btn-pri', onclick: () => { it.clavePdf = clave.value; it.p = null; repintar(); } }, 'Abrir'),
        h('button', { type: 'button', class: 'btn btn-sec', onclick: () => { it.p = { error: 'Se omitió la lectura automática. Complete los datos revisando el PDF.' }; repintar(); } }, 'Completar manualmente'))));
    return;
  }

  const prop = p.propuesta || {};
  if (!it.f) {
    it.f = {
      banco: prop.banco?.valor || '', cuenta4: prop.cuenta?.valor || '', tipo_cuenta: prop.tipoCuenta || '',
      desde: prop.desde?.valor || '', hasta: prop.hasta?.valor || '',
      saldo_inicial: prop.saldoInicial ? String(prop.saldoInicial.valor) : '', saldo_final: prop.saldoFinal ? String(prop.saldoFinal.valor) : '',
      pagina_saldo_inicial: prop.saldoInicial?.pagina || '', pagina_saldo_final: prop.saldoFinal?.pagina || '', verificado: false, modo: 'agregar',
    };
  }
  const F = it.f;
  if (p.error) raiz.appendChild(avisoCaja(p.error, 'aviso'));
  if (it.estado === 'revision' && it.mensaje && it.mensaje !== p.error) raiz.appendChild(avisoCaja(`No se publicó automáticamente: ${it.mensaje}`, 'aviso'));
  if (p.propuesta) {
    const evid = [['Banco', prop.banco], ['Cuenta (últimos 4)', prop.cuenta], ['Desde', prop.desde], ['Hasta', prop.hasta], ['Saldo inicial', prop.saldoInicial], ['Saldo final', prop.saldoFinal],
      ['Total abonos (solo para verificar)', prop.totalAbonos], ['Total cargos (solo para verificar)', prop.totalCargos]];
    const cuadre = prop.cuadre ? avisoCaja(prop.cuadre.ok ? 'Verificación: saldo inicial + abonos − cargos = saldo final.' : `Verificación: saldo inicial + abonos − cargos difiere del saldo final en ${moneda(prop.cuadre.diferencia)}. Revise los valores en el PDF.`, prop.cuadre.ok ? 'ok' : 'aviso')
      : avisoCaja('No se pudo verificar el cuadre: el PDF no trae totales de abonos y cargos legibles.', 'info');
    raiz.appendChild(tarjeta('Datos encontrados en el PDF', opc({ nota: 'Cada dato muestra la página y el texto de donde se tomó. Los de confianza baja o no encontrados deben revisarse en el PDF. Los números de cuenta se muestran enmascarados. Los totales de abonos y cargos solo sirven para verificar los saldos: no son ingresos, egresos ni flujo operativo.' }),
      cuadre,
      tabla({ descargable: false, buscar: false, totales: false, filas: evid.map(([k, v]) => ({ campo: k, valor: v ? (typeof v.valor === 'number' ? moneda(v.valor) : k.startsWith('Cuenta') ? `****${v.valor}` : /^\d{4}-/.test(v.valor) ? fecha(v.valor) : v.valor) : 'No encontrado', pagina: v?.pagina ?? '', confianza: v?.confianza || '—', evidencia: v?.evidencia || '' })),
        columnas: [{ id: 'campo', titulo: 'Dato' }, { id: 'valor', titulo: 'Valor propuesto' }, { id: 'pagina', titulo: 'Página' }, { id: 'confianza', titulo: 'Confianza' }, { id: 'evidencia', titulo: 'Texto de soporte' }] })));
  }

  const nombresBancos = [...new Set([...BANCOS.map(([n]) => n), ...ctx.m.listas.bancos.map((b) => b.id)])];
  const t = (etq, k, attrs = {}) => h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, etq),
    h('input', { class: 'campo', value: F[k], ...attrs, onchange: (e) => { F[k] = e.target.value; F.verificado = false; repintar(); } }));
  const si = aNumero(F.saldo_inicial).valor, sf = aNumero(F.saldo_final).valor;
  const desde = aFecha(F.desde), hasta = aFecha(F.hasta);
  const errores = [];
  if (!F.banco) errores.push('Indique el banco.');
  if (!/^\d{4}$/.test(F.cuenta4)) errores.push('Indique los últimos 4 dígitos de la cuenta (solo números).');
  if (!desde || !hasta || desde > hasta) errores.push('Indique un período válido (desde ≤ hasta).');
  if (si === null) errores.push('Indique el saldo inicial tal como aparece en el extracto.');
  if (sf === null) errores.push('Indique el saldo final tal como aparece en el extracto.');

  // Continuidad con el extracto anterior de la misma cuenta
  let continuidad = null;
  if (!errores.length) {
    const tol = ctx.config.umbrales.tolerancia_saldos;
    const anterior = anteriorDe(ctx.m.bancos.extractos, F.banco, F.cuenta4, desde, hasta);
    const mismo = ctx.m.bancos.extractos.find((e) => e.banco === F.banco && e.cuenta4 === F.cuenta4 && e.desde === desde && e.hasta === hasta);
    if (mismo) continuidad = avisoCaja(`Ya existe un extracto publicado de esta cuenta para el mismo período (saldo final ${moneda(mismo.saldoFinal)}). Con «Agregar» no se duplicará; para corregirlo use «Sustituir el período».`, 'aviso');
    else if (anterior) {
      const dif = si - anterior.saldoFinal;
      continuidad = avisoCaja(`Extracto anterior de la cuenta: ${fecha(anterior.desde)} – ${fecha(anterior.hasta)}, saldo final ${moneda(anterior.saldoFinal)}. ${Math.abs(dif) <= tol ? 'El saldo inicial coincide.' : `Diferencia con el saldo inicial: ${moneda(dif)}. Verifique.`}`, Math.abs(dif) <= tol ? 'ok' : 'aviso');
    }
  }
  const check = h('input', { type: 'checkbox', id: 'verif', checked: F.verificado, onchange: (e) => { F.verificado = e.target.checked; repintar(); } });
  const listo = !errores.length && F.verificado;
  const armar = () => armarExtracto({
    banco: F.banco, cuenta4: F.cuenta4, tipoCuenta: F.tipo_cuenta, desde, hasta, si, sf,
    pagSI: F.pagina_saldo_inicial ? +F.pagina_saldo_inicial : null, pagSF: F.pagina_saldo_final ? +F.pagina_saldo_final : null,
    ingreso: it.manual || !p.propuesta ? 'Digitado y verificado por Gestión' : 'Extraído del PDF y verificado por Gestión',
    confianza: p.propuesta ? Object.fromEntries(Object.keys(NOMBRE_DATO).map((k) => [k, prop[k]?.confianza || 'no encontrado'])) : null,
    verificacion: prop.cuadre ? { total_abonos: prop.totalAbonos.valor, total_cargos: prop.totalCargos.valor, diferencia: prop.cuadre.diferencia } : null,
    archivo: it.manual ? `Registro manual ${F.banco} ****${F.cuenta4} ${desde}–${hasta}` : it.nombre,
    hash: p.hash || `manual:${F.banco}|${F.cuenta4}|${desde}|${hasta}|${sf}`, tamano: it.file?.size, numPaginas: p.numPaginas, modo: F.modo,
  });
  const guardar = (publicar) => (e) => { const { carga, registro } = armar(); guardarYPublicar(ctx, it, carga, [registro], publicar, e.currentTarget); };
  const bG = h('button', { type: 'button', class: 'btn btn-sec', disabled: !listo, onclick: guardar(false) }, 'Guardar como borrador');
  const bP = h('button', { type: 'button', class: 'btn btn-pri', disabled: !listo, onclick: guardar(true) }, 'Guardar y publicar');

  raiz.appendChild(tarjeta('Datos del extracto', opc({ nota: 'Revise y complete. Nunca se inventan saldos: si un dato no se encontró, digítelo tal como aparece en el PDF. Use el formato colombiano (1.234.567,89) o sin separadores.' }),
    h('div', { class: 'rejilla-campos' },
      h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Banco'),
        h('input', { class: 'campo', list: 'lista-bancos', value: F.banco, onchange: (e) => { F.banco = e.target.value.trim(); F.verificado = false; repintar(); } }),
        h('datalist', { id: 'lista-bancos' }, nombresBancos.map((n) => h('option', { value: n })))),
      t('Últimos 4 dígitos de la cuenta', 'cuenta4', { inputmode: 'numeric', maxlength: '4', pattern: '\\d{4}' }),
      selector({ etiqueta: 'Tipo de cuenta', valor: F.tipo_cuenta, todos: 'Sin especificar', opciones: [{ id: 'Ahorros', nombre: 'Ahorros' }, { id: 'Corriente', nombre: 'Corriente' }], alCambiar: (v) => { F.tipo_cuenta = v; repintar(); } }),
      t('Período desde', 'desde', { type: 'date' }), t('Período hasta (fecha de corte)', 'hasta', { type: 'date' }),
      t('Saldo inicial', 'saldo_inicial', { inputmode: 'decimal' }), t('Página del saldo inicial', 'pagina_saldo_inicial', { type: 'number', min: '1' }),
      t('Saldo final', 'saldo_final', { inputmode: 'decimal' }), t('Página del saldo final', 'pagina_saldo_final', { type: 'number', min: '1' }),
      selector({ etiqueta: 'Modo de incorporación', todos: null, valor: F.modo, alCambiar: (v) => { F.modo = v; repintar(); }, opciones: [{ id: 'agregar', nombre: 'Agregar' }, { id: 'sustituir', nombre: 'Sustituir el extracto de esta cuenta en el período' }] })),
    si !== null && sf !== null ? h('p', { class: 'nota' }, `Interpretado: saldo inicial ${moneda(si)} · saldo final ${moneda(sf)} · variación del saldo ${moneda(sf - si)} (no es utilidad ni flujo).`) : null,
    errores.length ? avisoCaja(errores.join(' '), 'error') : null, continuidad,
    h('label', { class: 'casilla', for: 'verif' }, check, ' Verifiqué estos datos contra el PDF del banco.'),
    h('div', { class: 'acciones' }, bG, bP)));
}
