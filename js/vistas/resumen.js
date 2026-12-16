// Pantalla principal: resumen ejecutivo.
// Orden (diseño «Claro y compacto»): título y contexto; «Resumen anual» con cinco tarjetas (ventas, compras, gastos,
// bancos y devoluciones / NC) que solo cambian con el año; la barra de filtros; y el «Detalle filtrado» (gráficas,
// principales clientes y proveedores, alertas), que responde a todos los filtros. Las cifras no se repiten en tarjetas.
import { h } from '../util/dom.js';
import { variacion, fecha, monedaCorta, pct } from '../util/formato.js';
import { kpi, tarjeta, opc, vacio, tabla, avisoCaja, zonaTitulo, abrirModal } from '../ui/componentes.js';
import { botonInfo, paginarHijos } from '../ui/pantalla.js';
import { icono } from '../ui/iconos.js';
import { grafico, COLORES, colorCategoria, leyendaCobertura } from '../ui/graficos.js';
import { FILTROS_VACIOS, saldosAlCierre, textoCuentasSinCorte, ranking, mesesDeRango, serieMensual, agrupar, pasaFecha, pasaCliente, textosGrupo, coberturaCompras } from '../modelo/consultas.js';
import { GRUPOS_COMPRA } from '../modelo/config_defecto.js';
import { calcularAlertas, NOTA_ALERTAS } from '../modelo/alertas.js';
import { comparativos, comparativoGrupo, comparabilidadSinDetalle, COLS_VENTAS_DOC, COLS_COMPRAS_ITEM, COLS_EXTRACTOS, etiquetasMes, graficoRanking, filasSegmentos, graficoSegmentos } from './comunes.js';

const AYUDA = {
  ventas: 'Facturas de venta menos notas crédito (que ya vienen en negativo), a base imponible sin IVA.',
  compras: 'Compras de materias primas, material de envase, material de empaque y mercancía para comercializar (según la referencia de cada línea), más sus ajustes (negativos), sin IVA. No es costo de ventas.',
  gastos: 'Servicios y gastos de funcionamiento o apoyo (cuentas PUC 5 y 7, según la referencia de cada línea), por finalidad: administración, producción y ventas; más sus ajustes (negativos), sin IVA.',
  activos: 'Compras de maquinaria y equipo y de otros activos (cuentas PUC 1, según la referencia de cada línea), más sus ajustes (negativos), sin IVA. No es el valor contable de los activos.',
  sin_grupo: 'Líneas cuya categoría no tiene grupo (Compras, Gastos o Activos) en Configuración. No se suman en Compras, Gastos ni Activos.',
  nc: 'Notas crédito de ventas (series configuradas como nota crédito). Ya están incluidas, en negativo, dentro de las ventas netas: se muestran aparte solo como referencia y no se descuentan dos veces.',
  bancos: 'Suma de los saldos finales de las cuentas solo cuando todas tienen la misma fecha de corte. Es un saldo a una fecha: no se suman saldos de meses distintos. No es utilidad ni flujo de caja.',
};

// Saldo bancario al cierre (misma regla que el módulo de bancos): último extracto de cada cuenta con corte en o antes
// de la fecha límite; se suman solo si todas las cuentas tienen la misma fecha de corte.
const motivoSaldo = (m, saldo) => (!m.bancos.extractos.length ? 'No se han cargado extractos bancarios'
  : !saldo.cuentas.length ? 'Sin extractos con corte en o antes del fin del período'
    : `Las cuentas tienen fechas de corte distintas (${saldo.fechas.map(fecha).join(', ')}); no se suman`);

