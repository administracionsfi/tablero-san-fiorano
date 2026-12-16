// Línea de tiempo: evolución mensual y detalle cronológico, a la vista al mismo tiempo (mosaico, 15/12/2026): las
// tres gráficas mensuales y el detalle por fecha son cuadros de la misma sección, sin pestañas.
import { h } from '../util/dom.js';
import { fecha } from '../util/formato.js';
import { tarjeta, opc, tabla, selector, avisoCaja } from '../ui/componentes.js';
import { grafico, COLORES, leyendaCobertura } from '../ui/graficos.js';
import { consultarVentas, consultarCompras, consultarBancos, mesesDeRango, serieMensual, rangoFiltro, textosGrupo, coberturaCompras } from '../modelo/consultas.js';
import { ORDEN_GRUPOS } from '../modelo/config_defecto.js';
import { etiquetasMes, TIPO_DOC } from './comunes.js';

let tipoDetalle = '';

export function render(raiz, ctx) {
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Línea de tiempo')));
  evolucion(raiz, ctx);
  detalle(raiz, ctx);
}

function rangoGlobal(m, f) {
  const extremos = [...m.cobertura.ventas, ...Object.values(m.cobertura.comprasGrupo || {}).flat(), ...m.cobertura.bancos];
  if (!extremos.length) return null;
  const r = rangoFiltro(f);
  const min = extremos.map((x) => x[0]).sort()[0];
  const max = extremos.map((x) => x[1]).sort().pop();
  const desde = r.desde > min ? r.desde : min;
  const hasta = r.hasta < max ? r.hasta : max;
  return desde <= hasta ? { desde, hasta } : null;
}

function evolucion(raiz, ctx) {
  const { m, f } = ctx;
  const r = rangoGlobal(m, f);
  if (!r) { raiz.appendChild(tarjeta('Evolución mensual', avisoCaja('No hay datos en el período seleccionado.', 'info'))); return; }
  const meses = mesesDeRango(r.desde, r.hasta, f.mes);
  const et = etiquetasMes(meses);
  const cv = consultarVentas(m, f);
  // Cada grupo con su propia cobertura: si los gastos se cargaron un mes más, ese mes muestra gastos y deja las compras sin datos.
  const cc = consultarCompras(m, f, { todos: true });
  const sv = cv.disponible ? serieMensual(cv.items, meses, m.cobertura.ventas) : null;

  raiz.appendChild(tarjeta('Ventas netas por mes', sv ? grafico({ id: 'tiempo-ventas', titulo: 'Ventas netas sin IVA', etiquetas: et, series: [{ nombre: 'Ventas netas', datos: sv.map((x) => x.valor), color: COLORES.ventas }],
    alClic: (i) => ctx.irA('ventas', { filtros: { anio: meses[i].slice(0, 4), mes: meses[i].slice(5), desde: '', hasta: '' } }), nota: leyendaCobertura(sv) || null }) : avisoCaja(cv.motivo, 'info')));
  // Compras, gastos y activos apilados, según el grupo de cada línea (por su referencia; ver modelo/datos.js, agruparCompra).
  const COLOR_GRUPO = { compras: COLORES.compras, gastos: COLORES.gastos, activos: COLORES.activos, sin_grupo: COLORES.neutro };
  const grupos = ORDEN_GRUPOS.filter((g) => (!f.grupo || f.grupo === g) && cc.items.some((x) => (x.grupo || 'sin_grupo') === g));
  const sG = (grupos.length ? grupos : [f.grupo || 'compras']).map((g) => [g, serieMensual(cc.items.filter((x) => (x.grupo || 'sin_grupo') === g), meses, coberturaCompras(m, g))]);
  const seriesC = sG.map(([g, s]) => ({ nombre: textosGrupo(g).netas, grupo: g, color: COLOR_GRUPO[g], pila: 'a', datos: s.map((x) => x.valor) }));
  const leyendas = sG.map(([g, s]) => [g, leyendaCobertura(s)]);
  const notaC = leyendas.every(([, l]) => l === leyendas[0][1]) ? leyendas[0][1] || null
    : leyendas.filter(([, l]) => l).map(([g, l]) => `${textosGrupo(g).titulo} — ${l}`).join(' ');
  const TG = textosGrupo(f.grupo);
  raiz.appendChild(tarjeta(`${TG.netas} por mes`, grafico({ id: 'tiempo-compras', titulo: `${TG.netas} sin IVA`, etiquetas: et, series: seriesC, apilado: seriesC.length > 1,
    alClic: (i, ds) => ctx.irA(ctx.vistaDeGrupo(seriesC[ds]?.grupo || f.grupo), { filtros: { anio: meses[i].slice(0, 4), mes: meses[i].slice(5), desde: '', hasta: '' } }), nota: notaC })));

  const ext = consultarBancos(m, f);
  if (!m.bancos.extractos.length) {
    raiz.appendChild(tarjeta('Saldos bancarios por mes', avisoCaja('Aún no se han cargado extractos bancarios.', 'info')));
  } else {
    const cuentas = [...new Set(ext.map((e) => e.cuentaId))].sort();
    const series = cuentas.map((cId, i) => ({
      nombre: cId, tipo: 'line', color: COLORES.bancosSerie[i % COLORES.bancosSerie.length],
      datos: meses.map((ym) => ext.filter((e) => e.cuentaId === cId && e.ym === ym).sort((a, b) => b.hasta.localeCompare(a.hasta))[0]?.saldoFinal ?? null),
    }));
    raiz.appendChild(tarjeta('Saldos bancarios de cierre por mes', grafico({ id: 'tiempo-bancos', titulo: 'Saldo final del último extracto de cada mes', etiquetas: et, series,
      torta: false, motivoTorta: 'La torta no aplica: los saldos de cierre de meses distintos no se suman (no son partes de un total). Use «Líneas con puntos» o «Barras».',
      nota: 'Saldo final del extracto con corte en cada mes, por cuenta. Meses sin extracto quedan vacíos. No es un saldo acumulado.' })));
  }
}

