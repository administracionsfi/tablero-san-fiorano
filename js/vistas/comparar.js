// Comparaciones: mes vs mismo mes del año anterior, acumulado del año y dos períodos libres.
import { h } from '../util/dom.js';
import { variacion, textoVariacion, fecha, mesLargo, pct, moneda, numero } from '../util/formato.js';
import { tarjeta, opc, tabla, pestanas, selector, avisoCaja } from '../ui/componentes.js';
import { comparabilidadSinDetalle, difCoberturaGrupos } from './comunes.js';
import { grafico, COLORES } from '../ui/graficos.js';
import { consultarVentas, consultarCompras, metricasVentas, metricasCompras, estadoCobertura, restarAnio, saldosAlCierre, coberturaCompras, corteCompras } from '../modelo/consultas.js';

const est = { modo: 'mes', mes: '', anio: '', a: { desde: '', hasta: '' }, b: { desde: '', hasta: '' } };

const finDeMes = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const TXT_COB = { completo: 'completa', parcial: 'parcial', sin: 'sin datos' };

export function render(raiz, ctx) {
  const { m } = ctx;
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Comparaciones'),
    h('p', { class: 'nota' }, 'Los filtros de cliente, proveedor, vendedor, línea, producto y categoría se aplican a ambos períodos. Los filtros de año, mes y rango se reemplazan por los períodos elegidos aquí.')));
  raiz.appendChild(pestanas([
    { id: 'mes', nombre: 'Mes vs mismo mes del año anterior' }, { id: 'acumulado', nombre: 'Acumulado del año' }, { id: 'libre', nombre: 'Dos períodos' },
  ], est.modo, (id) => { est.modo = id; ctx.setFiltros({}); }));

  // Corte de compras según el grupo elegido (sin grupo, el período común de compras y gastos).
  const corteC = corteCompras(m, ctx.f.grupo);
  const fin = [m.fechaCorte.ventas, corteC].filter(Boolean).sort().pop();
  if (!fin) { raiz.appendChild(avisoCaja('No hay datos publicados para comparar.', 'info')); return; }
  const meses = [...new Set([...m.ventas.docs, ...m.compras.items].map((x) => x.ym))].sort().reverse();
  const anios = [...new Set(meses.map((x) => x.slice(0, 4)))].sort().reverse();

  let A, B, titulo, controles;
  if (est.modo === 'mes') {
    if (!est.mes || !meses.includes(est.mes)) est.mes = meses[0];
    const desdeA = `${est.mes}-01`;
    A = { desde: desdeA, hasta: finDeMes(est.mes) };
    B = { desde: restarAnio(A.desde), hasta: restarAnio(A.hasta) };
    titulo = `${mesLargo(est.mes)} vs ${mesLargo(B.desde.slice(0, 7))}`;
    controles = selector({ etiqueta: 'Mes', opciones: meses.map((x) => ({ id: x, nombre: mesLargo(x) })), valor: est.mes, todos: null, alCambiar: (v) => { est.mes = v; ctx.setFiltros({}); } });
  } else if (est.modo === 'acumulado') {
    if (!est.anio || !anios.includes(est.anio)) est.anio = anios[0];
    // Corte común: el menor de los cortes de ventas y compras dentro del año, para cobertura equivalente.
    const cortes = [m.fechaCorte.ventas, corteC].filter((x) => x && x.startsWith(est.anio));
    const corte = cortes.length ? cortes.sort()[0] : `${est.anio}-12-31`;
    A = { desde: `${est.anio}-01-01`, hasta: corte };
    B = { desde: restarAnio(A.desde), hasta: restarAnio(A.hasta) };
    titulo = `Acumulado ${fecha(A.desde)} – ${fecha(A.hasta)} vs ${fecha(B.desde)} – ${fecha(B.hasta)}`;
    controles = selector({ etiqueta: 'Año', opciones: anios.map((x) => ({ id: x, nombre: x })), valor: est.anio, todos: null, alCambiar: (v) => { est.anio = v; ctx.setFiltros({}); } });
  } else {
    if (!est.a.desde) { est.a = { desde: `${fin.slice(0, 7)}-01`, hasta: fin }; est.b = { desde: restarAnio(est.a.desde), hasta: restarAnio(est.a.hasta) }; }
    A = est.a; B = est.b;
    titulo = `Período A (${fecha(A.desde)} – ${fecha(A.hasta)}) vs período B (${fecha(B.desde)} – ${fecha(B.hasta)})`;
    const campo = (etq, obj, k) => h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, etq),
      h('input', { type: 'date', class: 'campo', value: obj[k], onchange: (e) => { obj[k] = e.target.value; ctx.setFiltros({}); } }));
    controles = h('div', { class: 'filtros-periodo' }, campo('A desde', est.a, 'desde'), campo('A hasta', est.a, 'hasta'), campo('B desde', est.b, 'desde'), campo('B hasta', est.b, 'hasta'));
  }
  if (!A.desde || !A.hasta || !B.desde || !B.hasta || A.desde > A.hasta || B.desde > B.hasta) {
    raiz.appendChild(tarjeta('Períodos', controles, avisoCaja('Revise las fechas: cada período necesita una fecha inicial anterior o igual a la final.', 'error')));
    return;
  }
  comparar(raiz, ctx, A, B, titulo, controles);
}

