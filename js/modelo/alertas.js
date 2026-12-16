// Alertas basadas en reglas con umbrales configurables. Son señales para revisar,
// no conclusiones sobre causas ni hechos empresariales confirmados.
import { consultarVentas, consultarCompras, metricasVentas, ranking, concentracion, rangoEfectivo, mesesDeRango, serieMensual, restarAnio } from './consultas.js';
import { pct, mesLargo, monedaCorta } from '../util/formato.js';

export const NOTA_ALERTAS = 'Cada alerta es una señal calculada con una regla y un umbral configurables. No establece causas ni confirma hechos del negocio.';

export function calcularAlertas(m, f, config, calidad) {
  const u = config.umbrales || {};
  const out = [];
  const cv = consultarVentas(m, f);

  // Ventas mensuales netas y notas crédito del período, con el mismo mes del año anterior.
  const rv = rangoEfectivo(f, m.cobertura.ventas);
  if (cv.disponible && rv) {
    const meses = mesesDeRango(rv.desde, rv.hasta, f.mes);
    const todas = consultarVentas(m, { ...f, anio: '', mes: '', desde: '', hasta: '' }).items;
    const serie = serieMensual(todas, mesesDeRango(restarAnio(rv.desde), rv.hasta), m.cobertura.ventas);
    const porMes = new Map(serie.map((s) => [s.ym, s]));
    const metMes = new Map();
    for (const x of todas) { if (!metMes.has(x.ym)) metMes.set(x.ym, []); metMes.get(x.ym).push(x); }
    const met = (ym) => metricasVentas(metMes.get(ym) || []);

    for (const ym of meses) {
      const act = porMes.get(ym);
      if (!act || act.cobertura !== 'completo') continue;
      const [y, mo] = ym.split('-');
      const prevYm = `${+y - 1}-${mo}`;
      const prev = porMes.get(prevYm);
      let base = null, regla = '';
      if (prev && prev.cobertura === 'completo') {
        base = prev.valor; regla = `Ventas netas del mes frente al mismo mes del año anterior; alerta si caen más de ${u.caida_ventas_pct} %.`;
      } else {
        const ant = [];
        let [yy, mm] = [+y, +mo];
        for (let i = 0; i < 3; i++) { mm--; if (!mm) { mm = 12; yy--; } const k = `${yy}-${String(mm).padStart(2, '0')}`; const s = porMes.get(k); if (s && s.cobertura === 'completo') ant.push(s.valor); }
        if (ant.length === 3) { base = ant.reduce((a, b) => a + b, 0) / 3; regla = `Sin el mismo mes del año anterior: ventas netas del mes frente al promedio de los 3 meses previos; alerta si caen más de ${u.caida_ventas_pct} %.`; }
      }
      if (base && base > 0) {
        const caida = (base - act.valor) / base;
        if (caida * 100 > u.caida_ventas_pct) {
          out.push({ nivel: 'alta', grupo: 'Ventas', titulo: `Caída de ventas en ${mesLargo(ym)}`, valor: `−${pct(caida)}`,
            detalle: `Ventas netas de ${monedaCorta(act.valor)} frente a una base de ${monedaCorta(base)}.`, regla, ir: { vista: 'ventas', filtros: { anio: y, mes: mo } } });
        }
      }

      // Devoluciones y notas crédito
      const mt = met(ym);
      if (mt.pctNc !== null && mt.pctNc * 100 > u.devoluciones_pct) {
        out.push({ nivel: 'media', grupo: 'Devoluciones', titulo: `Notas crédito altas en ${mesLargo(ym)}`, valor: pct(mt.pctNc),
          detalle: `Notas crédito por ${monedaCorta(Math.abs(mt.nc))} sobre ventas brutas de ${monedaCorta(mt.brutas)}.`,
          regla: `Notas crédito ÷ ventas brutas del mes; alerta si supera ${u.devoluciones_pct} %.`, ir: { vista: 'ventas', filtros: { anio: y, mes: mo }, seccion: 'nc' } });
      }
      const ants = [];
      let [yy, mm] = [+y, +mo];
      for (let i = 0; i < 3; i++) { mm--; if (!mm) { mm = 12; yy--; } const k = `${yy}-${String(mm).padStart(2, '0')}`; const s = porMes.get(k); if (s && s.cobertura === 'completo') { const p = met(k).pctNc; if (p !== null) ants.push(p); } }
      if (ants.length === 3 && mt.pctNc !== null) {
        const prom = ants.reduce((a, b) => a + b, 0) / 3;
        if ((mt.pctNc - prom) * 100 > u.aumento_devoluciones_pp) {
          out.push({ nivel: 'media', grupo: 'Devoluciones', titulo: `Aumento de notas crédito en ${mesLargo(ym)}`, valor: `+${((mt.pctNc - prom) * 100).toFixed(1).replace('.', ',')} p.p.`,
            detalle: `${pct(mt.pctNc)} del mes frente a ${pct(prom)} de promedio en los 3 meses previos.`,
            regla: `Variación del porcentaje de notas crédito frente al promedio de los 3 meses anteriores; alerta si sube más de ${u.aumento_devoluciones_pp} puntos porcentuales.`,
            ir: { vista: 'ventas', filtros: { anio: y, mes: mo }, seccion: 'nc' } });
        }
      }
    }

    // Concentración de clientes (no aplica si hay un cliente filtrado)
    if (!f.cliente) {
      const rk = ranking(cv.items, (x) => x.terceroId, (x) => x.tercero);
      const c = concentracion(rk);
      if (c.top1 !== null && c.top1 * 100 > u.concentracion_cliente_top1_pct) {
        out.push({ nivel: 'media', grupo: 'Concentración', titulo: 'Concentración en el principal cliente', valor: pct(c.top1),
          detalle: `${rk[0].nombre} representa ${pct(c.top1)} de las ventas netas del período.`,
          regla: `Participación del primer cliente en ventas netas; alerta si supera ${u.concentracion_cliente_top1_pct} %.`, ir: { vista: 'ventas', seccion: 'clientes' } });
      }
      if (c.top5 !== null && c.top5 * 100 > u.concentracion_cliente_top5_pct) {
        out.push({ nivel: 'media', grupo: 'Concentración', titulo: 'Concentración en los 5 principales clientes', valor: pct(c.top5),
          detalle: 'Los 5 principales clientes concentran esa proporción de las ventas netas del período.',
          regla: `Participación de los 5 primeros clientes; alerta si supera ${u.concentracion_cliente_top5_pct} %.`, ir: { vista: 'ventas', seccion: 'clientes' } });
      }
    }
  }

  // Concentración de proveedores
  if (!f.proveedor) {
    const cc = consultarCompras(m, f);
    const rk = ranking(cc.items, (x) => x.terceroId, (x) => x.tercero);
    const c = concentracion(rk);
    if (c.top5 !== null && c.top5 * 100 > u.concentracion_proveedor_top5_pct) {
      // «Revisar» abre la sección (Compras, Gastos o Activos) del grupo elegido o, sin grupo, la del grupo con más valor del primer proveedor.
      const porGrupo = {};
      for (const x of rk[0].items || []) porGrupo[x.grupo] = (porGrupo[x.grupo] || 0) + x.valor;
      const g = f.grupo || Object.entries(porGrupo).sort((a, b) => b[1] - a[1])[0]?.[0];
      out.push({ nivel: 'media', grupo: 'Concentración', titulo: 'Concentración en los 5 principales proveedores', valor: pct(c.top5),
        detalle: `Los 5 principales proveedores concentran esa proporción de las compras netas del período (primero: ${rk[0].nombre}).`,
        regla: `Participación de los 5 primeros proveedores en compras netas; alerta si supera ${u.concentracion_proveedor_top5_pct} %.`, ir: { vista: ['gastos', 'activos'].includes(g) ? g : 'compras', seccion: 'proveedores' } });
    }
  }

  // Datos incompletos o inconsistentes
  for (const q of calidad || []) {
    if (q.nivel === 'advertencia' && q.n > 0) {
      out.push({ nivel: 'info', grupo: 'Datos', titulo: q.titulo, valor: `${q.n.toLocaleString('es-CO')} caso(s)`, detalle: q.descripcion || '', regla: q.regla, ir: { vista: 'calidad', seccion: q.id } });
    }
  }
  const orden = { alta: 0, media: 1, info: 2 };
  return out.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}
