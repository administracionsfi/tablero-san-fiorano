// Módulo de bancos: saldos de los extractos (no movimientos).
import { h } from '../util/dom.js';
import { fecha, moneda } from '../util/formato.js';
import { kpi, tarjeta, opc, vacio, tabla, avisoCaja } from '../ui/componentes.js';
import { grafico, COLORES } from '../ui/graficos.js';
import { consultarBancos, saldosAlCierre, textoCuentasSinCorte, continuidadBancaria, rangoFiltro } from '../modelo/consultas.js';
import { COLS_EXTRACTOS } from './comunes.js';

export function render(raiz, ctx) {
  const { m, f, config } = ctx;
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Bancos'),
    h('p', { class: 'nota' }, 'Saldos tomados de los extractos en PDF. La variación entre saldo inicial y final no es utilidad, ingreso, egreso ni flujo operativo. Los saldos de cierre de meses distintos no se suman. El detalle de movimientos queda fuera del alcance inicial.')));

  if (!m.bancos.extractos.length) {
    raiz.appendChild(vacio('Aún no se han cargado extractos bancarios.', ctx.esGestion ? 'Cárguelos en «Cargar datos» → Extracto bancario (PDF).' : 'La persona responsable de Gestión debe cargarlos.'));
    if (ctx.esGestion) raiz.appendChild(h('p', null, h('button', { type: 'button', class: 'btn btn-pri', onclick: () => ctx.irA('cargar') }, 'Cargar extractos')));
    return;
  }

  const ext = consultarBancos(m, f);
  const limite = rangoFiltro(f).hasta;
  const todos = m.bancos.extractos.filter((e) => (!f.banco || e.banco === f.banco) && (!f.cuenta || e.cuentaId === f.cuenta));
  const cierre = saldosAlCierre(todos, limite === '9999-12-31' ? null : limite);

  // ---- Saldo al cierre
  raiz.appendChild(h('div', { class: 'kpis' },
    kpi({ titulo: cierre.mismaFecha ? `Saldo consolidado al ${fecha(cierre.fecha)}` : 'Saldo consolidado', valor: cierre.total, color: 'bancos',
      motivo: cierre.cuentas.length ? `No se consolida: las cuentas tienen cortes en fechas distintas (${cierre.fechas.map(fecha).join(', ')}).` : 'Sin extractos hasta la fecha seleccionada',
      sub: cierre.total !== null ? textoCuentasSinCorte(cierre) : null,
      ayuda: 'Suma del último saldo final de cada cuenta, solo cuando todas tienen la misma fecha de corte.',
      alClic: () => ctx.detalle({ titulo: 'Saldos al cierre por cuenta', formula: 'Último extracto de cada cuenta con corte en o antes del fin del período', columnas: COLS_EXTRACTOS, filas: cierre.cuentas, nombre: 'saldos_cierre' }) }),
    kpi({ titulo: 'Cuentas con extracto', valor: cierre.cuentas.length, tipo: 'numero', icono: 'bancos' }),
    kpi({ titulo: 'Extractos en el período', valor: ext.length, tipo: 'numero', icono: 'historial' })));

  raiz.appendChild(tarjeta('Saldo al cierre por cuenta', opc({ id: 'sec-cierre', nota: 'Último saldo final disponible de cada cuenta con corte en o antes del fin del período seleccionado. Se muestra la fecha de corte de cada saldo.' }),
    cierre.cuentas.length ? grafico({ id: 'bancos-cierre', titulo: 'Saldo final por cuenta', ejeX: 'Cuenta', horizontal: true, alto: Math.min(260, 70 + cierre.cuentas.length * 26),
      etiquetas: cierre.cuentas.map((x) => (cierre.mismaFecha ? x.cuentaId : `${x.cuentaId} · ${fecha(x.hasta)}`)),
      series: [{ nombre: 'Saldo final', datos: cierre.cuentas.map((x) => x.saldoFinal), color: cierre.cuentas.map((x, i) => COLORES.bancosSerie[i % COLORES.bancosSerie.length]) }],
      torta: cierre.mismaFecha, motivoTorta: `La torta no aplica: las cuentas tienen cortes en fechas distintas (${cierre.fechas.map(fecha).join(', ')}) y esos saldos no se suman.`,
      alClic: (i) => ctx.registro(cierre.cuentas[i]) }) : null,
    tabla({ buscar: false, columnas: COLS_EXTRACTOS, filas: cierre.cuentas, totales: false, alClic: (x) => ctx.registro(x), leyenda: 'Saldo al cierre por cuenta' })));

  // ---- Evolución por cuenta
  const cuentas = [...new Set(ext.map((e) => e.cuentaId))].sort();
  const cortes = [...new Set(ext.map((e) => e.hasta))].sort();
  if (cortes.length) {
    const series = cuentas.map((cId, i) => ({
      nombre: cId, color: COLORES.bancosSerie[i % COLORES.bancosSerie.length], tipo: 'line',
      datos: cortes.map((d) => ext.find((e) => e.cuentaId === cId && e.hasta === d)?.saldoFinal ?? null),
    }));
    raiz.appendChild(tarjeta('Evolución de saldos de cierre', grafico({ id: 'bancos-evolucion', titulo: 'Saldo final por fecha de corte y cuenta', etiquetas: cortes.map(fecha), series, ejeX: 'Fecha de corte',
      torta: false, motivoTorta: 'La torta no aplica: son saldos de cuentas en fechas de corte distintas, que no se suman entre sí. Use «Líneas con puntos» o «Barras».',
      nota: 'Cada punto es el saldo final de un extracto en su fecha de corte. Los períodos sin extracto se dejan vacíos (no se completan con cero).' })));
  }

  // ---- Extractos
  raiz.appendChild(tarjeta('Extractos cargados', opc({ id: 'sec-extractos', acciones: h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.descargar({ nombre: 'extractos', hojas: [{ nombre: 'Extractos', columnas: COLS_EXTRACTOS, filas: ext }] }) }, 'Descargar Excel') }),
    tabla({ columnas: COLS_EXTRACTOS, filas: ext, totales: false, ordenInicial: { id: 'hasta', dir: 'desc' }, alClic: (x) => ctx.registro(x), leyenda: 'Extractos cargados' })));

  // ---- Comparación entre períodos por cuenta
  const filasComp = cuentas.map((cId) => {
    const l = ext.filter((e) => e.cuentaId === cId).sort((a, b) => a.hasta.localeCompare(b.hasta));
    const pri = l[0], ult = l[l.length - 1];
    return { cuenta: cId, desde: pri.desde, saldoInicial: pri.saldoInicial, hasta: ult.hasta, saldoFinal: ult.saldoFinal, variacion: ult.saldoFinal - pri.saldoInicial, extractos: l.length };
  });
  raiz.appendChild(tarjeta('Variación del saldo por cuenta en el período', opc({ nota: 'Saldo inicial del primer extracto y saldo final del último extracto de cada cuenta dentro del período. Es una diferencia de saldos, no un resultado.' }),
    filasComp.length ? grafico({ id: 'bancos-variacion', titulo: 'Variación del saldo por cuenta (saldo final − saldo inicial)', ejeX: 'Cuenta', horizontal: true, alto: Math.min(260, 70 + filasComp.length * 26),
      etiquetas: filasComp.map((x) => x.cuenta), series: [{ nombre: 'Variación del saldo', datos: filasComp.map((x) => x.variacion), color: filasComp.map((x) => (x.variacion < 0 ? COLORES.nc : COLORES.bancos)) }],
      torta: false, motivoTorta: 'La torta no aplica: una variación de saldo no es parte de un total (puede ser positiva o negativa y cada cuenta tiene su propio período). Use «Barras» o «Líneas con puntos».' }) : null,
    tabla({ buscar: false, totales: false, columnas: [{ id: 'cuenta', titulo: 'Cuenta' }, { id: 'desde', titulo: 'Desde', tipo: 'fecha' }, { id: 'saldoInicial', titulo: 'Saldo inicial', tipo: 'moneda' },
      { id: 'hasta', titulo: 'Hasta', tipo: 'fecha' }, { id: 'saldoFinal', titulo: 'Saldo final', tipo: 'moneda' }, { id: 'variacion', titulo: 'Variación', tipo: 'moneda', signo: true }, { id: 'extractos', titulo: 'Extractos', tipo: 'numero' }],
    filas: filasComp })));

  // ---- Continuidad
  const cont = continuidadBancaria(todos, config.umbrales.tolerancia_saldos);
  raiz.appendChild(tarjeta('Continuidad entre extractos', opc({ id: 'sec-continuidad', nota: `Se compara el saldo final de cada extracto con el saldo inicial del siguiente de la misma cuenta (tolerancia ${moneda(config.umbrales.tolerancia_saldos)}) y se buscan períodos faltantes o superpuestos.` }),
    cont.length ? tabla({ buscar: false, totales: false, columnas: [{ id: 'cuenta', titulo: 'Cuenta' }, { id: 'texto', titulo: 'Hallazgo' },
      { id: 'a', titulo: 'Extracto anterior', valor: (x) => `${fecha(x.anterior.desde)} – ${fecha(x.anterior.hasta)} · final ${moneda(x.anterior.saldoFinal)}` },
      { id: 'b', titulo: 'Extracto siguiente', valor: (x) => `${fecha(x.siguiente.desde)} – ${fecha(x.siguiente.hasta)} · inicial ${moneda(x.siguiente.saldoInicial)}` },
      { id: 'diferencia', titulo: 'Diferencia', tipo: 'moneda' }], filas: cont }) : avisoCaja('Sin diferencias ni períodos faltantes entre extractos consecutivos.', 'ok')));

  if (f.cliente || f.segmento || f.proveedor || f.vendedor || f.linea || f.producto || f.categoria) {
    raiz.appendChild(avisoCaja('Los filtros de cliente, segmento comercial, proveedor, vendedor, línea, producto o categoría no alteran los saldos bancarios: no existe una relación documentada entre ellos.', 'info'));
  }
}
