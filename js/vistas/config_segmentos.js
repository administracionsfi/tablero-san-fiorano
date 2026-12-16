// Configuración → Segmentos comerciales: catálogo de segmentos (nombre, orden, color, regla general) y tabla de
// homologación cliente → segmento. Todo se guarda en la configuración protegida del servidor (clave
// «segmentos_comerciales»): el código público no lleva nombres ni NIT de clientes.
import { h, aviso } from '../util/dom.js';
import { moneda, numero } from '../util/formato.js';
import { tarjeta, opc, avisoCaja, confirmar, selectorBuscable } from '../ui/componentes.js';
import { CONFIG_DEFECTO } from '../modelo/config_defecto.js';
import {
  segmentosOrdenados, segmentarVentas, segmentoPorReglas, idSegmento, normalizar, normCodigo, normNit, HEX, REGLAS_SEGMENTO,
} from '../modelo/segmentos.js';

const OPC_REGLA = [['', 'Solo clientes de la tabla'], ['resto', 'Resto (por defecto)'], ['barra', 'Nombre con «/»'], ['marcador_sfi', 'Marcador «-SFI»']];
const TEXTO_REGLA = Object.fromEntries(OPC_REGLA);
const sinTilde = (s) => normalizar(s).toLowerCase();

async function guardarSegmentos(ctx, valor, boton, mensaje) {
  if (boton) boton.disabled = true;
  try {
    await ctx.almacen.guardarConfig('segmentos_comerciales', valor);
    aviso(mensaje || 'Segmentos guardados. Se recalculó el tablero.', 'ok', 8000);
    await ctx.recargar('Aplicando los segmentos comerciales…');
  } catch (e) { aviso(e.message, 'error', 12000); if (boton) boton.disabled = false; }
}

// Validación del catálogo: nombres únicos, color HEX y una sola regla de cada tipo («resto» es obligatoria).
function validarCatalogo(segs) {
  if (!segs.length) return 'Defina al menos un segmento.';
  const nombres = new Set();
  for (const s of segs) {
    if (!s.nombre) return 'Hay un segmento sin nombre.';
    const k = normalizar(s.nombre);
    if (nombres.has(k)) return `El segmento «${s.nombre}» está repetido.`;
    nombres.add(k);
    if (!HEX.test(s.color || '')) return `El color de «${s.nombre}» debe ser un código HEX de 6 dígitos, por ejemplo #00B050.`;
  }
  for (const r of ['resto', 'barra', 'marcador_sfi']) {
    const n = segs.filter((s) => s.regla === r).length;
    if (n > 1) return `Solo un segmento puede tener la regla «${TEXTO_REGLA[r]}».`;
    if (r === 'resto' && n === 0) return 'Un segmento debe tener la regla «Resto (por defecto)»: recibe a los clientes sin otra regla.';
  }
  return null;
}

