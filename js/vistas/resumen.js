// Pantalla principal: resumen ejecutivo.
import { h } from '../util/dom.js';
import { variacion, fecha, monedaCorta, pct } from '../util/formato.js';
import { kpi, tarjeta, opc, vacio, tabla, avisoCaja } from '../ui/componentes.js';
import { grafico, COLORES, colorCategoria, leyendaCobertura } from '../ui/graficos.js';
import { saldosAlCierre, textoCuentasSinCorte, rangoFiltro, ranking, mesesDeRango, serieMensual, agrupar, pasaFecha, textosGrupo, coberturaCompras } from '../modelo/consultas.js';
import { GRUPOS_COMPRA } from '../modelo/config_defecto.js';
import { calcularAlertas, NOTA_ALERTAS } from '../modelo/alertas.js';
import { comparativos, comparativoGrupo, difCoberturaGrupos, comparabilidadSinDetalle, COLS_VENTAS_DOC, COLS_COMPRAS_ITEM, COLS_EXTRACTOS, etiquetasMes, notaCobertura } from './comunes.js';

export function render(raiz, ctx) {
  const { m, f } = ctx;
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Resumen ejecutivo'),
    h('p', { class: 'nota' }, 'Ventas, compras y gastos sin IVA. Compras y gastos se separan por la serie del documento. Pulse una cifra para ver los registros que la componen.')));

  if (m.vacio) {
    raiz.appendChild(tarjeta(null, vacio('Aún no hay información publicada.',
      ctx.esGestion ? 'Use «Cargar datos» para incorporar los archivos de ventas, compras y extractos.' : 'La persona responsable de Gestión debe cargar y publicar la información.'),
    ctx.esGestion ? h('button', { type: 'button', class: 'btn btn-pri', onclick: () => ctx.irA('cargar') }, 'Cargar datos') : null));
    return;
  }

  const c = comparativos(m, f);
  // Misma regla que el módulo de bancos: último extracto de cada cuenta con corte en o antes del fin del período.
  const bancos = m.bancos.extractos.filter((e) => (!f.banco || e.banco === f.banco) && (!f.cuenta || e.cuentaId === f.cuenta));
  const limite = rangoFiltro(f).hasta;
  const saldo = saldosAlCierre(bancos, limite === '9999-12-31' ? null : limite);

  // ---- Indicadores
  const kv = c.mv;
  const motivoNoV = c.cv.disponible ? null : c.cv.motivo;
  const TG = textosGrupo(f.grupo);
  const gruposKpi = f.grupo ? [f.grupo] : ['compras', 'gastos', ...(c.mc.grupos.sin_grupo || c.mcAnt?.grupos.sin_grupo ? ['sin_grupo'] : [])];
  // Cada grupo con su propia cobertura: si los gastos se cargaron un mes más, su indicador llega hasta ese mes.
  const kG = Object.fromEntries(gruposKpi.map((g) => [g, comparativoGrupo(m, f, g)]));
  const AYUDA_GRUPO = {
    compras: 'Compras de inventario: facturas y documentos soporte de las series de compra, más sus ajustes (negativos), sin IVA. No es costo de ventas.',
    gastos: 'Gastos y servicios: facturas y documentos soporte de las series de gastos, más sus ajustes (negativos), sin IVA.',
    sin_grupo: 'Documentos de series sin grupo asignado en Configuración → Series de documentos de compra.',
  };
  // Con el grupo cubierto en el período, sin documentos vale cero (dato disponible); sin cobertura, no hay dato.
  const kpiGrupo = (g) => {
    const T = textosGrupo(g);
    const k = kG[g];
    const its = k.cc.items;
    const v = k.rc ? k.mc.netas : null;
    return kpi({ titulo: `${T.netas} sin IVA`, valor: v, motivo: `Sin ${T.nombre} publicados en el período`, color: g === 'sin_grupo' ? 'neutro' : g,
      variacion: v !== null ? variacion(v, k.mcAnt ? k.mcAnt.netas : null) : null, etiquetaComparacion: k.etiqueta,
      sub: k.rc ? `Período: ${fecha(k.rc.desde)} – ${fecha(k.rc.hasta)}` : null,
      ayuda: AYUDA_GRUPO[g],
      alClic: its.length ? () => ctx.detalle({ titulo: `${T.netas} sin IVA — referencias`, formula: `Σ importe sin IVA por referencia + documentos sin detalle + ajustes (negativos), de las series del grupo «${GRUPOS_COMPRA[g]}»`, columnas: COLS_COMPRAS_ITEM, filas: its, nombre: `${g}_netos` }) : null });
  };
  const grid = h('div', { class: 'kpis' },
    kpi({ titulo: 'Ventas netas sin IVA', valor: kv?.netas ?? null, motivo: motivoNoV, color: 'ventas',
      variacion: kv ? variacion(kv.netas, c.mvAnt?.netas ?? null) : null, etiquetaComparacion: c.etiquetaV,
      sub: c.rv ? `Período: ${fecha(c.rv.desde)} – ${fecha(c.rv.hasta)}` : 'Sin ventas en el período',
      ayuda: 'Facturas de venta menos notas crédito (que ya vienen en negativo), a base imponible sin IVA.',
      alClic: () => ctx.detalle({ titulo: 'Ventas netas sin IVA — documentos', formula: 'Σ base sin IVA de facturas + notas crédito (negativas)', columnas: COLS_VENTAS_DOC, filas: c.cv.items, nombre: 'ventas_netas' }) }),
    // Compras (de inventario) y gastos van por separado, según el grupo de la serie del documento (Configuración).
    ...gruposKpi.map(kpiGrupo),
    kpi({ titulo: 'Devoluciones y notas crédito de ventas', valor: kv ? kv.nc : null, motivo: motivoNoV, color: 'nc',
      variacion: kv ? variacion(kv.nc, c.mvAnt?.nc ?? null, { magnitud: true }) : null, etiquetaComparacion: c.etiquetaV,
      sub: kv?.pctNc != null ? `${pct(kv.pctNc)} de las ventas brutas · ${kv.notas.toLocaleString('es-CO')} documentos` : null,
      ayuda: 'Ya están incluidas (en negativo) dentro de las ventas netas. Se muestran aparte solo como referencia.',
      alClic: () => ctx.detalle({ titulo: 'Notas crédito de ventas', formula: 'Documentos de series configuradas como nota crédito', columnas: COLS_VENTAS_DOC, filas: c.cv.items.filter((x) => x.tipoDoc === 'nota_credito'), nombre: 'notas_credito' }) }),
    kpi({ titulo: TG.ajustes, valor: c.cc.items.length ? c.mc.ajustes : null, motivo: 'Sin compras ni gastos en el período', color: 'ajustes',
      variacion: c.cc.items.length ? variacion(c.mc.ajustes, c.mcAnt?.ajustes ?? null, { magnitud: true }) : null, etiquetaComparacion: c.etiquetaC,
      sub: !f.grupo && c.cc.items.length ? gruposKpi.map((g) => `${GRUPOS_COMPRA[g].split(' (')[0]}: ${monedaCorta(c.mc.grupos[g]?.ajustes ?? 0)}`).join(' · ') : null,
      ayuda: 'Devoluciones, descuentos y notas sobre compras y gastos, identificadas por su serie. Ya restan dentro de las compras y los gastos netos.',
      alClic: () => ctx.detalle({ titulo: TG.ajustes, formula: 'Documentos de series configuradas como ajuste', columnas: COLS_COMPRAS_ITEM, filas: c.cc.items.filter((x) => x.tipoDoc === 'ajuste'), nombre: 'ajustes_compras' }) }),
    kpi({ titulo: 'Saldo bancario al cierre', valor: saldo.total, color: 'bancos',
      motivo: !m.bancos.extractos.length ? 'No se han cargado extractos bancarios' : !saldo.cuentas.length ? 'Sin extractos con corte en o antes del fin del período' : `Las cuentas tienen fechas de corte distintas (${saldo.fechas.map(fecha).join(', ')}); no se suman`,
      sub: saldo.total !== null ? `Corte: ${fecha(saldo.fecha)}. ${textoCuentasSinCorte(saldo) || `${saldo.cuentas.length} cuenta(s).`}` : null,
      ayuda: 'Suma de los saldos finales de las cuentas solo cuando todas tienen la misma fecha de corte. No es utilidad ni flujo de caja.',
      alClic: saldo.cuentas.length ? () => ctx.detalle({ titulo: 'Saldos al cierre por cuenta', formula: 'Último extracto de cada cuenta con corte en o antes del fin del período', columnas: COLS_EXTRACTOS, filas: saldo.cuentas, nombre: 'saldos_cierre' }) : null }));
  raiz.appendChild(grid);
  const compSin = c.mcAnt && c.cc.items.length ? comparabilidadSinDetalle(m, c.rc, c.pc.anterior, c.mc, c.mcAnt, undefined, f.grupo) : null;
  const difGrupos = f.grupo ? null : difCoberturaGrupos(m, f);
  raiz.appendChild(notaCobertura([c.motivoV && `Ventas: ${c.motivoV.toLowerCase()}.`, c.motivoC && `Compras: ${c.motivoC.toLowerCase()}.`,
    compSin && `Compras: ${compSin.texto}`,
    difGrupos && `${difGrupos.texto} Ajustes y principales proveedores usan el período común.`].filter(Boolean).join(' ')));

  // ---- Evolución mensual
  const inicio = [c.rv?.desde, c.rc?.desde, ...gruposKpi.map((g) => kG[g].rc?.desde)].filter(Boolean).sort()[0];
  const fin = [c.rv?.hasta, c.rc?.hasta, ...gruposKpi.map((g) => kG[g].rc?.hasta)].filter(Boolean).sort().pop();
  const fila2 = h('div', { class: 'rejilla-2' });
  if (inicio && fin) {
    const meses = mesesDeRango(inicio, fin, f.mes);
    const sv = serieMensual(c.cv.disponible ? c.cv.items : [], meses, c.cv.disponible ? m.cobertura.ventas : []);
    // Una serie por grupo (compras, gastos), cada una con su cobertura: un mes sin datos del grupo no se muestra como cero.
    const COLOR_GRUPO = { compras: COLORES.compras, gastos: COLORES.gastos, sin_grupo: COLORES.neutro };
    const sG = Object.fromEntries(gruposKpi.map((g) => [g, serieMensual(kG[g].cc.items, meses, coberturaCompras(m, g))]));
    const seriesGrupo = gruposKpi.map((g) => ({ nombre: textosGrupo(g).netas, grupo: g, color: COLOR_GRUPO[g], datos: sG[g].map((s) => s.valor) }));
    const leyendasG = gruposKpi.map((g) => [g, leyendaCobertura(sG[g])]);
    const notaCompras = leyendasG.every(([, l]) => l === leyendasG[0][1])
      ? leyendasG[0]?.[1] && `${f.grupo ? TG.titulo : 'Compras y gastos'} — ${leyendasG[0][1]}`
      : leyendasG.filter(([, l]) => l).map(([g, l]) => `${textosGrupo(g).titulo} — ${l}`).join(' ');
    const series = [{ nombre: 'Ventas netas', datos: sv.map((s) => s.valor), color: COLORES.ventas }, ...seriesGrupo];
    fila2.appendChild(tarjeta(f.grupo ? `Evolución mensual de ventas y ${TG.nombre}` : 'Evolución mensual de ventas, compras y gastos', grafico({
      titulo: `${series.map((s) => s.nombre).join(', ').replace(/, ([^,]*)$/, ' y $1')} por mes, sin IVA`, etiquetas: etiquetasMes(meses), series,
      alClic: (i, ds) => {
        const s = ds === null || ds === undefined ? null : series[ds];
        // Un segmento de compras o de gastos abre su sección (Compras o Gastos) en ese mes.
        ctx.irA(s?.grupo ? ctx.vistaDeGrupo(s.grupo) : 'ventas', { filtros: { anio: meses[i].slice(0, 4), mes: meses[i].slice(5) } });
      },
      nota: [leyendaCobertura(sv) && `Ventas — ${leyendaCobertura(sv)}`, notaCompras].filter(Boolean).join(' ') || null,
    })));
  }

  // ---- Participación por línea / canal
  if (m.ventas.tieneDetalle && c.cv.disponible) {
    const lin = consultarLineas(ctx);
    fila2.appendChild(tarjeta('Participación de ventas por línea', lin));
  } else {
    const porCanal = [...agrupar(c.cv.items, (x) => x.canal).values()].sort((a, b) => b.valor - a.valor);
    const tot = porCanal.reduce((a, x) => a + x.valor, 0);
    fila2.appendChild(tarjeta('Participación de ventas por línea',
      avisoCaja('No disponible: el archivo de ventas cargado no trae producto ni línea. Se activará al cargar las ventas por artículo.', 'info'),
      h('h3', { class: 'subtitulo' }, 'Mientras tanto: ventas netas por canal'),
      grafico({ titulo: 'Ventas netas por canal', etiquetas: porCanal.map((x) => x.k), horizontal: true, alto: 60 + porCanal.length * 34,
        series: [{ nombre: 'Ventas netas', datos: porCanal.map((x) => x.valor), color: COLORES.ventas }],
        nota: porCanal.map((x) => `${x.k}: ${tot ? pct(x.valor / tot) : '—'}`).join(' · ') })));
  }
  raiz.appendChild(fila2);

  // ---- Principales clientes y proveedores
  const rkC = c.cv.disponible ? ranking(c.cv.items, (x) => x.terceroId, (x) => x.tercero).slice(0, 5) : [];
  const rkP = ranking(c.cc.items, (x) => x.terceroId, (x) => x.tercero).slice(0, 5);
  const colsRk = (t) => [
    { id: 'pos', titulo: '#', tipo: 'numero', total: false }, { id: 'nombre', titulo: t },
    { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda', total: false }, { id: 'part', titulo: 'Participación', tipo: 'pct' }];
  raiz.appendChild(h('div', { class: 'rejilla-2' },
    tarjeta('Principales clientes', opc({ acciones: h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('ventas', { seccion: 'clientes' }) }, 'Ver todos') }),
      rkC.length ? tabla({ columnas: colsRk('Cliente'), filas: rkC, buscar: false, totales: false, porPagina: 5, leyenda: 'Principales clientes',
        alClic: (r) => ctx.detalle({ titulo: `Documentos de ${r.nombre}`, formula: 'Documentos de venta del cliente en el período', columnas: COLS_VENTAS_DOC, filas: r.items, nombre: 'cliente' }) })
        : vacio(c.cv.disponible ? 'Sin ventas en el período.' : c.cv.motivo)),
    // «Ver todos» lleva a la sección del grupo; con compras y gastos juntos, a cada una de las dos.
    tarjeta(`Principales proveedores (${TG.nombre})`, opc({ acciones: f.grupo
      ? h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA(ctx.vistaDeGrupo(f.grupo), { seccion: 'proveedores' }) }, 'Ver todos')
      : h('span', null, 'Ver todos en ', h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('compras', { seccion: 'proveedores' }) }, 'Compras'), ' · ',
        h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('gastos', { seccion: 'proveedores' }) }, 'Gastos')) }),
      rkP.length ? tabla({ columnas: colsRk('Proveedor'), filas: rkP, buscar: false, totales: false, porPagina: 5, leyenda: 'Principales proveedores',
        alClic: (r) => ctx.detalle({ titulo: `${TG.titulo} — ${r.nombre}`, formula: 'Referencias y documentos de compra o gasto del proveedor en el período', columnas: COLS_COMPRAS_ITEM, filas: r.items, nombre: 'proveedor' }) })
        : vacio('Sin compras en el período.'))));

  // ---- Alertas
  const alertas = calcularAlertas(m, f, ctx.config, ctx.calidad());
  raiz.appendChild(tarjeta('Alertas relevantes', opc({ nota: NOTA_ALERTAS, acciones: h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('calidad') }, `Ver todas (${alertas.length})`) }),
    alertas.length ? h('ul', { class: 'alertas' }, alertas.slice(0, 6).map((a) => itemAlerta(a, ctx))) : vacio('Ninguna regla de alerta se activa con los filtros actuales.')));
}

