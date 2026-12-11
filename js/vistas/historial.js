// Historial de cargas: publicar o descartar borradores, revertir publicaciones y abrir originales.
import { h, aviso } from '../util/dom.js';
import { fecha, fechaHora, moneda, numero } from '../util/formato.js';
import { tarjeta, opc, tabla, cargando, avisoCaja, abrirModal, confirmar } from '../ui/componentes.js';
import { TIPOS_CARGA } from '../ingest/perfiles.js';
import { alcanceCarga, PREFIJO_GRUPO } from '../modelo/datos.js';

const ESTADOS = { borrador: 'Borrador', publicada: 'Publicada', revertida: 'Revertida' };
// Cargas de compras de un solo grupo (archivo «solo gastos» o «solo compras de inventario»).
const SOLO = { gastos: 'solo gastos', compras: 'solo compras de inventario' };
const tipoCarga = (c) => `${TIPOS_CARGA[c.tipo] || c.tipo}${SOLO[alcanceCarga(c)] ? ` (${SOLO[alcanceCarga(c)]})` : ''}`;
const textoAmbito = (c) => {
  const amb = c.ambitos || [];
  const solo = SOLO[alcanceCarga(c)];
  if (solo) return `${solo[0].toUpperCase()}${solo.slice(1)}: series ${amb.filter((a) => !a.startsWith(PREFIJO_GRUPO)).map((a) => (a === 'ALB' ? 'entradas sin factura' : a)).join(', ')}`;
  return amb.includes('*') ? 'Todo el tipo de carga' : amb.map((a) => a.replace('|', ' ****')).join(', ');
};

export async function render(raiz, ctx) {
  raiz.appendChild(h('div', { class: 'vista-cab' }, h('h1', null, 'Historial de cargas'),
    h('p', { class: 'nota' }, 'Cada carga conserva el archivo original y la fila de origen de cada registro. Revertir una carga retira sus registros y restaura lo que había sustituido.')));
  const zona = h('div', null, cargando('Consultando el historial…'));
  raiz.appendChild(zona);
  let cargas;
  try { cargas = await ctx.almacen.listarCargas(); } catch (e) { zona.replaceChildren(avisoCaja(e.message, 'error')); return; }
  if (!cargas.length) { zona.replaceChildren(avisoCaja('Aún no hay cargas.', 'info')); return; }

  const columnas = [
    { id: 'creado_en', titulo: 'Cargado', valor: (c) => c.creado_en, formato: (v) => fechaHora(v) },
    { id: 'tipo', titulo: 'Tipo', valor: tipoCarga },
    { id: 'archivo', titulo: 'Archivo' },
    { id: 'periodo', titulo: 'Período', valor: (c) => (c.periodo_desde ? `${fecha(c.periodo_desde)} – ${fecha(c.periodo_hasta)}` : '') },
    { id: 'modo', titulo: 'Modo', valor: (c) => (c.modo === 'sustituir' ? 'Sustituir' : 'Agregar') },
    { id: 'estado', titulo: 'Estado', valor: (c) => ESTADOS[c.estado] || c.estado },
    { id: 'registros', titulo: 'Registros', tipo: 'numero', total: false },
    { id: 'registros_nuevos', titulo: 'Nuevos', tipo: 'numero', total: false },
    { id: 'registros_duplicados', titulo: 'Ya existían', tipo: 'numero', total: false },
    { id: 'registros_reemplazados', titulo: 'Sustituidos', tipo: 'numero', total: false },
    { id: 'creado_nombre', titulo: 'Cargado por' },
  ];
  const borradores = cargas.filter((c) => c.estado === 'borrador');
  zona.replaceChildren(
    // replaceChildren() convierte null en el texto «null»: sin borradores no se agrega nada.
    borradores.length ? avisoCaja(`${borradores.length} carga(s) en borrador pendiente(s) de publicar o descartar. Los borradores no son visibles para el rol de Consulta.`, 'aviso') : '',
    tarjeta(null, opc({ nota: 'Pulse una carga para ver su detalle y las acciones disponibles.' }),
      tabla({ columnas, filas: cargas, porPagina: 20, totales: false, leyenda: 'Historial de cargas', alClic: (c) => detalle(c, ctx) })));
}