export function render(raiz, ctx) {
  const { m, f } = ctx;
  const anio = f.anio;
  // Resumen anual: solo el año elegido (sin mes, fechas ni dimensiones).
  const fA = { ...FILTROS_VACIOS, anio };
  const cA = m.vacio ? null : comparativos(m, fA);
  const finA = cA?.rv?.hasta;
  const contexto = !anio ? 'Todo el período disponible · Valores en pesos colombianos, sin IVA'
    : finA && finA < `${anio}-12-31` ? `Acumulado ${anio} (datos hasta ${fecha(finA)}) · Valores en pesos colombianos, sin IVA`
      : `Año ${anio} · Valores en pesos colombianos, sin IVA`;
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Resumen ejecutivo'), h('p', { class: 'vista-contexto' }, contexto)));

  if (m.vacio) {
    raiz.appendChild(tarjeta(null, vacio('Aún no hay información publicada.',
      ctx.esGestion ? 'Use «Cargar datos» para incorporar los archivos de ventas, compras y extractos.' : 'La persona responsable de Gestión debe cargar y publicar la información.'),
    ctx.esGestion ? h('button', { type: 'button', class: 'btn btn-pri', onclick: () => ctx.irA('cargar') }, 'Cargar datos') : null));
    return;
  }

  // ---- Resumen anual: cinco tarjetas compactas
  // Las líneas pendientes de grupo no tienen tarjeta propia: se señalan en Calidad y alertas (y en Compras y Gastos).
  const gruposA = ['compras', 'gastos'];
  const kA = Object.fromEntries(gruposA.map((g) => [g, comparativoGrupo(m, fA, g)]));
  const saldoA = saldosAlCierre(m.bancos.extractos, anio ? `${anio}-12-31` : null);
  const kvA = cA.mv;
  const motivoVA = cA.cv.disponible ? null : cA.cv.motivo;
  const periodoTxt = (r) => (r ? `Período: ${fecha(r.desde)} – ${fecha(r.hasta)}` : null);
  const alcance = `Resumen anual: ${anio ? `año ${anio}` : 'todo el período'}; no aplica mes, fechas ni los demás filtros del tablero`;
  const tarjetaGrupo = (g) => {
    const T = textosGrupo(g);
    const k = kA[g];
    const v = k.rc ? k.mc.netas : null;
    // En la ficha: período, ajustes del grupo (devoluciones y notas, ya restados en la cifra) y límites de la comparación.
    const compSin = k.mcAnt && k.cc.items.length ? comparabilidadSinDetalle(m, k.rc, k.pc.anterior, k.mc, k.mcAnt, undefined, g) : null;
    const sub = [periodoTxt(k.rc), k.cc.items.length ? `Incluye ajustes (devoluciones y notas) por ${monedaCorta(k.mc.ajustes)}.` : null,
      k.pc.motivo ? `Comparación: ${k.pc.motivo}.` : null, compSin ? `Comparación: ${compSin.texto}` : null].filter(Boolean).join(' ');
    return kpi({ titulo: g === 'sin_grupo' ? 'Compras sin grupo' : GRUPOS_COMPRA[g], valor: v,
      navegar: () => ctx.irA(ctx.vistaDeGrupo(g)), destino: g === 'sin_grupo' ? 'Compras' : GRUPOS_COMPRA[g], color: g === 'sin_grupo' ? 'neutro' : g, icono: g === 'sin_grupo' ? 'compras' : null,
      motivo: `Sin ${T.nombre} publicados en el período`,
      variacion: v !== null ? variacion(v, k.mcAnt ? k.mcAnt.netas : null) : null, etiquetaComparacion: k.etiqueta,
      sub: sub || null, ayuda: AYUDA[g],
      alClic: k.cc.items.length ? () => ctx.detalle({ titulo: `${T.netas} sin IVA — ${anio ? `año ${anio}` : 'todo el período'}`, formula: `Σ importe sin IVA por referencia + documentos sin detalle + ajustes (negativos), de las líneas del grupo «${GRUPOS_COMPRA[g]}» (según su referencia)`, columnas: COLS_COMPRAS_ITEM, filas: k.cc.items, nombre: `${g}_netos_anual`, filtros: fA, alcance }) : null });
  };
  const tarjetas = [
    kpi({ titulo: 'Ventas', valor: kvA?.netas ?? null, navegar: () => ctx.irA('ventas'), destino: 'Ventas', motivo: motivoVA || 'Sin ventas en el período', color: 'ventas',
      variacion: kvA ? variacion(kvA.netas, cA.mvAnt?.netas ?? null) : null, etiquetaComparacion: cA.etiquetaV,
      sub: [periodoTxt(cA.rv), cA.motivoV ? `Comparación: ${cA.motivoV}.` : null].filter(Boolean).join(' ') || null, ayuda: `Ventas netas sin IVA. ${AYUDA.ventas}`,
      alClic: () => ctx.detalle({ titulo: `Ventas netas sin IVA — ${anio ? `año ${anio}` : 'todo el período'}`, formula: 'Σ base sin IVA de facturas + notas crédito (negativas)', columnas: COLS_VENTAS_DOC, filas: cA.cv.items, nombre: 'ventas_netas_anual', filtros: fA, alcance }) }),
    ...gruposA.map(tarjetaGrupo),
    kpi({ titulo: 'Bancos', valor: saldoA.total, color: 'bancos', navegar: () => ctx.irA('bancos'), destino: 'Bancos', motivo: motivoSaldo(m, saldoA),
      marca: saldoA.total !== null ? `Corte ${fecha(saldoA.fecha)}` : saldoA.cuentas.length ? 'Cortes distintos' : null,
      sub: saldoA.total !== null ? `Saldo al ${fecha(saldoA.fecha)}. ${textoCuentasSinCorte(saldoA) || `${saldoA.cuentas.length} cuenta(s).`}` : null,
      ayuda: AYUDA.bancos,
      alClic: saldoA.cuentas.length ? () => ctx.detalle({ titulo: 'Saldos al cierre por cuenta', formula: `Último extracto de cada cuenta con corte en o antes del ${anio ? `31/12/${anio}` : 'último dato'}`, columnas: COLS_EXTRACTOS, filas: saldoA.cuentas, nombre: 'saldos_cierre_anual', filtros: fA, alcance }) : null }),
    kpi({ titulo: 'Devoluciones / NC', valor: kvA ? kvA.nc : null, navegar: () => ctx.irA('ventas', { seccion: 'nc' }), destino: 'Ventas, en devoluciones y notas crédito', motivo: motivoVA || 'Sin ventas en el período', color: 'nc',
      variacion: kvA ? variacion(kvA.nc, cA.mvAnt?.nc ?? null, { magnitud: true }) : null, etiquetaComparacion: cA.etiquetaV,
      sub: kvA?.pctNc != null ? `${pct(kvA.pctNc)} de las ventas brutas · ${kvA.notas.toLocaleString('es-CO')} documentos` : null, ayuda: AYUDA.nc,
      alClic: () => ctx.detalle({ titulo: `Notas crédito de ventas — ${anio ? `año ${anio}` : 'todo el período'}`, formula: 'Documentos de series configuradas como nota crédito', columnas: COLS_VENTAS_DOC, filas: cA.cv.items.filter((x) => x.tipoDoc === 'nota_credito'), nombre: 'notas_credito_anual', filtros: fA, alcance }) }),
  ];
  // Pantalla única: cada tarjeta abre su sección; la ficha de cada cifra (variación, período, fórmula) y el acceso a los
  // documentos que la componen quedan en el botón ⓘ «Cifras del resumen anual» del encabezado.
  const fichas = () => [
    h('p', { class: 'nota' }, `Resumen anual ${anio || 'de todo el período'}: solo cambia con el año (no con el mes, las fechas ni los demás filtros). Pulse una tarjeta para abrir su sección.`),
    ...tarjetas.map((t) => h('div', { class: 'ficha-resumen' }, t.ficha(),
      t.verDetalle ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: t.verDetalle }, `Ver documentos de ${t.titulo}`) : null))];
  raiz.querySelector(':scope > .vista-cab').appendChild(botonInfo('Cifras del resumen anual', fichas, { etiqueta: 'Fichas de las cifras del resumen anual' }));
  raiz.appendChild(h('section', { class: 'zona-resumen', 'aria-label': `Resumen anual ${anio || 'de todo el período'}` },
    zonaTitulo('Resumen anual', `${anio || 'todo el período'} · solo cambia con el año; pulse una tarjeta para abrir su sección`),
    h('div', { class: 'kpis kpis-resumen' }, tarjetas)));
  // (La barra de filtros se ubica aquí: ver ubicarBarra en main.js.)

  // ---- Detalle filtrado: gráficas, principales clientes y proveedores y alertas, con todos los filtros activos.
  // (Las cifras del período filtrado no se repiten en tarjetas: están en cada módulo y al pulsar las gráficas.)
  const c = comparativos(m, f);
  const TG = textosGrupo(f.grupo);
  // Activos y pendientes de grupo solo cuando hay líneas de ese grupo en el período o en el de comparación.
  const gruposKpi = f.grupo ? [f.grupo] : ['compras', 'gastos', ...['activos', 'sin_grupo'].filter((g) => c.mc.grupos[g] || c.mcAnt?.grupos[g])];
  // Cada grupo con su propia cobertura: si los gastos se cargaron un mes más, su serie llega hasta ese mes.
  const kG = Object.fromEntries(gruposKpi.map((g) => [g, comparativoGrupo(m, f, g)]));

  // ---- Evolución mensual (por defecto en líneas con puntos, como el diseño aprobado)
  const inicio = [c.rv?.desde, c.rc?.desde, ...gruposKpi.map((g) => kG[g].rc?.desde)].filter(Boolean).sort()[0];
  const fin = [c.rv?.hasta, c.rc?.hasta, ...gruposKpi.map((g) => kG[g].rc?.hasta)].filter(Boolean).sort().pop();
  const fila2 = h('div', { class: 'rejilla-2' });
  if (inicio && fin) {
    const meses = mesesDeRango(inicio, fin, f.mes);
    const sv = serieMensual(c.cv.disponible ? c.cv.items : [], meses, c.cv.disponible ? m.cobertura.ventas : []);
    // Una serie por grupo (compras, gastos), cada una con su cobertura: un mes sin datos del grupo no se muestra como cero.
    const COLOR_GRUPO = { compras: COLORES.compras, gastos: COLORES.gastos, activos: COLORES.activos, sin_grupo: COLORES.neutro };
    const sG = Object.fromEntries(gruposKpi.map((g) => [g, serieMensual(kG[g].cc.items, meses, coberturaCompras(m, g))]));
    const seriesGrupo = gruposKpi.map((g) => ({ nombre: textosGrupo(g).netas, grupo: g, color: COLOR_GRUPO[g], datos: sG[g].map((s) => s.valor) }));
    const leyendasG = gruposKpi.map((g) => [g, leyendaCobertura(sG[g])]);
    const notaCompras = leyendasG.every(([, l]) => l === leyendasG[0][1])
      ? leyendasG[0]?.[1] && `${f.grupo ? TG.titulo : 'Compras, gastos y activos'} — ${leyendasG[0][1]}`
      : leyendasG.filter(([, l]) => l).map(([g, l]) => `${textosGrupo(g).titulo} — ${l}`).join(' ');
    const series = [{ nombre: 'Ventas netas', datos: sv.map((s) => s.valor), color: COLORES.ventas }, ...seriesGrupo];
    fila2.appendChild(tarjeta('Evolución mensual', opc({ ranura: 'a' }), grafico({
      id: 'resumen-evolucion', tipoInicial: 'lineas',
      titulo: `${series.map((s) => s.nombre).join(', ').replace(/, ([^,]*)$/, ' y $1')} por mes, sin IVA`, etiquetas: etiquetasMes(meses), series,
      motivoTorta: 'La torta no aplica: ventas, compras, gastos y activos son indicadores distintos, no partes de un mismo total. Use «Barras» o «Líneas con puntos».',
      torta: series.length === 1,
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
    fila2.appendChild(tarjeta('Ventas por línea', opc({ ranura: 'b' }), lin));
  } else {
    const porCanal = [...agrupar(c.cv.items, (x) => x.canal).values()].sort((a, b) => b.valor - a.valor);
    const tot = porCanal.reduce((a, x) => a + x.valor, 0);
    fila2.appendChild(tarjeta('Ventas por línea', opc({ ranura: 'b' }),
      avisoCaja('No disponible: el archivo de ventas cargado no trae producto ni línea. Se activará al cargar las ventas por artículo.', 'info'),
      h('h3', { class: 'subtitulo' }, 'Mientras tanto: ventas netas por canal'),
      grafico({ id: 'resumen-canal', tipoInicial: 'torta', titulo: 'Ventas netas por canal', etiquetas: porCanal.map((x) => x.k), horizontal: true, alto: 60 + porCanal.length * 34, ejeX: 'Canal',
        series: [{ nombre: 'Ventas netas', datos: porCanal.map((x) => x.valor), color: COLORES.ventas }],
        nota: porCanal.map((x) => `${x.k}: ${tot ? pct(x.valor / tot) : '—'}`).join(' · ') })));
  }

  // ---- Participación por segmento comercial (todos los segmentos con ventas, cada uno con su color fijo)
  const filasSeg = c.cv.disponible ? filasSegmentos(m, c.cv.items, null, f.segmento) : [];
  const detSeg = (r) => r.items.length && ctx.detalle({ titulo: `Ventas del segmento ${r.nombre}`, formula: 'Documentos de los clientes del segmento en el período (facturas y notas crédito)',
    columnas: COLS_VENTAS_DOC, filas: r.items, nombre: 'segmento' });
  const grafSeg = graficoSegmentos({ id: 'resumen-segmentos', filas: filasSeg, alClic: detSeg });
  fila2.appendChild(tarjeta('Ventas por segmento', opc({ ranura: 'b',
    acciones: h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('ventas', { seccion: 'segmentos' }) }, 'Ver todos') }),
  grafSeg || vacio(c.cv.disponible ? 'Sin ventas en el período.' : c.cv.motivo)));
  raiz.appendChild(fila2);

  // ---- Principales clientes y proveedores
  // Ranking completo para la gráfica (la torta incluye a los demás); la tabla muestra los 5 principales.
  const rkCTodos = c.cv.disponible ? ranking(c.cv.items, (x) => x.terceroId, (x) => x.tercero) : [];
  const rkPTodos = ranking(c.cc.items, (x) => x.terceroId, (x) => x.tercero);
  const rkC = rkCTodos.slice(0, 5);
  const rkP = rkPTodos.slice(0, 5);
  const detCliente = (r) => ctx.detalle({ titulo: `Documentos de ${r.nombre}`, formula: 'Documentos de venta del cliente en el período', columnas: COLS_VENTAS_DOC, filas: r.items, nombre: 'cliente' });
  const detProveedor = (r) => ctx.detalle({ titulo: `${TG.titulo} — ${r.nombre}`, formula: 'Referencias y documentos de compra o gasto del proveedor en el período', columnas: COLS_COMPRAS_ITEM, filas: r.items, nombre: 'proveedor' });
  const colsRk = (t) => [
    { id: 'pos', titulo: '#', tipo: 'numero', total: false }, { id: 'nombre', titulo: t },
    { id: 'valor', titulo: 'Valor sin IVA', tipo: 'moneda', total: false }, { id: 'part', titulo: 'Participación', tipo: 'pct' }];
  raiz.appendChild(h('div', { class: 'rejilla-2' },
    tarjeta('Principales clientes', opc({ ranura: 'a', acciones: h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('ventas', { seccion: 'clientes' }) }, 'Ver todos') }),
      rkC.length ? [graficoRanking({ id: 'resumen-clientes', titulo: 'Ventas netas de los 5 principales clientes', filas: rkCTodos, top: 5, color: COLORES.ventas, ejeX: 'Cliente', nombreResto: 'Demás clientes', serie: 'Ventas netas', alClic: detCliente }),
        tabla({ columnas: colsRk('Cliente'), filas: rkC, buscar: false, totales: false, porPagina: 5, leyenda: 'Principales clientes',
        alClic: detCliente })]
        : vacio(c.cv.disponible ? 'Sin ventas en el período.' : c.cv.motivo)),
    // «Ver todos» lleva a la sección del grupo; con todos los grupos juntos, a cada una de las tres.
    tarjeta(`Principales proveedores (${TG.nombre})`, opc({ ranura: 'b', corto: 'Principales proveedores', acciones: f.grupo
      ? h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA(ctx.vistaDeGrupo(f.grupo), { seccion: 'proveedores' }) }, 'Ver todos')
      : h('span', null, 'Ver todos en ', h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('compras', { seccion: 'proveedores' }) }, 'Compras'), ' · ',
        h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('gastos', { seccion: 'proveedores' }) }, 'Gastos'), ' · ',
        h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('activos', { seccion: 'proveedores' }) }, 'Activos')) }),
      rkP.length ? [graficoRanking({ id: 'resumen-proveedores', titulo: `${TG.netas} de los 5 principales proveedores`, filas: rkPTodos, top: 5, color: COLORES[f.grupo] || COLORES.compras, ejeX: 'Proveedor', nombreResto: 'Demás proveedores', serie: TG.netas, alClic: detProveedor }),
        tabla({ columnas: colsRk('Proveedor'), filas: rkP, buscar: false, totales: false, porPagina: 5, leyenda: 'Principales proveedores',
        alClic: detProveedor })]
        : vacio('Sin compras en el período.'))));

  // ---- Alertas: aviso breve en el encabezado («n alertas»); al pulsarlo, la lista (por páginas) con la regla de cada
  // una y el acceso a revisarla. Así las alertas no ocupan el espacio de las gráficas.
  const alertas = calcularAlertas(m, f, ctx.config, ctx.calidad());
  const altas = alertas.filter((a) => a.nivel === 'alta').length;
  const abrirAlertas = () => {
    const lista = h('div', { class: 'info-lista' },
      h('p', { class: 'nota' }, NOTA_ALERTAS),
      alertas.length ? h('ul', { class: 'alertas' }, alertas.map((a) => itemAlerta(a, ctx))) : vacio('Ninguna regla de alerta se activa con los filtros actuales.'),
      h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ctx.irA('calidad') }, 'Ver en Calidad y alertas')));
    abrirModal({ titulo: `Alertas relevantes (${alertas.length})`, ancho: 'normal', ajustado: true, contenido: lista });
    requestAnimationFrame(() => paginarHijos(lista));
  };
  raiz.querySelector(':scope > .vista-cab').appendChild(h('button', {
    type: 'button', class: `aviso-breve ${alertas.length ? 'aviso-breve-aviso' : 'aviso-breve-ok'} aviso-alertas`, onclick: abrirAlertas,
    'aria-label': `${alertas.length} alertas relevantes${altas ? `, ${altas} de nivel alto` : ''}. Ver la lista`,
  }, icono('alerta', { clase: 'icono aviso-breve-icono', grosor: 2 }),
  h('span', { class: 'aviso-breve-texto' }, alertas.length ? `${alertas.length} alerta${alertas.length === 1 ? '' : 's'}${altas ? ` · ${altas} alta${altas === 1 ? '' : 's'}` : ''}` : 'Sin alertas')));
}