function comparar(raiz, ctx, A, B, titulo, controles) {
  const { m, f } = ctx;
  const fA = { ...f, anio: '', mes: '', desde: A.desde, hasta: A.hasta };
  const fB = { ...f, anio: '', mes: '', desde: B.desde, hasta: B.hasta };
  const cvA = consultarVentas(m, fA), cvB = consultarVentas(m, fB);
  const vA = cvA.disponible ? metricasVentas(cvA.items) : null, vB = cvB.disponible ? metricasVentas(cvB.items) : null;
  const cA = metricasCompras(consultarCompras(m, fA).items), cB = metricasCompras(consultarCompras(m, fB).items);
  const cob = (iv, r) => estadoCobertura(iv, r.desde, r.hasta);
  const cobV = [cob(m.cobertura.ventas, A), cob(m.cobertura.ventas, B)];
  const ivC = coberturaCompras(m, f.grupo);
  const cobC = [cob(ivC, A), cob(ivC, B)];
  const ext = m.bancos.extractos.filter((e) => (!f.banco || e.banco === f.banco) && (!f.cuenta || e.cuentaId === f.cuenta));
  const sA = saldosAlCierre(ext, A.hasta), sB = saldosAlCierre(ext, B.hasta);

  const nd = (cobs) => cobs.map((x) => x.estado === 'sin');
  const fila = (grupo, metrica, a, b, tipo, cobs, opcV = {}) => {
    const [ndA, ndB] = nd(cobs);
    const va = ndA ? null : a, vb = ndB ? null : b;
    const v = variacion(va, vb, opcV);
    return { grupo, metrica, a: va, b: vb, tipo, abs: v.abs, pct: v.pct, motivo: v.motivo, cobA: TXT_COB[cobs[0].estado], cobB: TXT_COB[cobs[1].estado] };
  };
  const filas = [];
  if (vA && vB) {
    filas.push(fila('Ventas', 'Ventas brutas sin IVA', vA.brutas, vB.brutas, 'moneda', cobV), fila('Ventas', 'Notas crédito', vA.nc, vB.nc, 'moneda', cobV, { magnitud: true }),
      fila('Ventas', 'Ventas netas sin IVA', vA.netas, vB.netas, 'moneda', cobV), fila('Ventas', 'Número de facturas', vA.facturas, vB.facturas, 'numero', cobV),
      fila('Ventas', 'Ticket promedio', vA.ticket, vB.ticket, 'moneda', cobV), fila('Ventas', 'Clientes con ventas', vA.clientes, vB.clientes, 'numero', cobV),
      fila('Ventas', 'Notas crédito / ventas brutas', vA.pctNc, vB.pctNc, 'pct', cobV));
  }
  filas.push(fila('Compras', 'Compras brutas sin IVA', cA.brutas, cB.brutas, 'moneda', cobC), fila('Compras', 'Ajustes de compras', cA.ajustes, cB.ajustes, 'moneda', cobC, { magnitud: true }),
    fila('Compras', 'Compras netas sin IVA', cA.netas, cB.netas, 'moneda', cobC), fila('Compras', 'Documentos de compra', cA.documentos, cB.documentos, 'numero', cobC),
    fila('Compras', 'Proveedores con compras', cA.proveedores, cB.proveedores, 'numero', cobC));
  if (ext.length) {
    // Solo se comparan totales que agrupan las mismas cuentas; de lo contrario la variación mezclaría cuentas nuevas.
    const ids = (s) => s.cuentas.map((c) => c.cuentaId).join('|');
    const mismasCuentas = ids(sA) === ids(sB);
    const v = mismasCuentas ? variacion(sA.total, sB.total) : { abs: null, pct: null };
    filas.push({ grupo: 'Bancos', metrica: 'Saldo consolidado al cierre', a: sA.total, b: sB.total, tipo: 'moneda', abs: v.abs, pct: v.pct,
      motivo: sA.total === null || sB.total === null ? 'Sin saldo consolidable (fechas de corte distintas o sin extractos)'
        : !mismasCuentas ? `Los dos cortes no incluyen las mismas cuentas (A: ${sA.cuentas.length}, B: ${sB.cuentas.length}); no se calcula la variación` : v.motivo,
      cobA: sA.fecha ? `corte ${fecha(sA.fecha)}` : 'no consolidable', cobB: sB.fecha ? `corte ${fecha(sB.fecha)}` : 'no consolidable' });
  }
  const fmt = (tipo) => (v) => (v === null || v === undefined ? 'No disponible' : tipo === 'moneda' ? moneda(v) : tipo === 'pct' ? pct(v) : numero(v));

  const avisos = [];
  if (!cvA.disponible) avisos.push(cvA.motivo);
  if (cobV[0].estado !== cobV[1].estado) avisos.push(`Cobertura de ventas distinta: A ${TXT_COB[cobV[0].estado]} (${cobV[0].cubiertos} de ${cobV[0].total} días), B ${TXT_COB[cobV[1].estado]} (${cobV[1].cubiertos} de ${cobV[1].total} días).`);
  if (cobC[0].estado !== cobC[1].estado) avisos.push(`Cobertura de compras distinta: A ${TXT_COB[cobC[0].estado]} (${cobC[0].cubiertos} de ${cobC[0].total} días), B ${TXT_COB[cobC[1].estado]} (${cobC[1].cubiertos} de ${cobC[1].total} días).`);
  const compSin = comparabilidadSinDetalle(m, A, B, cA, cB, ['período A', 'período B'], f.grupo);
  if (compSin) avisos.push(compSin.texto);
  if (!f.grupo) {
    const dif = difCoberturaGrupos(m, { anio: '', mes: '', desde: A.desde < B.desde ? A.desde : B.desde, hasta: A.hasta > B.hasta ? A.hasta : B.hasta });
    if (dif) avisos.push(`${dif.base} ${dif.hayComun ? `Sin elegir un grupo, las cifras de compras y gastos de esta comparación usan solo el período común (${dif.comun}).` : 'No hay un tramo común en estas fechas, así que las cifras de compras y gastos juntos no están disponibles.'} Para comparar un grupo hasta su último mes cargado, elíjalo en el filtro «Compras o gastos».`);
  }

  const columnas = [
    { id: 'grupo', titulo: 'Módulo' }, { id: 'metrica', titulo: 'Indicador' },
    { id: 'a', titulo: 'Período A', formato: (v, r) => fmt(r.tipo)(v) }, { id: 'b', titulo: 'Período B (comparación)', formato: (v, r) => fmt(r.tipo)(v) },
    { id: 'abs', titulo: 'Variación absoluta', signo: true, formato: (v, r) => (v === null ? '—' : r.tipo === 'pct' ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${numero(Math.abs(v) * 100, 1)} p.p.` : textoVariacion({ abs: v, pct: null, motivo: '' }, fmt(r.tipo)).replace(/ · $/, '')) },
    { id: 'pct', titulo: 'Variación %', signo: (v, r) => (r.tipo === 'pct' ? null : v), formato: (v, r) => (r.tipo === 'pct' ? '—' : v === null ? (r.motivo || '—') : `${v > 0 ? '+' : v < 0 ? '−' : ''}${numero(Math.abs(v) * 100, 1)} %`) },
    { id: 'cobA', titulo: 'Cobertura A' }, { id: 'cobB', titulo: 'Cobertura B' }];
  const colsExcel = [{ id: 'grupo', titulo: 'Módulo' }, { id: 'metrica', titulo: 'Indicador' }, { id: 'a', titulo: 'Período A' }, { id: 'b', titulo: 'Período B' },
    { id: 'abs', titulo: 'Variación absoluta' }, { id: 'pct', titulo: 'Variación % (fracción)' }, { id: 'motivo', titulo: 'Observación' }, { id: 'cobA', titulo: 'Cobertura A' }, { id: 'cobB', titulo: 'Cobertura B' }];

  raiz.appendChild(tarjeta(titulo, opc({ corto: 'Comparación', acciones: h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.descargar({ nombre: 'comparacion', hojas: [{ nombre: 'Comparación', columnas: colsExcel, filas }],
    extra: [['Período A', `${fecha(A.desde)} – ${fecha(A.hasta)}`], ['Período B', `${fecha(B.desde)} – ${fecha(B.hasta)}`]] }) }, 'Descargar Excel') }),
  controles,
  avisos.length ? avisoCaja(avisos.join(' '), 'aviso') : null,
  tabla({ columnas, filas, buscar: false, totales: false, porPagina: 30, leyenda: 'Comparación de períodos' }),
  h('p', { class: 'nota' }, 'Variación = A − B. Variación % = (A − B) ÷ |B|. Si B es cero o no tiene datos, se explica en lugar de mostrar un porcentaje. Las notas crédito y ajustes se comparan por su magnitud.')));

  if (vA && vB) {
    raiz.appendChild(tarjeta('Ventas y compras netas', grafico({ id: 'comparar-ab', ejeX: 'Indicador', titulo: 'Período A vs período B', etiquetas: ['Ventas netas', 'Compras netas'],
      torta: false, motivoTorta: 'La torta no aplica: ventas y compras son indicadores distintos y los dos períodos no son partes de un mismo total. Use «Barras» o «Líneas con puntos».', series: [
      { nombre: 'Período A', datos: [filas.find((x) => x.metrica === 'Ventas netas sin IVA').a, filas.find((x) => x.metrica === 'Compras netas sin IVA').a], color: COLORES.ventas },
      { nombre: 'Período B', datos: [filas.find((x) => x.metrica === 'Ventas netas sin IVA').b, filas.find((x) => x.metrica === 'Compras netas sin IVA').b], color: COLORES.comprasAnt }] })));
  }
}