function detalle(c, ctx) {
  const r = c.resumen || {};
  const pares = [
    ['Tipo', tipoCarga(c)], ['Archivo', c.archivo], ['Hoja', c.hoja], ['Huella del archivo (SHA-256)', c.hash_archivo ? `${c.hash_archivo.slice(0, 16)}…` : null],
    ['Período declarado', c.periodo_desde ? `${fecha(c.periodo_desde)} – ${fecha(c.periodo_hasta)}` : null], ['Modo', c.modo === 'sustituir' ? 'Sustituir el período' : 'Agregar'],
    ['Ámbito', textoAmbito(c)],
    ['Estado', ESTADOS[c.estado]], ['Registros en la carga', numero(c.registros)],
    ['Suma de valores', typeof r.suma === 'number' ? moneda(r.suma) : null],
    ['Fila de totales del archivo', typeof r.total_control === 'number' ? `${moneda(r.total_control)} (diferencia ${moneda(r.diferencia_control)})` : null],
    ['Filas excluidas por error', typeof r.excluidas === 'number' ? numero(r.excluidas) : null],
    ['Nuevos / ya existían / sustituidos', c.registros_nuevos !== null && c.registros_nuevos !== undefined ? `${numero(c.registros_nuevos)} / ${numero(c.registros_duplicados)} / ${numero(c.registros_reemplazados)}` : null],
    ['Cargado', `${fechaHora(c.creado_en)}${c.creado_nombre ? ` por ${c.creado_nombre}` : ''}`],
    ['Publicado', c.publicado_en ? `${fechaHora(c.publicado_en)}${c.publicado_nombre ? ` por ${c.publicado_nombre}` : ''}` : null],
    ['Revertido', c.revertido_en ? fechaHora(c.revertido_en) : null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  const notas = [...(r.errores || []).map((e) => `Error: ${e.texto} (${numero(e.n)})`), ...(r.advertencias || []).map((e) => `Advertencia: ${e.texto} (${numero(e.n)})`)];

  let cerrar;
  const accion = async (fn, exito) => {
    try { const res = await fn(); cerrar(); aviso(exito(res), 'ok', 9000); await ctx.recargar(); }
    catch (e) { aviso(e.message, 'error', 10000); }
  };
  const botones = [];
  if (c.estado === 'borrador') {
    botones.push(h('button', { type: 'button', class: 'btn btn-pri', onclick: async () => {
      if (await confirmar('Publicar carga', `Se publicará «${c.archivo}». Los registros que ya existen no se duplicarán${c.modo === 'sustituir' ? ' y se sustituirá lo publicado en el período declarado' : ''}.`, { aceptar: 'Publicar' })) {
        accion(() => ctx.almacen.publicar(c.id), (x) => `Publicado: ${numero(x.nuevos)} nuevos, ${numero(x.duplicados)} ya existían, ${numero(x.reemplazados)} sustituidos.`);
      }
    } }, 'Publicar'));
    botones.push(h('button', { type: 'button', class: 'btn btn-peligro', onclick: async () => {
      if (await confirmar('Descartar borrador', `Se eliminarán el borrador «${c.archivo}» y su archivo original. Esta acción no se puede deshacer y no afecta la información publicada.`, { aceptar: 'Descartar', peligro: true })) {
        accion(() => ctx.almacen.descartar(c.id, c.ruta_original), () => 'Borrador descartado.');
      }
    } }, 'Descartar borrador'));
  }
  if (c.estado === 'publicada') {
    botones.push(h('button', { type: 'button', class: 'btn btn-peligro', onclick: async () => {
      if (await confirmar('Revertir carga', `Se retirarán de la información publicada los registros de «${c.archivo}» y se restaurará lo que esta carga había sustituido o duplicado. La carga queda en el historial como revertida.`, { aceptar: 'Revertir', peligro: true })) {
        accion(() => ctx.almacen.revertir(c.id), (x) => `Carga revertida: ${numero(x.retirados)} registros retirados, ${numero(x.restaurados)} restaurados.`);
      }
    } }, 'Revertir carga'));
  }
  if (c.ruta_original) {
    botones.push(h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => {
      try { const url = await ctx.almacen.urlArchivo(c.ruta_original); window.open(url, '_blank', 'noopener'); } catch (e) { aviso(e.message, 'error'); }
    } }, 'Abrir archivo original'));
  }
  cerrar = abrirModal({ titulo: 'Detalle de la carga', contenido: h('div', null,
    h('dl', { class: 'lista-datos' }, pares.map(([k, v]) => [h('dt', null, k), h('dd', null, String(v))])),
    notas.length ? h('div', null, h('h3', null, 'Validación al cargar'), h('ul', { class: 'lista-simple' }, notas.map((n) => h('li', null, n)))) : null,
    h('div', { class: 'acciones' }, botones)) });
}