export function itemAlerta(a, ctx) {
  return h('li', { class: `alerta alerta-${a.nivel}` },
    h('div', { class: 'alerta-cab' }, h('span', { class: 'alerta-grupo' }, a.grupo), h('strong', null, a.titulo), a.valor ? h('span', { class: 'alerta-valor' }, a.valor) : null),
    a.detalle ? h('p', null, a.detalle) : null,
    h('p', { class: 'nota' }, h('strong', null, 'Regla: '), a.regla),
    a.ir ? h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA(a.ir.vista, { filtros: a.ir.filtros, seccion: a.ir.seccion }) }, 'Revisar') : null);
}

function consultarLineas(ctx) {
  const filtradas = ctx.m.ventas.lineas.filter((x) => pasaFecha(x.fecha, ctx.f) && pasaCliente(x, ctx.f));
  const g = [...agrupar(filtradas, (x) => x.linea).values()].sort((a, b) => b.valor - a.valor);
  const total = g.reduce((a, x) => a + x.valor, 0);
  const sin = g.find((x) => x.k === 'Sin línea');
  const cob = ctx.m.cobertura.ventasDetalle;
  const fin = cob.length ? cob[cob.length - 1][1] : null;
  return h('div', null,
    sin && total && sin.valor / total > 0.05 ? avisoCaja(`${pct(sin.valor / total)} de las ventas por artículo no tiene línea: son referencias que no están en el catálogo maestro de productos. ${ctx.esGestion ? 'Puede asignarlas en Configuración → Línea por referencia.' : ''}`, 'aviso') : null,
    g.length ? grafico({ id: 'resumen-lineas', tipoInicial: 'torta', titulo: 'Ventas netas por línea', etiquetas: g.map((x) => x.k), horizontal: true, alto: 60 + g.length * 34, ejeX: 'Línea',
      series: [{ nombre: 'Ventas netas', datos: g.map((x) => x.valor), color: g.map((x, i) => colorCategoria(x.k, i)) }],
      nota: `Fuente: ventas por artículo${fin ? `, con datos hasta ${fecha(fin)}` : ''}. ${g.map((x) => `${x.k}: ${total ? pct(x.valor / total) : '—'}`).join(' · ')}`,
      alClic: (i) => ctx.irA('lineas', { filtros: { linea: g[i].k } }) }) : vacio('Sin ventas por artículo en el período.'));
}

export { monedaCorta };
