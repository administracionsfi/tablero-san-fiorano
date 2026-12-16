// Validaciones de calidad sobre toda la información publicada.
import { continuidadBancaria, diasCubiertos, mesesDeRango, estadoCobertura } from './consultas.js';
import { FINALIDAD_PENDIENTE } from './config_defecto.js';
import { propuestasSegmento } from './segmentos.js';

const enCobertura = (fecha, iv) => iv.some(([a, b]) => fecha >= a && fecha <= b);

export function revisarCalidad(m, config) {
  const r = [];
  const add = (x) => r.push({ nivel: 'advertencia', n: 0, monto: null, filas: [], ...x });

  // 1. Series sin configurar
  const sinSerieV = m.ventas.docs.filter((d) => !d.serieConfigurada);
  const sinSerieC = m.compras.items.filter((d) => !d.serieConfigurada);
  add({
    id: 'series', titulo: 'Series de documento sin configurar', nivel: sinSerieV.length + sinSerieC.length ? 'advertencia' : 'ok',
    n: sinSerieV.length + sinSerieC.length, filas: [...sinSerieV, ...sinSerieC],
    regla: 'Cada serie debe tener un tipo (factura, nota crédito, ajuste…) en Configuración. Sin configurar, el tipo se deduce del signo del valor.',
  });

  // 2. Documentos de compra sin detalle de líneas
  const sinLin = m.compras.items.filter((x) => x.sinLineas);
  add({
    id: 'sin_lineas', titulo: 'Documentos de compra sin detalle por referencia', nivel: sinLin.length ? 'advertencia' : 'ok',
    n: sinLin.length, monto: sinLin.reduce((a, x) => a + x.valor, 0), filas: sinLin,
    regla: 'Están en el archivo por documento pero no en el detalle. Se incluyen con su base en la categoría «Sin detalle de líneas».',
  });

  // 2b. Separación de Compras, Gastos y Activos (por la referencia de cada línea; ver agruparCompra en datos.js)
  // Líneas que no se pueden asignar a ningún grupo: se conservan con su importe y se señalan; no se suman en ninguno.
  const pendGrupo = m.compras.items.filter((x) => x.grupo === 'sin_grupo');
  add({
    id: 'pendiente_grupo', titulo: 'Líneas de compra pendientes de determinar su grupo (compra, gasto o activo)', nivel: pendGrupo.length ? 'advertencia' : 'ok',
    n: pendGrupo.length, monto: pendGrupo.reduce((a, x) => a + x.valor, 0), filas: pendGrupo,
    regla: `Compras = materias primas, material de envase, material de empaque y mercancía; Gastos = servicios y gastos de funcionamiento o apoyo; Activos = maquinaria y equipo y otros activos. Estas líneas tienen una categoría sin grupo (${[...new Set(pendGrupo.map((x) => x.categoria))].join(', ') || 'ninguna'}): no se suman en Compras, Gastos ni Activos hasta asignarles un grupo en Configuración → Grupo de cada categoría. No se inventa su clasificación ni su importe se vuelve cero.`,
  });
  // Gastos sin finalidad identificable: su importe sigue en Gastos (no se suma otra vez como pendiente de grupo).
  const pendFin = m.compras.items.filter((x) => x.grupo === 'gastos' && (x.categoria === FINALIDAD_PENDIENTE || x.sinLineas));
  add({
    id: 'finalidad_pendiente', titulo: 'Gastos con finalidad pendiente de asignación', nivel: pendFin.length ? 'advertencia' : 'ok',
    n: pendFin.length, monto: pendFin.reduce((a, x) => a + x.valor, 0), filas: pendFin,
    regla: 'Gastos cuya cuenta no indica administración (PUC 51), ventas (52) ni producción (7), como la cuenta 53 (no operacionales), o documentos de gasto sin detalle de cuentas. Su importe ya está en Gastos; asigne la finalidad en Configuración → Finalidad de los gastos.',
  });
  // Informativo: líneas cuyo grupo (por la referencia) difiere del de la serie del documento (antes se agrupaban por serie).
  const reclas = m.compras.items.filter((x) => !x.sinLineas && x.grupoSerie && x.grupo !== x.grupoSerie);
  add({
    id: 'reclasificadas', titulo: 'Líneas en un grupo distinto al de la serie de su documento', nivel: reclas.length ? 'info' : 'ok',
    n: reclas.length, monto: reclas.reduce((a, x) => a + x.valor, 0), filas: reclas,
    regla: 'Cada línea va a Compras, Gastos o Activos según su referencia, aunque la serie del documento sea de otro grupo (p. ej. un servicio facturado en una serie de compras, o un activo fijo en una serie de gastos). El importe no cambia: solo el grupo en que se presenta.',
  });
  // Líneas cuya fecha está fuera de la cobertura de su grupo (p. ej. una línea de compra dentro de un archivo «solo gastos»):
  // no se muestran hasta cargar ese grupo para esas fechas. Se señalan para no perderlas de vista.
  const fueraCob = m.compras.items.filter((x) => !enCobertura(x.fecha, m.cobertura.comprasGrupo?.[x.grupo] || []));
  add({
    id: 'fuera_cobertura_grupo', titulo: 'Líneas de compra, gasto o activo fuera del período cargado para su grupo', nivel: fueraCob.length ? 'advertencia' : 'ok',
    n: fueraCob.length, monto: fueraCob.reduce((a, x) => a + x.valor, 0), filas: fueraCob,
    regla: 'Un archivo «solo gastos» o «solo compras» cubre solo su grupo. Si trae líneas del otro grupo, esas líneas no se muestran hasta que se cargue ese grupo para las mismas fechas.',
  });

  // 3. Detalle sin documento (solo dentro del período cubierto por el archivo por documento)
  // Un archivo por documento «solo gastos» no cubre los documentos de compras de inventario de esas fechas.
  const ivDoc = (g) => m.cobertura.comprasDocGrupo?.[g || 'sin_grupo'] || m.cobertura.comprasDocumento;
  const detSinDoc = m.compras.docs.filter((d) => !d.enArchivoDocumento && enCobertura(d.fecha, ivDoc(d.grupoSerie)));
  add({
    id: 'det_sin_doc', titulo: 'Documentos del detalle de compras que no están en el archivo por documento', nivel: detSinDoc.length ? 'advertencia' : 'ok',
    n: detSinDoc.length, monto: detSinDoc.reduce((a, x) => a + x.valor, 0), filas: detSinDoc,
    regla: 'Se comparan los documentos con fecha dentro del período del archivo por documento.',
  });

  // 4. Diferencias entre la suma del detalle y la base del documento
  const dif = m.compras.docs.filter((d) => d.diferencia !== null && Math.abs(d.diferencia) > 2);
  add({
    id: 'dif_det_doc', titulo: 'Diferencias entre el detalle y la base del documento de compra', nivel: dif.length ? 'advertencia' : 'ok',
    n: dif.length, monto: dif.reduce((a, x) => a + x.diferencia, 0), filas: dif,
    regla: 'Suma de las referencias del documento menos su «Base Imponible» (tolerancia: 2 pesos). El tablero usa la suma del detalle.',
  });

  // 5. Entradas sin factura
  const sf = m.compras.sinFactura;
  add({
    id: 'sin_factura', titulo: 'Entradas de almacén sin factura', nivel: sf.length ? 'info' : 'ok',
    n: sf.length, monto: sf.reduce((a, x) => a + x.valor, 0), filas: sf,
    regla: 'Filas del detalle sin serie o con número de factura −1. No suman a compras.',
  });

  // 6. Terceros con nombres distintos
  const nombres = new Map();
  for (const x of [...m.ventas.docs, ...m.compras.items, ...m.compras.sinFactura]) {
    if (!x.nombreOriginal) continue;
    const s = nombres.get(x.terceroId) || new Set();
    s.add(x.nombreOriginal.trim());
    nombres.set(x.terceroId, s);
  }
  const inconsist = [...nombres.entries()].filter(([, s]) => s.size > 1).map(([id, s]) => ({ terceroId: id, identificacion: id.replace(/^[A-Z]+:/, ''), nombres: [...s].join(' | '), variantes: s.size }));
  add({
    id: 'nombres', titulo: 'Clientes o proveedores con nombres escritos de varias formas', nivel: inconsist.length ? 'info' : 'ok',
    n: inconsist.length, filas: inconsist, columnasPropias: true,
    regla: 'Mismo NIT (clientes) o código (proveedores) con nombres distintos. El tablero agrupa por identificación y muestra el nombre más frecuente.',
  });

  // 7. Valores con signo inesperado
  const signo = [...m.ventas.docs, ...m.compras.items].filter((x) => (x.tipoDoc === 'factura' && x.valor < 0) || ((x.tipoDoc === 'nota_credito' || x.tipoDoc === 'ajuste') && x.valor > 0));
  add({
    id: 'signo', titulo: 'Facturas con valor negativo o notas/ajustes con valor positivo', nivel: signo.length ? 'advertencia' : 'ok',
    n: signo.length, monto: signo.reduce((a, x) => a + x.valor, 0), filas: signo,
    regla: 'Las notas crédito y ajustes deben venir en negativo y las facturas en positivo. Revise la serie o el archivo.',
  });

  // 8. Productos sin línea (ventas por artículo)
  if (m.ventas.tieneDetalle) {
    const sl = m.ventas.lineas.filter((x) => x.linea === 'Sin línea');
    add({
      id: 'sin_linea', titulo: 'Productos vendidos sin línea', nivel: sl.length ? 'advertencia' : 'ok', n: sl.length,
      monto: sl.reduce((a, x) => a + x.valor, 0), filas: sl,
      regla: 'La línea se toma del archivo; si falta, de las reglas de Configuración. Los no asignados quedan «Sin línea».',
    });
  }

  // 8a. Segmento comercial de las ventas: conflictos de reglas, países por confirmar y posibles coincidencias de nombre
  // (las coincidencias por nombre son solo propuestas: nunca se aplican sin pasar por la tabla de homologación).
  if (m.segmentos) {
    const S = m.segmentos;
    const valorCli = new Map();
    for (const d of m.ventas.docs) valorCli.set(d.terceroId, (valorCli.get(d.terceroId) || 0) + d.valor);
    const conf = S.conflictos.map((c) => ({ cliente: c.cliente, identificacion: (c.terceroId || '').replace(/^[A-Z]+:/, ''), motivo: c.motivo, monto: c.terceroId ? valorCli.get(c.terceroId) || 0 : 0 }));
    add({
      id: 'segmento_conflictos', titulo: 'Clientes con reglas de segmento comercial en conflicto', nivel: conf.length ? 'advertencia' : 'ok',
      n: conf.length, filas: conf, columnasPropias: true,
      regla: 'Cada cliente debe quedar en un solo segmento. Orden de las reglas: marcador «-SFI» (Colaboradores), tabla de homologación (Configuración → Segmentos comerciales), «/» en el nombre, resto. Revise la tabla para resolver el conflicto.',
    });
    const porConfirmar = [...S.clientes.values()].filter((c) => /confirmar/i.test(c.pais || ''))
      .map((c) => ({ cliente: c.tercero, identificacion: c.terceroId.replace(/^[A-Z]+:/, ''), segmento: c.segmentoNombre, pais_destino: c.pais, monto: valorCli.get(c.terceroId) || 0 }));
    add({
      id: 'segmento_pais', titulo: 'Exportaciones con país de destino por confirmar', nivel: porConfirmar.length ? 'info' : 'ok',
      n: porConfirmar.length, filas: porConfirmar, columnasPropias: true,
      regla: 'El país de destino se toma de la tabla de homologación. No se deduce del nombre ni del NIT del cliente.',
    });
    const propuestas = propuestasSegmento(S, config, valorCli);
    add({
      id: 'segmento_propuestas', titulo: 'Clientes del segmento general con nombre parecido a un cliente de la tabla de segmentos', nivel: propuestas.length ? 'info' : 'ok',
      n: propuestas.length, filas: propuestas, columnasPropias: true,
      regla: 'Propuesta para revisión, no aplicada: el nombre del cliente contiene el alias o la palabra distintiva de un cliente de la tabla (sin palabras genéricas como «S.A.S.», «GROUP» o «CONSUMIDOR FINAL»). Si corresponde, agréguelo a la tabla en Configuración → Segmentos comerciales.',
    });
  }

  // 8b. Inventario: último corte, referencias sin línea y existencias negativas
  if (m.inventario?.items.length) {
    const ult = m.inventario.cortes[m.inventario.cortes.length - 1];
    const delCorte = m.inventario.items.filter((x) => x.corte === ult);
    const sl = delCorte.filter((x) => x.origenLinea === 'sin');
    add({
      id: 'inv_sin_linea', titulo: `Inventario del ${ult.split('-').reverse().join('/')}: referencias sin línea`, nivel: sl.length ? 'advertencia' : 'ok', n: sl.length,
      monto: sl.reduce((a, x) => a + (x.valoracion || 0), 0), filas: sl,
      regla: 'Cada referencia del inventario toma la línea del catálogo maestro (Configuración → Línea por referencia) o de las reglas por prefijo.',
    });
    const neg = delCorte.filter((x) => typeof x.existencia === 'number' && x.existencia < 0);
    add({
      id: 'inv_negativo', titulo: `Inventario del ${ult.split('-').reverse().join('/')}: existencias negativas`, nivel: neg.length ? 'advertencia' : 'ok', n: neg.length,
      monto: neg.reduce((a, x) => a + (x.valoracion || 0), 0), filas: neg,
      regla: 'Referencias con existencia menor que cero en el archivo de inventario. Se muestran tal como vienen; conviene revisarlas en el sistema de inventario.',
    });
  }

  // 9. Meses sin datos dentro del período disponible
  for (const [fuente, titulo] of [['ventas', 'ventas'], ['compras', 'compras']]) {
    const iv = m.cobertura[fuente];
    if (!iv.length) {
      add({ id: `sin_${fuente}`, titulo: `No hay información de ${titulo} publicada`, nivel: 'advertencia', regla: 'Cargue los archivos correspondientes.' });
      continue;
    }
    const meses = mesesDeRango(iv[0][0], iv[iv.length - 1][1]);
    const faltan = meses.map((ym) => {
      const [y, mo] = ym.split('-').map(Number);
      const fin = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const desde = ym === iv[0][0].slice(0, 7) ? iv[0][0] : `${ym}-01`;
      const hasta = ym === iv[iv.length - 1][1].slice(0, 7) ? iv[iv.length - 1][1] : `${ym}-${String(fin).padStart(2, '0')}`;
      return { mes: ym, ...estadoCobertura(iv, desde, hasta), desde, hasta };
    }).filter((x) => x.estado !== 'completo');
    add({
      id: `cobertura_${fuente}`, titulo: `Meses sin información completa de ${titulo}`, nivel: faltan.length ? 'advertencia' : 'ok',
      n: faltan.length, filas: faltan, columnasPropias: true,
      regla: 'Se compara el período declarado de cada carga publicada contra los días de cada mes.',
    });
  }

  // 9 b. Compras de inventario y gastos cargados hasta fechas distintas (archivos «solo gastos» o «solo compras»)
  const cg = m.cobertura.comprasGrupo;
  if (cg && JSON.stringify(cg.compras) !== JSON.stringify(cg.gastos)) {
    const dma = (s) => s.split('-').reverse().join('/');
    const txt = (iv) => (iv.length ? iv.map(([a, b]) => `${dma(a)} a ${dma(b)}`).join(', ') : 'sin datos');
    add({
      id: 'cobertura_grupos', titulo: 'Compras de inventario y gastos tienen períodos cargados distintos', nivel: 'advertencia',
      descripcion: `Compras de inventario: ${txt(cg.compras)}. Gastos: ${txt(cg.gastos)}. Período común: ${txt(m.cobertura.compras)}.`,
      regla: 'Se compara el período declarado de las cargas de compras: un archivo «solo gastos» cubre solo los gastos (y uno «solo compras», solo las compras de inventario). Las cifras de compras y gastos juntos usan el período común; cada grupo por separado, el suyo. Cargue el archivo del grupo que falta para completar el período.',
    });
  }

  // 10. Fechas de corte distintas entre módulos
  if (m.fechaCorte.ventas && m.fechaCorte.compras && m.fechaCorte.ventas !== m.fechaCorte.compras) {
    add({
      id: 'cortes', titulo: 'Ventas y compras tienen fechas de corte distintas', nivel: 'info',
      descripcion: `Ventas hasta ${m.fechaCorte.ventas}; compras hasta ${m.fechaCorte.compras}.`,
      regla: 'Al comparar ventas con compras, use un período cubierto por ambas fuentes.',
    });
  }

  // 11. Continuidad bancaria
  const cont = continuidadBancaria(m.bancos.extractos, config.umbrales?.tolerancia_saldos ?? 1);
  add({
    id: 'bancos', titulo: 'Continuidad de saldos bancarios', nivel: !m.bancos.extractos.length ? 'info' : (cont.length ? 'advertencia' : 'ok'),
    n: cont.length, filas: cont, columnasPropias: true,
    descripcion: m.bancos.extractos.length ? '' : 'No se han cargado extractos bancarios.',
    regla: 'El saldo inicial de cada extracto debe coincidir con el saldo final del extracto anterior de la misma cuenta, sin períodos faltantes.',
  });

  // 12. Cuadre de cada carga contra la fila de total del archivo
  const cuadres = m.cargas.filter((c) => c.resumen && typeof c.resumen.total_control === 'number').map((c) => ({
    archivo: c.archivo, tipo: c.tipo, total_archivo: c.resumen.total_control, suma_cargada: c.resumen.suma, excluidas: c.resumen.suma_excluidas || 0,
    diferencia: c.resumen.diferencia_control,
  }));
  // Inventario: también se cuadran las existencias contra la fila de totales.
  for (const c of m.cargas.filter((x) => typeof x.resumen?.total_control_cantidad === 'number')) {
    cuadres.push({ archivo: c.archivo, tipo: `${c.tipo} (existencias)`, total_archivo: c.resumen.total_control_cantidad, suma_cargada: c.resumen.suma_cantidad,
      excluidas: c.resumen.suma_cantidad_excluidas || 0, diferencia: Math.round(c.resumen.diferencia_control_cantidad * 100) / 100 });
  }
  const descuadres = cuadres.filter((c) => Math.abs(c.diferencia) > 1);
  add({
    id: 'cuadre', titulo: 'Cuadre de cada archivo contra su fila de totales', nivel: descuadres.length ? 'advertencia' : (cuadres.length ? 'ok' : 'info'),
    n: descuadres.length, filas: cuadres, columnasPropias: true,
    regla: 'Suma de los registros leídos (incluidos los excluidos por error) frente a la fila de totales que trae el archivo.',
  });

  // 13. Huecos de numeración por serie (informativo)
  const huecos = [];
  const porSerie = new Map();
  for (const d of [...m.ventas.docs, ...m.compras.docs]) {
    const n = Number(d.numero);
    if (!Number.isInteger(n) || n <= 0) continue;
    const k = `${d.serie}|${d.fecha.slice(0, 4)}`;
    if (!porSerie.has(k)) porSerie.set(k, []);
    porSerie.get(k).push(n);
  }
  for (const [k, nums] of porSerie) {
    const u = [...new Set(nums)].sort((a, b) => a - b);
    const faltan = u[u.length - 1] - u[0] + 1 - u.length;
    if (faltan > 0) { const [serie, anio] = k.split('|'); huecos.push({ serie, anio, desde: u[0], hasta: u[u.length - 1], documentos: u.length, numeros_sin_uso: faltan }); }
  }
  add({
    id: 'numeracion', titulo: 'Números de documento sin uso dentro de cada serie', nivel: 'info', n: huecos.length, filas: huecos, columnasPropias: true,
    regla: 'Informativo: puede corresponder a documentos anulados o a otros tipos que no vienen en el archivo.',
  });

  return r;
}

export { diasCubiertos };