// Lectura del Excel: hoja de segmentos (opcional) y hoja de clientes. Los encabezados se reconocen sin tildes.
const busca = (enc, ...opciones) => enc.findIndex((x) => opciones.includes(x));
function leerArchivo(wb, segsActuales) {
  const hojas = wb.SheetNames.map((n) => ({ n, fs: window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }) }));
  const errores = [];
  // Segmentos: columnas «Segmento» y «Color HEX» (orden y regla opcionales).
  let catalogo = null;
  const hS = hojas.find((x) => { const e = (x.fs[0] || []).map(sinTilde); return busca(e, 'segmento', 'segmento comercial') >= 0 && busca(e, 'color hex', 'color') >= 0; });
  if (hS) {
    const e = hS.fs[0].map(sinTilde);
    const iN = busca(e, 'segmento', 'segmento comercial'), iC = busca(e, 'color hex', 'color'), iO = busca(e, 'orden'), iR = busca(e, 'regla general', 'regla');
    const iI = busca(e, 'identificador del segmento', 'id segmento');
    const porNombre = new Map(segsActuales.map((s) => [normalizar(s.nombre), s.id]));
    const reglaDe = (v) => { const t = sinTilde(v); return !t ? '' : t.startsWith('resto') ? 'resto' : t.includes('sfi') ? 'marcador_sfi' : t.includes('nombre con') || t === 'barra' ? 'barra' : ''; };
    catalogo = hS.fs.slice(1).filter((f) => String(f[iN] ?? '').trim()).map((f, k) => {
      const nombre = String(f[iN]).trim();
      return { id: String(f[iI] ?? '').trim() || porNombre.get(normalizar(nombre)) || idSegmento(nombre), nombre,
        orden: Number(f[iO]) || k + 1, color: String(f[iC] ?? '').trim().toUpperCase(), regla: iR >= 0 ? reglaDe(f[iR]) : '' };
    }).sort((a, b) => a.orden - b.orden);
    const err = validarCatalogo(catalogo);
    if (err) errores.push(`Hoja «${hS.n}»: ${err}`);
  }
  const segs = catalogo || segsActuales;
  const idDe = new Map(segs.flatMap((s) => [[normalizar(s.nombre), s.id], [normalizar(s.id), s.id]]));
  // Clientes: «Segmento comercial» y al menos el código o el NIT (o el identificador del tablero, «NIT:…» / «COD:…»).
  let clientes = null;
  const hC = hojas.find((x) => { const e = (x.fs[0] || []).map(sinTilde); return x !== hS && busca(e, 'segmento comercial', 'segmento') >= 0 && busca(e, 'codigo de cliente', 'codigo', 'nit', 'identificador') >= 0; });
  if (hC) {
    const e = hC.fs[0].map(sinTilde);
    const iS = busca(e, 'segmento comercial', 'segmento'), iCod = busca(e, 'codigo de cliente', 'codigo'), iNit = busca(e, 'nit'), iId = busca(e, 'identificador');
    const iNom = busca(e, 'nombre original', 'cliente', 'nombre'), iA = busca(e, 'alias verificado', 'alias'), iP = busca(e, 'pais de destino', 'pais');
    const iRg = busca(e, 'regla aplicada');
    clientes = [];
    const vistos = new Map();
    hC.fs.slice(1).forEach((f, k) => {
      const seg = String(f[iS] ?? '').trim();
      if (!seg || /^total$/i.test(String(f[0]).trim())) return;
      const id = String(f[iId] ?? '').trim();
      const codigos = String(iCod >= 0 ? f[iCod] : '').split(/[,;]/).map(normCodigo).filter(Boolean);
      if (/^COD:/i.test(id)) codigos.push(normCodigo(id.slice(4)));
      const nit = normNit(iNit >= 0 ? String(f[iNit]).split(/[,;]/)[0] : '') || (/^NIT:/i.test(id) ? normNit(id.slice(4)) : '');
      const segId = idDe.get(normalizar(seg));
      if (!segId) { errores.push(`Hoja «${hC.n}», fila ${k + 2}: el segmento «${seg}» no está en el catálogo.`); return; }
      if (!codigos.length && !nit) { errores.push(`Hoja «${hC.n}», fila ${k + 2}: falta el código o el NIT del cliente.`); return; }
      for (const clave of [...codigos.map((c) => `C:${c}`), ...(nit ? [`N:${nit}`] : [])]) {
        const previo = vistos.get(clave);
        if (previo && previo !== segId) errores.push(`Hoja «${hC.n}», fila ${k + 2}: el cliente ${clave.slice(2)} aparece con dos segmentos distintos.`);
        vistos.set(clave, segId);
      }
      clientes.push({ codigos: [...new Set(codigos)], nit, nombre: String(iNom >= 0 ? f[iNom] : '').trim(), alias: String(iA >= 0 ? f[iA] : '').trim(),
        segmento: segId, pais: String(iP >= 0 ? f[iP] : '').trim(), reglaArchivo: iRg >= 0 ? String(f[iRg] ?? '').trim() : null });
    });
  }
  return { hojaS: hS?.n, hojaC: hC?.n, catalogo, clientes, errores };
}

