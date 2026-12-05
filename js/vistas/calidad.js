// Calidad de datos y alertas con umbrales configurables.
import { h, aviso } from '../util/dom.js';
import { monedaCorta } from '../util/formato.js';
import { tarjeta, opc, tabla, avisoCaja } from '../ui/componentes.js';
import { calcularAlertas, NOTA_ALERTAS } from '../modelo/alertas.js';
import { itemAlerta } from './resumen.js';
import { COLS_VENTAS_DOC, COLS_VENTAS_LINEA, COLS_COMPRAS_ITEM, COLS_COMPRAS_DOC, COLS_INVENTARIO } from './comunes.js';

const UMBRALES = [
  ['caida_ventas_pct', 'Caída de ventas mensual (%)', 'Alerta si las ventas netas del mes caen más que este porcentaje frente al mismo mes del año anterior (o al promedio de 3 meses).'],
  ['concentracion_cliente_top1_pct', 'Concentración: principal cliente (%)', 'Alerta si el primer cliente supera este porcentaje de las ventas netas.'],
  ['concentracion_cliente_top5_pct', 'Concentración: 5 principales clientes (%)', 'Alerta si los 5 primeros clientes superan este porcentaje.'],
  ['concentracion_proveedor_top5_pct', 'Concentración: 5 principales proveedores (%)', 'Alerta si los 5 primeros proveedores superan este porcentaje de las compras netas.'],
  ['devoluciones_pct', 'Notas crédito sobre ventas brutas (%)', 'Alerta si las notas crédito del mes superan este porcentaje de las ventas brutas.'],
  ['aumento_devoluciones_pp', 'Aumento de notas crédito (puntos porcentuales)', 'Alerta si el porcentaje de notas crédito sube más que estos puntos frente al promedio de 3 meses.'],
  ['tolerancia_saldos', 'Tolerancia de continuidad bancaria ($)', 'Diferencia máxima aceptada entre el saldo final de un extracto y el inicial del siguiente.'],
];

const NIVEL = { ok: 'Correcto', info: 'Informativo', advertencia: 'Revisar' };

function columnasDe(q) {
  if (!q.filas.length) return [];
  if (q.columnasPropias) {
    const ej = q.filas[0];
    return Object.keys(ej).filter((k) => !['anterior', 'siguiente', 'terceroId', 'cob'].includes(k) && typeof ej[k] !== 'object')
      .map((k) => ({ id: k, titulo: k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), tipo: /diferencia|total|suma|excluidas|monto/.test(k) ? 'moneda' : typeof ej[k] === 'number' ? 'numero' : undefined, total: false }));
  }
  const x = q.filas[0];
  if (x.banco) return null;
  if (x.existencia !== undefined && x.corte !== undefined) return COLS_INVENTARIO;
  if (x.referencia !== undefined && x.categoria !== undefined) return COLS_COMPRAS_ITEM;
  if (x.vendedor !== undefined) return COLS_VENTAS_LINEA;
  if (x.baseDoc !== undefined || x.nLineas !== undefined) return COLS_COMPRAS_DOC;
  return COLS_VENTAS_DOC;
}

export function render(raiz, ctx) {
  const { m, f, config } = ctx;
  const calidad = ctx.calidad();
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Calidad de datos y alertas')));

  // ---- Alertas
  const alertas = calcularAlertas(m, f, config, calidad);
  raiz.appendChild(tarjeta(`Alertas (${alertas.length})`, opc({ id: 'sec-alertas', nota: `${NOTA_ALERTAS} Se calculan sobre el período y los filtros activos.` }),
    alertas.length ? h('ul', { class: 'lista-alertas' }, alertas.map((a) => itemAlerta(a, ctx))) : avisoCaja('Ninguna regla de alerta se activa con los filtros actuales.', 'ok')));

  // ---- Validaciones
  const resumen = h('div', { class: 'mini-kpis' },
    ...['advertencia', 'info', 'ok'].map((n) => h('div', null, h('span', null, NIVEL[n]), h('strong', null, String(calidad.filter((q) => q.nivel === n).length)))));
  const lista = h('div', { class: 'lista-calidad' }, calidad.map((q) => {
    const cols = columnasDe(q);
    return h('section', { class: `calidad-item calidad-${q.nivel}`, id: `sec-${q.id}` },
      h('div', { class: 'calidad-cab' }, h('span', { class: `insignia insignia-${q.nivel}` }, NIVEL[q.nivel] || q.nivel), h('strong', null, q.titulo),
        q.n ? h('span', { class: 'calidad-n' }, `${q.n.toLocaleString('es-CO')} caso(s)${typeof q.monto === 'number' && q.monto ? ` · ${monedaCorta(q.monto)}` : ''}`) : null),
      q.descripcion ? h('p', null, q.descripcion) : null,
      h('p', { class: 'nota' }, h('strong', null, 'Regla: '), q.regla),
      q.filas.length && cols ? h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.detalle({ titulo: q.titulo, formula: q.regla, columnas: cols, filas: q.filas, nombre: `calidad_${q.id}`,
        alClic: q.columnasPropias ? () => {} : null }) }, `Ver ${q.filas.length.toLocaleString('es-CO')} registro(s)`) : null,
      q.filas.length && cols === null ? h('button', { type: 'button', class: 'btn-enlace', onclick: () => ctx.irA('bancos', { seccion: 'continuidad' }) }, 'Ver en Bancos') : null);
  }));
  raiz.appendChild(tarjeta('Validaciones de la información publicada', opc({ id: 'sec-validaciones', nota: 'Se revisa toda la información publicada (no depende de los filtros). Los hallazgos no modifican los datos: indican qué revisar o corregir.' }), resumen, lista));

  // ---- Umbrales
  const campos = UMBRALES.map(([k, etq, ayuda]) => {
    const input = h('input', { type: 'number', class: 'campo', step: 'any', min: '0', value: config.umbrales[k], disabled: !ctx.esGestion, 'aria-describedby': `ay-${k}` });
    return { k, input, el: h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, etq), input, h('small', { id: `ay-${k}`, class: 'nota' }, ayuda)) };
  });
  const guardar = ctx.esGestion ? h('button', { type: 'button', class: 'btn btn-pri', onclick: async (e) => {
    const nuevos = {};
    for (const c of campos) {
      const v = Number(c.input.value);
      if (!Number.isFinite(v) || v < 0) { aviso('Revise los umbrales: deben ser números mayores o iguales a cero.', 'error'); return; }
      nuevos[c.k] = v;
    }
    e.target.disabled = true;
    try { await ctx.almacen.guardarConfig('umbrales', nuevos); aviso('Umbrales guardados.', 'ok'); await ctx.recargar(); }
    catch (err) { aviso(err.message, 'error'); e.target.disabled = false; }
  } }, 'Guardar umbrales') : null;
  raiz.appendChild(tarjeta('Umbrales de las alertas', opc({ id: 'sec-umbrales', nota: ctx.esGestion ? 'Los umbrales son parámetros de revisión, no metas ni hechos del negocio.' : 'Solo el rol de Gestión puede modificar los umbrales.' }),
    h('div', { class: 'rejilla-campos' }, campos.map((c) => c.el)), guardar ? h('div', { class: 'acciones' }, guardar) : null));
}