export function itemAlerta(a, ctx) {
  return h('li', { class: `alerta alerta-${a.nivel}` },
    h('div', { class: 'alerta-cab' }, h('span', { class: 'alerta-grupo' }, a.grupo), h('strong', null, a.titulo), a.valor ? h('span', { class: 'alerta-valor' }, a.valor) : null),
    a.detalle ? h('p', null, a.detalle) : null,
    h('p', { class: 'nota' }, h('strong', null, 'Regla: '), a.regla),
    a.ir ? h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA(a.ir.vista, { filtros: a.ir.filtros, seccion: a.ir.seccion }) }, 'Revisar') : null);
}

function consultarLineas(ctx) {
  const filtradas = ctx.m.ventas.lineas.filter((x) => pasaFecha(x.fecha, ctx.f) && (!ctx.f.cliente || x.terceroId === ctx.f.cliente));
  const g = [...agrupar(filtradas, (x) => x.linea).values()].sort((a, b) => b.valor - a.valor);
  const total = g.reduce((a, x) => a + x.valor, 0);
  const sin = g.find((x) => x.k === 'Sin línea');
  const cob = ctx.m.cobertura.ventasDetalle;
  const fin = cob.length ? cob[cob.length - 1][1] : null;
  return h('div', null,
    sin && total && sin.valor / total > 0.05 ? avisoCaja(`${pct(sin.valor / total)} de las ventas por artículo no tiene línea: son referencias que no están en el catálogo maestro de productos. ${ctx.esGestion ? 'Puede asignarlas en Configuración → Línea por referencia.' : ''}`, 'aviso') : null,
    g.length ? grafico({ titulo: 'Ventas netas por línea', etiquetas: g.map((x) => x.k), horizontal: true, alto: 60 + g.length * 34,
      series: [{ nombre: 'Ventas netas', datos: g.map((x) => x.valor), color: g.map((x, i) => colorCategoria(x.k, i)) }],
      nota: `Fuente: ventas por artículo${fin ? `, con datos hasta ${fecha(fin)}` : ''}. ${g.map((x) => `${x.k}: ${total ? pct(x.valor / total) : '—'}`).join(' · ')}`,
      alClic: (i) => ctx.irA('lineas', { filtros: { linea: g[i].k } }) }) : vacio('Sin ventas por artículo en el período.'));
}

export { monedaCorta };