function detalle(raiz, ctx) {
  const { m, f } = ctx;
  const filas = [];
  const cv = consultarVentas(m, f);
  if (cv.disponible) {
    for (const x of cv.items) filas.push({ ...x, modulo: 'Ventas', tipo: TIPO_DOC[x.tipoDoc] || x.tipoDoc, documento: `${x.serie}-${x.numero}`, detalleTxt: x.referencia ? `${x.referencia} · ${x.descripcion}` : (x.canal || '') });
  }
  // Listado cronológico: incluye los documentos de cada grupo aunque queden fuera del período común de compras y gastos.
  const cc = consultarCompras(m, f, { todos: true });
  // Un documento con líneas de compras y de gastos aparece una vez por grupo, con el valor de sus líneas de ese grupo.
  const porDocGrupo = new Map();
  for (const x of cc.items) {
    const k = `${x.docK}§${x.grupo}`;
    const a = porDocGrupo.get(k) || { docK: x.docK, grupo: x.grupo, valor: 0, n: 0 };
    a.valor += x.valor; a.n++;
    porDocGrupo.set(k, a);
  }
  const docPorK = new Map(m.compras.docs.map((d) => [d.docK, d]));
  const MODULO = { compras: 'Compras', gastos: 'Gastos', activos: 'Activos', sin_grupo: 'Pendiente de grupo' };
  for (const a of porDocGrupo.values()) {
    const d = docPorK.get(a.docK);
    if (!d) continue;
    filas.push({ ...d, valor: a.valor, modulo: MODULO[a.grupo] || a.grupo, tipo: TIPO_DOC[d.tipoDoc] || d.tipoDoc, documento: `${d.serie}-${d.numero}`,
      detalleTxt: `${d.sinLineas || !d.nLineas ? 'Sin detalle de líneas' : `${a.n} de ${d.nLineas} línea(s)`}${d.grupos?.length > 1 ? ' (documento con compras y gastos)' : ''}` });
  }
  for (const e of consultarBancos(m, f)) filas.push({ ...e, fecha: e.hasta, modulo: 'Bancos', tipo: 'Corte de extracto', documento: e.cuentaId, tercero: e.banco, valor: e.saldoFinal, detalleTxt: `Saldo inicial ${fecha(e.desde)}; valor = saldo final` });

  const tipos = [...new Set(filas.map((x) => `${x.modulo} · ${x.tipo}`))].sort();
  const visibles = tipoDetalle ? filas.filter((x) => `${x.modulo} · ${x.tipo}` === tipoDetalle) : filas;
  const columnas = [
    { id: 'fecha', titulo: 'Fecha', tipo: 'fecha' }, { id: 'modulo', titulo: 'Módulo' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'documento', titulo: 'Documento' },
    { id: 'tercero', titulo: 'Cliente / proveedor / banco' }, { id: 'detalleTxt', titulo: 'Detalle' },
    { id: 'valor', titulo: 'Valor sin IVA / saldo', tipo: 'moneda', total: false },
    { id: 'archivo', titulo: 'Archivo de origen', valor: (x) => x.origen?.archivo || '' }, { id: 'fila', titulo: 'Fila', tipo: 'numero', total: false, valor: (x) => x.origen?.fila ?? null }];

  let t = null;
  const boton = h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.descargar({ nombre: 'detalle_por_fecha',
    hojas: [{ nombre: 'Detalle por fecha', columnas, filas: t.obtenerFilas() }], extra: [['Tipo de registro', tipoDetalle || 'Todos']] }) }, 'Descargar Excel');
  t = tabla({ columnas, filas: visibles, porPagina: 25, ordenInicial: { id: 'fecha', dir: 'desc' }, alClic: (x) => ctx.registro(x), leyenda: 'Detalle cronológico', totales: false, acciones: boton });
  raiz.appendChild(tarjeta('Detalle por fecha', opc({ nota: 'Facturas, notas crédito, documentos de compra y cortes de extractos en orden de fecha. Pulse una fila para ver el registro de origen. No se suman valores de módulos distintos.',
    acciones: selector({ etiqueta: 'Tipo de registro', opciones: tipos.map((x) => ({ id: x, nombre: x })), valor: tipoDetalle, alCambiar: (v) => { tipoDetalle = v; ctx.setFiltros({}); } }) }),
  !cv.disponible ? avisoCaja(`Ventas: ${cv.motivo}`, 'info') : null, t));
}