// Clasificación de prueba sobre copias de los documentos (no modifica el tablero): para la vista previa.
function simular(m, config) {
  const copia = m.ventas.docs.map((d) => ({ terceroId: d.terceroId, codigo: d.codigo, nif: d.nif, nombreOriginal: d.nombreOriginal, tercero: d.tercero, valor: d.valor, fecha: d.fecha }));
  const S = segmentarVentas(copia, [], config);
  const anios = [...new Set(copia.map((d) => d.fecha.slice(0, 4)))].sort();
  const filas = S.segmentos.map((s) => {
    const its = copia.filter((d) => d.segmento === s.id);
    const r = { nombre: s.nombre, clientes: new Set(its.map((d) => d.terceroId)).size };
    for (const a of anios) r[a] = its.filter((d) => d.fecha.startsWith(a)).reduce((x, d) => x + d.valor, 0);
    return r;
  });
  return { S, anios, filas };
}

// El cuadro es una sola lista de bloques pequeños (cifras, una fila por segmento, formulario, canal por NIT) para que
// el mosaico la reparta en páginas; los botones de descarga y carga quedan fijos, visibles en todas las páginas.
// También edita el canal por NIT de cliente (ambos clasifican clientes), para que Configuración conserve diez cuadros.
export function seccionSegmentos(raiz, ctx) {
  const { m, config } = ctx;
  const actual = config.segmentos_comerciales || CONFIG_DEFECTO.segmentos_comerciales;
  const segs = segmentosOrdenados(config);
  const S = m.segmentos;
  const tablaCli = actual.clientes || [];
  const nombreSeg = (id) => segs.find((s) => s.id === id)?.nombre || id;
  const anios = m.anios.filter((a) => m.ventas.docs.some((d) => d.fecha.startsWith(a)));
  const pintarColor = (el, color) => { el.style.backgroundColor = HEX.test(color || '') ? color : 'transparent'; };
  const cuadroColor = (color) => { const c = h('span', { class: 'segmento-color', 'aria-hidden': 'true' }); pintarColor(c, color); return c; };
  const lista = h('div', { class: 'seg-lista' });

  // Filas editables que se vuelven a dibujar en su lugar (cada fila es un bloque de la paginación).
  const grupoFilas = (antesDe, crear) => {
    let filas = [];
    const pintar = () => { filas.forEach((f) => f.remove()); filas = crear(pintar); filas.forEach((f) => lista.insertBefore(f, antesDe)); };
    return pintar;
  };

  // ---- Cifras y estado
  const clientesS = [...(S?.clientes.values() || [])];
  const fuente = actual.fuente?.archivo ? actual.fuente : null;
  const nConf = S?.conflictos.length || 0;
  // (append convierte null en texto: los bloques opcionales se filtran)
  lista.append(...[
    h('div', { class: 'mini-kpis' },
      h('div', null, h('span', null, 'Segmentos'), h('strong', null, numero(segs.length))),
      h('div', null, h('span', null, 'Clientes en la tabla'), h('strong', null, numero(tablaCli.length))),
      h('div', null, h('span', null, 'Por «-SFI»'), h('strong', null, numero(clientesS.filter((c) => c.regla === REGLAS_SEGMENTO.marcador_sfi).length))),
      h('div', null, h('span', null, 'Por «/»'), h('strong', null, numero(clientesS.filter((c) => c.regla === REGLAS_SEGMENTO.barra).length))),
      h('div', null, h('span', null, 'Conflictos'), h('strong', null, numero(nConf)))),
    fuente ? h('p', { class: 'nota' }, `Última carga: «${fuente.archivo}», ${new Date(fuente.fecha).toLocaleString('es-CO')}.`) : null,
    nConf ? avisoCaja(`${numero(nConf)} cliente(s) con reglas en conflicto: ver Calidad y alertas.`, 'aviso') : null,
    S?.sinVentas.length ? h('p', { class: 'nota' }, `${numero(S.sinVentas.length)} fila(s) de la tabla no corresponden a clientes con ventas publicadas; se aplicarán cuando lleguen sus ventas.`) : null].filter(Boolean));

  // ---- Catálogo: nombre, color HEX y regla general; el orden es la posición de la fila
  const datos = segs.map((s) => ({ ...s }));
  const accCat = h('div', { class: 'acciones-flujo' });
  lista.append(h('h4', { class: 'subtitulo' }, 'Segmentos, orden y colores'), accCat);
  const pintarCat = grupoFilas(accCat, (repintar) => datos.map((s, i) => {
    const muestra = cuadroColor(s.color);
    return h('div', { class: 'seg-fila', role: 'group', 'aria-label': `Segmento ${i + 1}: ${s.nombre}` },
      h('span', { class: 'seg-num' }, `${i + 1}.`), muestra,
      h('input', { class: 'campo campo-peq seg-nombre', 'aria-label': 'Nombre del segmento', value: s.nombre, onchange: (e) => { s.nombre = e.target.value.trim(); } }),
      h('input', { class: 'campo campo-peq seg-hex', 'aria-label': 'Color HEX', value: s.color, maxlength: '7', onchange: (e) => { s.color = e.target.value.trim().toUpperCase(); pintarColor(muestra, s.color); } }),
      h('select', { class: 'campo campo-peq seg-regla', 'aria-label': 'Regla general', onchange: (e) => { s.regla = e.target.value; } },
        OPC_REGLA.map(([v, t]) => h('option', { value: v, selected: (s.regla || '') === v }, t))),
      h('span', { class: 'seg-botones' },
        h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Subir', disabled: i === 0, onclick: () => { [datos[i - 1], datos[i]] = [datos[i], datos[i - 1]]; repintar(); } }, '↑'),
        h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Bajar', disabled: i === datos.length - 1, onclick: () => { [datos[i + 1], datos[i]] = [datos[i], datos[i + 1]]; repintar(); } }, '↓'),
        h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Eliminar segmento', onclick: () => { datos.splice(i, 1); repintar(); } }, '✕')));
  }));
  accCat.append(
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { datos.push({ id: '', nombre: '', color: '#B5B5B5', regla: '' }); pintarCat(); } }, '+ Agregar segmento'),
    h('button', { type: 'button', class: 'btn btn-pri btn-peq', onclick: async (e) => {
      const b = e.currentTarget;
      const nuevo = datos.map((s, i) => ({ id: s.id || idSegmento(s.nombre), nombre: s.nombre, orden: i + 1, color: s.color, regla: s.regla || '' }));
      const err = validarCatalogo(nuevo);
      if (err) { aviso(err, 'error', 9000); return; }
      const huerfanos = tablaCli.filter((c) => !nuevo.some((s) => s.id === c.segmento)).length;
      if (huerfanos && !await confirmar('Segmentos eliminados', `${numero(huerfanos)} cliente(s) de la tabla quedarán sin segmento válido y pasarán a las reglas generales.`, { aceptar: 'Guardar' })) return;
      guardarSegmentos(ctx, { ...actual, segmentos: nuevo }, b);
    } }, 'Guardar segmentos'));
  pintarCat();

  // ---- Asignar un cliente puntual (queda en la tabla como verificado, aunque coincida con las reglas generales;
  // «Quitar de la tabla» lo devuelve a las reglas generales)
  const QUITAR = '__quitar__';
  let cliSel = '', segSel = segs[0]?.id || '', aliasSel = '', paisSel = '';
  lista.append(h('h4', { class: 'subtitulo' }, 'Asignar un cliente'), h('div', { class: 'segmento-asignar' },
    selectorBuscable({ etiqueta: 'Cliente', opciones: m.listas.clientes, valor: '', alCambiar: (v) => { cliSel = v; }, placeholder: 'Elija un cliente' }),
    h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Segmento'),
      h('select', { class: 'campo', onchange: (e) => { segSel = e.target.value; } }, [...segs.map((s) => h('option', { value: s.id }, s.nombre)),
        h('option', { value: QUITAR }, '— Quitar de la tabla (aplicar las reglas generales) —')])),
    h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Alias verificado'), h('input', { class: 'campo', onchange: (e) => { aliasSel = e.target.value.trim(); } })),
    h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'País de destino'), h('input', { class: 'campo', placeholder: 'Solo exportaciones', onchange: (e) => { paisSel = e.target.value.trim(); } })),
    h('button', { type: 'button', class: 'btn btn-pri btn-peq', onclick: (e) => {
      const c = S?.clientes.get(cliSel);
      if (!c) { aviso('Elija un cliente.', 'error'); return; }
      const otros = tablaCli.filter((x) => !(x.codigos || []).some((k) => c.codigos.includes(normCodigo(k))) && !(x.nit && c.nits.includes(normNit(x.nit))));
      if (segSel === QUITAR) {
        if (otros.length === tablaCli.length) { aviso(`«${c.tercero}» no está en la tabla: ya se clasifica por las reglas generales.`, 'info'); return; }
        guardarSegmentos(ctx, { ...actual, clientes: otros }, e.currentTarget,
          `«${c.tercero}» salió de la tabla: queda en ${nombreSeg(segmentoPorReglas(c.nombres, config))} por las reglas generales. Se recalculó el tablero.`);
        return;
      }
      const fila = { codigos: c.codigos, nit: c.nits[0] || '', nombre: c.nombres.join(' | '), alias: aliasSel, segmento: segSel, pais: paisSel };
      guardarSegmentos(ctx, { ...actual, clientes: [...otros, fila] }, e.currentTarget,
        `«${c.tercero}» quedó en ${nombreSeg(segSel)} (verificado en la tabla). Se recalculó el tablero.`);
    } }, 'Guardar asignación')));

  // ---- Resumen de la tabla por segmento (el detalle completo está en «Descargar homologación»)
  const porSeg = segs.map((s) => [s.nombre, tablaCli.filter((c) => c.segmento === s.id).length]).filter(([, n]) => n);
  lista.append(h('h4', { class: 'subtitulo' }, 'Tabla de homologación'),
    h('p', { class: 'seg-resumen' }, tablaCli.length
      ? `${numero(tablaCli.length)} cliente(s): ${porSeg.map(([n, k]) => `${n} ${numero(k)}`).join(' · ')}. Descargue la homologación para ver cada cliente con la regla aplicada.`
      : 'Vacía: solo aplican las reglas generales («-SFI», «/», resto). Cárguela desde Excel o asigne clientes uno por uno.'));

  // ---- Canal por NIT de cliente (NIT genéricos de consumidor final): mismo cuadro, guardado aparte
  const canales = Object.entries(config.canales_nif || {}).map(([nif, canal]) => ({ nif, canal }));
  const ventasNif = new Map();
  for (const d of m.ventas.docs) { const v = ventasNif.get(d.nif) || { n: 0, valor: 0 }; v.n++; v.valor += d.valor; ventasNif.set(d.nif, v); }
  const accCanal = h('div', { class: 'acciones-flujo' });
  lista.append(h('h4', { class: 'subtitulo' }, 'Canal por NIT de cliente'),
    h('p', { class: 'nota' }, `Para NIT genéricos (por ejemplo, ventas a consumidor final por la web). ${canales.map((c) => `${c.nif}: ${numero(ventasNif.get(c.nif)?.n || 0)} documentos, ${moneda(ventasNif.get(c.nif)?.valor || 0)}`).join(' · ')} (por confirmar). El canal es independiente del segmento comercial.`),
    accCanal);
  const pintarCanal = grupoFilas(accCanal, (repintar) => canales.map((c, i) => h('div', { class: 'seg-fila seg-fila-canal', role: 'group', 'aria-label': `Canal por NIT ${i + 1}` },
    h('input', { class: 'campo campo-peq seg-nombre', 'aria-label': 'NIT', value: c.nif, onchange: (e) => { c.nif = e.target.value.trim(); } }),
    h('input', { class: 'campo campo-peq seg-nombre', 'aria-label': 'Canal', value: c.canal, onchange: (e) => { c.canal = e.target.value.trim(); } }),
    h('span', { class: 'seg-botones' }, h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Eliminar fila', onclick: () => { canales.splice(i, 1); repintar(); } }, '✕')))));
  const guardarCanal = async (valor, b, msg) => {
    b.disabled = true;
    try { await ctx.almacen.guardarConfig('canales_nif', valor); aviso(msg, 'ok'); await ctx.recargar('Aplicando la configuración…'); }
    catch (err) { aviso(err.message, 'error'); b.disabled = false; }
  };
  accCanal.append(
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { canales.push({ nif: '', canal: '' }); pintarCanal(); } }, '+ Agregar fila'),
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: async (e) => {
      const b = e.currentTarget;
      if (await confirmar('Restablecer', 'Se restablecerán los valores iniciales del canal por NIT.', { aceptar: 'Restablecer' })) guardarCanal(structuredClone(CONFIG_DEFECTO.canales_nif), b, 'Canal por NIT restablecido. Se recalculó el tablero.');
    } }, 'Valores iniciales'),
    h('button', { type: 'button', class: 'btn btn-pri btn-peq', onclick: (e) => guardarCanal(Object.fromEntries(canales.filter((x) => x.nif && x.canal).map((x) => [x.nif, x.canal])), e.currentTarget, 'Canal por NIT guardado. Se recalculó el tablero.') }, 'Guardar canal'));
  pintarCanal();

  // ---- Descarga de la homologación completa (todos los clientes con ventas, su segmento y la regla aplicada)
  const valorAnio = new Map();
  for (const d of m.ventas.docs) {
    const r = valorAnio.get(d.terceroId) || {};
    r[d.fecha.slice(0, 4)] = (r[d.fecha.slice(0, 4)] || 0) + d.valor;
    valorAnio.set(d.terceroId, r);
  }
  const ordenSeg = (id) => { const k = segs.findIndex((s) => s.id === id); return k < 0 ? 999 : k; };
  const filasHomolog = () => clientesS.map((c) => ({ ...c, ...Object.fromEntries(anios.map((a) => [`v${a}`, valorAnio.get(c.terceroId)?.[a] || 0])) }))
    .sort((a, b) => (ordenSeg(a.segmento) - ordenSeg(b.segmento)) || a.tercero.localeCompare(b.tercero, 'es'));
  const descargar = () => ctx.descargar({ nombre: 'segmentos_comerciales', hojas: [
    { nombre: 'Segmentos', columnas: [{ id: 'orden', titulo: 'Orden', tipo: 'numero', total: false }, { id: 'nombre', titulo: 'Segmento' }, { id: 'color', titulo: 'Color HEX' },
      { id: 'regla', titulo: 'Regla general', valor: (s) => (s.regla ? TEXTO_REGLA[s.regla] : '') }, { id: 'id', titulo: 'Identificador del segmento' }], filas: segs },
    { nombre: 'Clientes', columnas: [
      { id: 'terceroId', titulo: 'Identificador' }, { id: 'codigos', titulo: 'Código de cliente', valor: (r) => r.codigos.join(', ') }, { id: 'nits', titulo: 'NIT', valor: (r) => r.nits.join(', ') },
      { id: 'nombres', titulo: 'Nombre original', valor: (r) => r.nombres.join(' | ') }, { id: 'alias', titulo: 'Alias verificado' },
      { id: 'segmentoNombre', titulo: 'Segmento comercial' }, { id: 'pais', titulo: 'País de destino' }, { id: 'regla', titulo: 'Regla aplicada' },
      ...anios.map((a) => ({ id: `v${a}`, titulo: `Ventas netas ${a} sin IVA`, tipo: 'moneda' }))], filas: filasHomolog() }],
  extra: [['Instrucciones', 'Para cambiar un cliente de segmento, escriba en «Segmento comercial» el nombre exacto de un segmento de la hoja «Segmentos» y cargue el archivo en Configuración → Segmentos comerciales. Quedan en la tabla las filas que ya estaban en ella (regla «Tabla de homologación»), las que cambian de segmento y las que traen alias o país; las demás siguen con las reglas generales («-SFI», «/», resto). Para sacar un cliente de la tabla, use «Asignar un cliente» → «Quitar de la tabla». No cambie el código ni el NIT.']] });

  // ---- Carga desde Excel (hoja «Segmentos» opcional + hoja «Clientes»): vista previa con las cifras resultantes
  const entrada = h('input', { type: 'file', accept: '.xlsx,.xls', class: 'sr-only', id: 'archivo-segmentos' });
  entrada.addEventListener('change', async () => {
    const f = entrada.files[0];
    if (!f) return;
    try {
      const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const a = leerArchivo(wb, segs);
      if (!a.catalogo && !a.clientes) throw new Error('El archivo debe tener una hoja «Segmentos» (columnas «Segmento» y «Color HEX») o una hoja «Clientes» (columnas «Segmento comercial» y «Código de cliente» o «NIT»).');
      if (a.errores.length) throw new Error(`Corrija el archivo antes de cargarlo: ${a.errores.slice(0, 5).join(' ')}${a.errores.length > 5 ? ` (y ${a.errores.length - 5} más)` : ''}`);
      const catalogo = a.catalogo || segs;
      const cfgCat = { segmentos_comerciales: { segmentos: catalogo, clientes: [] } };
      // Filas que quedan en la tabla como verificadas: todas las de una lista hecha a mano (sin la columna «Regla
      // aplicada», cada fila es una decisión, aunque coincida con las reglas generales) y, en un archivo descargado del
      // tablero, las que ya estaban en la tabla, las que cambian el segmento y las que traen alias o país. Las demás
      // filas descargadas no se revisaron una a una: siguen con las reglas generales.
      const porReglas = (c) => segmentoPorReglas(c.nombre ? c.nombre.split(' | ') : [], cfgCat);
      let sinRevisar = 0;
      const clientes = !a.clientes ? tablaCli : a.clientes.filter((c) => {
        const queda = c.reglaArchivo === null || /tabla/i.test(c.reglaArchivo) || c.alias || c.pais || porReglas(c) !== c.segmento;
        if (!queda) sinRevisar++;
        return queda;
      }).map(({ reglaArchivo, ...c }) => c);
      const igualesReglas = a.clientes ? clientes.filter((c) => porReglas(c) === c.segmento).length : 0;
      const nuevo = { segmentos: catalogo, clientes };
      const sim = simular(m, { ...config, segmentos_comerciales: nuevo });
      const resumen = sim.filas.filter((r) => r.clientes).map((r) => `${r.nombre}: ${numero(r.clientes)} cliente(s) · ${sim.anios.map((y) => `${y} ${moneda(r[y])}`).join(' · ')}`);
      const texto = h('div', { class: 'seg-vista-previa' },
        h('p', null, [
          a.catalogo ? `Hoja «${a.hojaS}»: ${numero(a.catalogo.length)} segmentos con su orden y color.` : 'Se conserva el catálogo de segmentos actual.',
          a.clientes ? `Hoja «${a.hojaC}»: ${numero(a.clientes.length)} clientes; quedan ${numero(clientes.length)} en la tabla como verificados${igualesReglas ? ` (${numero(igualesReglas)} coinciden con lo que darían las reglas generales)` : ''}${sinRevisar ? `; ${numero(sinRevisar)} fila(s) descargadas sin cambios siguen con las reglas generales` : ''}. La tabla anterior se reemplaza.` : 'Se conserva la tabla de clientes actual.',
          sim.S.conflictos.length ? `Conflictos para revisar en Calidad: ${numero(sim.S.conflictos.length)}.` : 'Sin conflictos entre reglas.',
        ].join(' ')),
        resumen.length ? h('p', null, 'Resultado con las ventas publicadas (ventas netas sin IVA):') : h('p', null, 'No hay ventas publicadas para calcular el resultado.'),
        resumen.length ? h('ul', null, resumen.map((t) => h('li', null, t))) : null,
        h('p', { class: 'nota' }, 'Los registros de ventas no se modifican: solo cambia su clasificación.'));
      if (!await confirmar('Cargar segmentos comerciales', texto, { aceptar: 'Guardar segmentos' })) { entrada.value = ''; return; }
      entrada.disabled = true;
      await guardarSegmentos(ctx, { ...nuevo, fuente: { archivo: f.name, fecha: new Date().toISOString(), filas: a.clientes?.length || 0 } }, null,
        `Segmentos cargados desde «${f.name}». Se recalculó el tablero.`);
    } catch (e) { aviso(e.message, 'error', 15000); entrada.disabled = false; }
    entrada.value = '';
  });

  raiz.appendChild(tarjeta('Segmentos comerciales', opc({ id: 'sec-segmentos', nota: 'Segmento de cada cliente en las ventas (independiente de la línea de producto). Reglas en orden: marcador «-SFI» → tabla de clientes → «/» en el nombre → resto. Una nota crédito conserva el segmento de su cliente. Los colores son fijos por segmento en todas las gráficas. Este cuadro también define el canal por NIT de cliente.' }),
    lista,
    h('div', { class: 'acciones' },
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: descargar }, 'Descargar homologación'),
      h('label', { class: 'btn btn-pri btn-peq', for: 'archivo-segmentos', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter') entrada.click(); } }, 'Cargar desde Excel', entrada))));
}
