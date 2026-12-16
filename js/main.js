// Arranque, sesión, estructura, navegación y filtros globales del tablero.
import { crearAlmacen } from './store/almacen.js';
import { CONFIG_DEFECTO, mezclarConfig, GRUPOS_COMPRA } from './modelo/config_defecto.js';
import { construirModelo } from './modelo/datos.js';
import { FILTROS_VACIOS, APLICA, rangoFiltro, rangoEfectivo, coberturaCompras, textosGrupo } from './modelo/consultas.js';
import { revisarCalidad } from './modelo/calidad.js';
import { h, limpiar, aviso, guardarPreferencia, leerPreferencia } from './util/dom.js';
import { fecha, fechaHora, mesCorto, MESES, moneda, numero } from './util/formato.js';
import { abrirModal, cerrarModales, tabla, selector, selectorBuscable, cargando, avisoCaja, formatear, esMovil, tomarFicha, MQ_MOVIL, fijarDescargaTablas } from './ui/componentes.js';
import { destruirGraficos } from './ui/graficos.js';
import { organizarVista, olvidarAmpliado, abrirInfo, botonInfo, paginarHijos, avisoBreve } from './ui/pantalla.js';
import { icono } from './ui/iconos.js';
import { abrirMiCuenta } from './vistas/cuenta.js';
import { descargarExcel } from './exportar.js';
import { TIPOS_CARGA } from './ingest/perfiles.js';
import { TIPO_DOC } from './vistas/comunes.js';

import * as vResumen from './vistas/resumen.js';
import * as vVentas from './vistas/ventas.js';
import * as vCompras from './vistas/compras.js';
import * as vLineas from './vistas/lineas.js';
import * as vBancos from './vistas/bancos.js';
import * as vInventario from './vistas/inventario.js';
import * as vTiempo from './vistas/tiempo.js';
import * as vComparar from './vistas/comparar.js';
import * as vCalidad from './vistas/calidad.js';
import * as vCargar from './vistas/cargar.js';
import * as vHistorial from './vistas/historial.js';
import * as vConfig from './vistas/configuracion.js';

// icono: nombre del ícono SVG (ui/iconos.js). dimension: filtro que va en la fila principal de la barra, junto al
// período (el resto queda en «Más filtros»). filtros: false = sección de gestión sin barra de filtros.
const VISTAS = [
  { id: 'resumen', nombre: 'Resumen', icono: 'resumen', mod: vResumen, movil: true, dimension: 'cliente' },
  { id: 'ventas', nombre: 'Ventas', icono: 'ventas', mod: vVentas, movil: true, dimension: 'cliente' },
  // Compras y gastos en secciones separadas (pedido del 11/12/2026): la misma vista, con el grupo fijo según
  // la categoría de cada línea (Configuración). En estas secciones el filtro de grupo no se usa.
  { id: 'compras', nombre: 'Compras', icono: 'compras', mod: vCompras, movil: true, grupo: 'compras', dimension: 'proveedor' },
  { id: 'gastos', nombre: 'Gastos', icono: 'gastos', mod: vCompras, movil: true, grupo: 'gastos', dimension: 'proveedor' },
  // Activos (pedido del 15/12/2026): maquinaria, equipo y otros activos, con la misma vista y el grupo fijo.
  { id: 'activos', nombre: 'Activos', icono: 'activos', mod: vCompras, grupo: 'activos', dimension: 'proveedor' },
  { id: 'lineas', nombre: 'Líneas y productos', icono: 'lineas', mod: vLineas, dimension: 'cliente' },
  { id: 'bancos', nombre: 'Bancos', icono: 'bancos', mod: vBancos, movil: true, dimension: 'cuenta' },
  { id: 'inventario', nombre: 'Inventario', icono: 'inventario', mod: vInventario, dimension: 'linea' },
  { id: 'tiempo', nombre: 'Línea de tiempo', icono: 'tiempo', mod: vTiempo, dimension: 'cliente' },
  { id: 'comparar', nombre: 'Comparaciones', icono: 'comparar', mod: vComparar, dimension: 'cliente' },
  { id: 'calidad', nombre: 'Calidad y alertas', icono: 'calidad', mod: vCalidad, dimension: 'cliente' },
  { id: 'cargar', nombre: 'Cargar datos', icono: 'cargar', mod: vCargar, gestion: true, filtros: false },
  { id: 'historial', nombre: 'Historial de cargas', icono: 'historial', mod: vHistorial, gestion: true, filtros: false },
  { id: 'configuracion', nombre: 'Configuración', icono: 'configuracion', mod: vConfig, gestion: true, filtros: false },
];

// Fechas de los controles «Desde» y «Hasta»: solo se aplican si el año es plausible (evita períodos accidentales como
// 01/01/0020, que el navegador entrega mientras se escribe el año dígito a dígito). Los datos originales no cambian.
const ANIO_MIN = 2000;
const ANIO_MAX = 2100;
const fechaValida = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return false;
  const y = +v.slice(0, 4);
  const d = new Date(`${v}T00:00:00Z`);
  return y >= ANIO_MIN && y <= ANIO_MAX && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
// Filtros guardados en el navegador: las fechas fuera de rango o invertidas se descartan.
function normalizarFechasFiltro(f) {
  const r = { ...f };
  if (r.desde && !fechaValida(r.desde)) r.desde = '';
  if (r.hasta && !fechaValida(r.hasta)) r.hasta = '';
  if (r.desde && r.hasta && r.desde > r.hasta) r.hasta = '';
  return r;
}

const ETIQUETAS_FILTRO = { cliente: 'Cliente', segmento: 'Segmento comercial', proveedor: 'Proveedor', vendedor: 'Vendedor', linea: 'Línea', producto: 'Producto', grupo: 'Compras, gastos o activos', categoria: 'Categoría o finalidad', banco: 'Banco', cuenta: 'Cuenta' };
const NOMBRE_MODULO = { ventas: 'ventas', compras: 'compras', bancos: 'bancos', inventario: 'inventario' };
// «ventas, compras e inventario»
const modulosDe = (k) => {
  const n = APLICA[k].map((x) => NOMBRE_MODULO[x]);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} ${/^i/.test(n[n.length - 1]) ? 'e' : 'y'} ${n[n.length - 1]}` : n[0];
};
// Módulos de datos que muestra cada sección. Las secciones que no figuran (resumen, línea de tiempo, comparaciones,
// calidad) combinan varios módulos y cada filtro actúa en la parte que le corresponde.
const MODULOS_VISTA = { ventas: ['ventas'], compras: ['compras'], gastos: ['compras'], activos: ['compras'], bancos: ['bancos'], lineas: ['ventas', 'compras'], inventario: ['inventario'] };
// Grupo fijo de la sección actual (Compras o Gastos) y filtros que la sección usa: los elegidos, con ese grupo.
const grupoDeVista = () => VISTAS.find((v) => v.id === app.vista)?.grupo || '';
const filtrosEfectivos = () => (grupoDeVista() ? { ...app.filtros, grupo: grupoDeVista() } : app.filtros);
// Sección que muestra un grupo de compras: los gastos van a «Gastos», los activos a «Activos»; compras de inventario
// (y líneas sin grupo), a «Compras».
export const vistaDeGrupo = (grupo) => (grupo === 'gastos' ? 'gastos' : grupo === 'activos' ? 'activos' : 'compras');
const noAplicaEnVista = (k) => {
  const mods = MODULOS_VISTA[app.vista];
  return !!mods && !APLICA[k].some((x) => mods.includes(x));
};

const app = { almacen: null, sesion: null, config: null, modelo: null, filtros: { ...FILTROS_VACIOS }, vista: 'resumen', calidad: null, raiz: null, contenido: null, barra: null };
// (Pantalla única: el período consultado y la cobertura se consultan con el botón ⓘ de la franja de filtros.)

// ---------------------------------------------------------------- Contexto para las vistas
export const ctx = {
  get m() { return app.modelo; },
  get f() { return filtrosEfectivos(); },
  get config() { return app.config; },
  get rol() { return app.sesion?.rol; },
  get esGestion() { return app.sesion?.rol === 'gestion'; },
  get almacen() { return app.almacen; },
  get sesion() { return app.sesion; },
  calidad() { return (app.calidad ||= revisarCalidad(app.modelo, app.config)); },
  setFiltros(parcial) {
    app.filtros = { ...app.filtros, ...parcial };
    guardarPreferencia('filtros', app.filtros);
    pintarBarra();
    pintarVista();
  },
  irA(vista, { filtros = null, seccion = null } = {}) {
    cerrarModales();
    if (filtros) { app.filtros = { ...app.filtros, ...filtros }; guardarPreferencia('filtros', app.filtros); }
    app.seccion = seccion;
    if (location.hash === `#/${vista}`) { pintarBarra(); pintarVista(); } else location.hash = `#/${vista}`;
  },
  get seccion() { return app.seccion; },
  vistaDeGrupo,
  async recargar(mensaje = 'Actualizando información…') { await cargarDatos(mensaje); },
  detalle: abrirDetalle,
  registro: abrirRegistro,
  info: infoExportacion,
  descargar({ nombre, hojas, extra = [], filtros = null }) {
    try {
      const archivo = descargarExcel({ nombre, info: infoExportacion(extra, filtros), hojas });
      aviso(`Descarga generada: ${archivo}`, 'ok');
    } catch (e) { aviso(`No se pudo generar el Excel: ${e.message}`, 'error'); }
  },
  textoFiltros,
  TIPO_DOC,
};

// Toda tabla de un informe sin descarga propia descarga sus filas visibles (búsqueda y orden incluidos) con los mismos
// totales y la hoja de información de siempre. El archivo y la hoja llevan el nombre del informe (o de la ventana).
fijarDescargaTablas(({ columnas, filas, leyenda, busqueda, boton }) => {
  const caja = boton?.closest('.panel, .modal');
  const titulo = (caja?.getAttribute('aria-label') || caja?.querySelector('h2')?.textContent || leyenda || 'Tabla').replace(/\s+/g, ' ').trim();
  ctx.descargar({ nombre: titulo.slice(0, 60), hojas: [{ nombre: titulo, columnas, filas }],
    extra: [['Informe', titulo], ...(busqueda ? [['Búsqueda en la tabla', busqueda]] : [])] });
});

// ---------------------------------------------------------------- Arranque
async function esperarLibrerias() {
  for (let i = 0; i < 100 && (!window.Chart || !window.XLSX); i++) await new Promise((r) => setTimeout(r, 50));
}

async function iniciar() {
  app.raiz = document.getElementById('app');
  // No se muestra dentro de otra página (protección contra marcos donde el alojamiento no envía X-Frame-Options).
  if (window.top !== window.self) return pantallaMensaje('No es posible abrir el tablero', 'Por seguridad, el tablero solo se abre directamente en su propia dirección.');
  // Enlaces de invitación o recuperación de contraseña: se leen antes de que la librería limpie la dirección.
  const enlaceClave = /type=(recovery|invite)/.test(location.hash);
  await esperarLibrerias();
  const alm = crearAlmacen(window.SF_CONFIG || {});
  if (alm.error) return pantallaMensaje('No es posible abrir el tablero', alm.error);
  app.almacen = alm;
  alm.alCambiarSesion((evento) => {
    if (evento === 'PASSWORD_RECOVERY') pantallaNuevaClave();
    if (evento === 'SIGNED_OUT') pantallaLogin();
  });
  let s = null;
  try { s = await alm.sesion(); } catch (e) { return pantallaMensaje('No se pudo verificar la sesión', e.message); }
  if (enlaceClave && s) return pantallaNuevaClave();
  if (!s) return pantallaLogin();
  await entrar(s);
}

async function entrar(sesion) {
  if (!sesion.rol) {
    return pantallaMensaje('Usuario sin permisos', 'Su usuario no tiene un rol asignado en el tablero. Solicite a la persona responsable que le asigne el rol de Consulta o de Gestión.', true);
  }
  app.sesion = sesion;
  const s = textoSaludo();
  await cargarDatos(s ? `${s}. Cargando la información publicada…` : 'Cargando la información publicada…');
}

// Saludo que definió Gestión para la persona (perfiles.saludo), seguido de su nombre. Sin saludo, no se muestra.
function textoSaludo() {
  const u = app.sesion?.usuario;
  return u?.saludo ? `${u.saludo}, ${u.nombre}` : '';
}

async function cargarDatos(mensaje) {
  const previo = app.contenido;
  if (!previo) { limpiar(app.raiz); app.raiz.appendChild(h('div', { class: 'pantalla-centro' }, cargando(mensaje))); }
  else { limpiar(previo); previo.appendChild(cargando(mensaje)); }
  try {
    const pub = await app.almacen.cargarPublicado();
    app.config = mezclarConfig(CONFIG_DEFECTO, pub.config);
    app.modelo = construirModelo(pub.registros, pub.cargas, app.config);
    app.calidad = null;
  } catch (e) {
    return pantallaMensaje('No se pudo cargar la información', `${e.message} La información publicada no se ha modificado.`, true);
  }
  const guardados = leerPreferencia('filtros', null);
  app.filtros = normalizarFechasFiltro({ ...FILTROS_VACIOS, ...(guardados || {}) });
  if (!guardados) app.filtros.anio = predeterminadoAnio();
  if (app.filtros.anio && !app.modelo.anios.includes(app.filtros.anio)) app.filtros.anio = predeterminadoAnio();
  if (!previo) montarEstructura();
  pintarBarra();
  enrutar();
}

function predeterminadoAnio() {
  const c = app.modelo.fechaCorte;
  const ult = [c.ventas, c.compras].filter(Boolean).sort().pop();
  return ult ? ult.slice(0, 4) : '';
}

// ---------------------------------------------------------------- Pantallas de acceso
function marca() {
  return h('div', { class: 'marca-acceso' }, h('img', { src: 'assets/logo.png', alt: 'SEN ÍNTIMO (logo provisional tomado del manual de marca)', class: 'logo-acceso' }),
    h('p', { class: 'marca-empresa' }, 'Industrias San Fiorano · Tablero ejecutivo'));
}

function pantallaMensaje(titulo, texto, conSalida = false) {
  app.contenido = null;
  limpiar(app.raiz);
  app.raiz.appendChild(h('main', { class: 'pantalla-centro' }, h('div', { class: 'caja-acceso' }, marca(), h('h1', null, titulo), h('p', null, texto),
    conSalida && app.almacen ? h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => { await app.almacen.cerrarSesion(); location.reload(); } }, 'Cerrar sesión') : null)));
}

function pantallaLogin() {
  app.contenido = null;
  limpiar(app.raiz);
  const error = h('p', { class: 'error-form', role: 'alert' });
  const correo = h('input', { type: 'email', id: 'correo', class: 'campo', autocomplete: 'username', required: true });
  const clave = h('input', { type: 'password', id: 'clave', class: 'campo', autocomplete: 'current-password', required: true });
  const boton = h('button', { type: 'submit', class: 'btn btn-pri btn-ancho' }, 'Ingresar');
  const form = h('form', { class: 'form-acceso', novalidate: true },
    h('label', { class: 'campo-grupo', for: 'correo' }, h('span', { class: 'campo-etiqueta' }, 'Correo'), correo),
    h('label', { class: 'campo-grupo', for: 'clave' }, h('span', { class: 'campo-etiqueta' }, 'Contraseña'), clave),
    error, boton,
    h('button', { type: 'button', class: 'btn-enlace', onclick: async () => {
      if (!correo.value) { error.textContent = 'Escriba su correo para enviarle el enlace de recuperación.'; return; }
      try { await app.almacen.recuperarClave(correo.value.trim()); error.textContent = ''; aviso('Si el correo está registrado, recibirá un enlace para definir una nueva contraseña.', 'ok', 8000); }
      catch (e) { error.textContent = e.message; }
    } }, '¿Olvidó su contraseña?'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.textContent = '';
    boton.disabled = true; boton.textContent = 'Verificando…';
    try { const s = await app.almacen.iniciarSesion(correo.value.trim(), clave.value); clave.value = ''; await entrar(s); }
    catch (err) { error.textContent = err.message; boton.disabled = false; boton.textContent = 'Ingresar'; }
  });
  app.raiz.appendChild(h('main', { class: 'pantalla-centro' }, h('div', { class: 'caja-acceso' }, marca(), h('h1', null, 'Ingreso'), form,
    h('p', { class: 'nota' }, 'Acceso privado. La información se muestra solo a usuarios autorizados.'))));
  correo.focus();
}

function pantallaNuevaClave() {
  app.contenido = null;
  limpiar(app.raiz);
  const c1 = h('input', { type: 'password', id: 'c1', class: 'campo', autocomplete: 'new-password', minlength: '10' });
  const c2 = h('input', { type: 'password', id: 'c2', class: 'campo', autocomplete: 'new-password' });
  const err = h('p', { class: 'error-form', role: 'alert' });
  const form = h('form', { class: 'form-acceso' },
    h('label', { class: 'campo-grupo', for: 'c1' }, h('span', { class: 'campo-etiqueta' }, 'Nueva contraseña (mínimo 10 caracteres)'), c1),
    h('label', { class: 'campo-grupo', for: 'c2' }, h('span', { class: 'campo-etiqueta' }, 'Repita la contraseña'), c2),
    err, h('button', { type: 'submit', class: 'btn btn-pri btn-ancho' }, 'Guardar contraseña'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (c1.value.length < 10) { err.textContent = 'La contraseña debe tener al menos 10 caracteres.'; return; }
    if (c1.value !== c2.value) { err.textContent = 'Las contraseñas no coinciden.'; return; }
    try { await app.almacen.cambiarClave(c1.value); history.replaceState(null, '', location.pathname); aviso('Contraseña actualizada.', 'ok'); const s = await app.almacen.sesion(); if (s) await entrar(s); else pantallaLogin(); }
    catch (er) { err.textContent = er.message; }
  });
  app.raiz.appendChild(h('main', { class: 'pantalla-centro' }, h('div', { class: 'caja-acceso' }, marca(), h('h1', null, 'Defina su nueva contraseña'), form)));
}

// ---------------------------------------------------------------- Estructura
function montarEstructura() {
  limpiar(app.raiz);
  const vistas = VISTAS.filter((v) => !v.gestion || ctx.esGestion);
  // Menú negro de solo íconos (diseño «Claro y compacto»). El nombre de cada sección va en su etiqueta accesible y en
  // un rótulo flotante que aparece al pasar el cursor o al recibir el foco con el teclado.
  const nav = h('nav', { class: 'nav-lateral', id: 'nav-lateral', 'aria-label': 'Secciones' }, h('ul', null, vistas.map((v) => h('li', null,
    h('a', { href: `#/${v.id}`, class: 'nav-enlace', dataset: { vista: v.id, rotulo: v.nombre }, 'aria-label': v.nombre }, icono(v.icono, { clase: 'nav-icono' }))))));
  montarRotulosMenu(nav);
  const masItems = vistas.filter((v) => !v.movil);
  const navMovil = h('nav', { class: 'nav-movil', 'aria-label': 'Secciones principales' },
    vistas.filter((v) => v.movil).map((v) => h('a', { href: `#/${v.id}`, class: 'nav-movil-enlace', dataset: { vista: v.id }, 'aria-label': v.nombre, title: v.nombre }, icono(v.icono, { clase: 'nav-icono' }))),
    h('button', { type: 'button', class: 'nav-movil-enlace', 'aria-label': 'Más secciones', title: 'Más secciones', dataset: { mas: '1' }, onclick: () => {
      const cerrar = abrirModal({ titulo: 'Más secciones', ancho: 'peq', contenido: h('ul', { class: 'lista-mas' }, masItems.map((v) => h('li', null,
        h('a', { href: `#/${v.id}`, class: 'nav-enlace', onclick: () => cerrar() }, icono(v.icono, { clase: 'nav-icono' }), v.nombre)))) });
    } }, icono('mas', { clase: 'nav-icono' })));

  const cuerpo = h('div', { class: 'cuerpo' });
  const rolTxt = ctx.esGestion ? 'Gestión' : 'Consulta';
  const cab = h('header', { class: 'cabecera' },
    h('a', { href: '#/resumen', class: 'cab-marca', 'aria-label': 'Ir al resumen' }, h('img', { src: 'assets/logo.png', alt: 'SEN ÍNTIMO', class: 'logo-cab' })),
    // En celular se muestra «San Fiorano» para que la cabecera quede en una línea.
    h('div', { class: 'cab-titulo' }, h('span', { class: 'cab-empresa' }, h('span', { class: 'cab-empresa-pre' }, 'Industrias '), 'San Fiorano'), h('span', { class: 'cab-sub' }, 'Tablero ejecutivo · ventas, compras, bancos e inventario')),
    h('div', { class: 'cab-usuario' },
      // Con el selector de simulación (solo prueba local), la insignia repite el rol: en celular se oculta.
      h('span', { class: 'cab-nombre' }, app.sesion.usuario.saludo ? [`${app.sesion.usuario.saludo}, `, h('strong', null, app.sesion.usuario.nombre)] : app.sesion.usuario.nombre), h('span', { class: `insignia insignia-${app.sesion.rol}${app.almacen.modo === 'local' ? ' insignia-con-simulador' : ''}` }, rolTxt),
      app.almacen.modo === 'local' ? h('select', { class: 'campo campo-peq', 'aria-label': 'Simular rol (solo prueba local)', onchange: (e) => { app.almacen.cambiarRolLocal(e.target.value); location.reload(); } },
        h('option', { value: 'gestion', selected: ctx.esGestion }, 'Simular: Gestión'), h('option', { value: 'consulta', selected: !ctx.esGestion }, 'Simular: Consulta')) : null,
      // Mi cuenta: cualquier usuario (también Consulta) cambia aquí su propia contraseña.
      h('button', { type: 'button', class: 'btn btn-sec btn-peq btn-cuenta', 'aria-label': 'Mi cuenta', title: 'Mi cuenta', onclick: () => abrirMiCuenta({ almacen: app.almacen, sesion: app.sesion }) },
        icono('cuenta', { clase: 'icono btn-cuenta-icono' }), h('span', { class: 'btn-cuenta-texto' }, 'Mi cuenta')),
      app.almacen.modo !== 'local' ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: async () => { await app.almacen.cerrarSesion(); location.hash = ''; location.reload(); } }, 'Salir') : null));

  // La barra de filtros se ubica dentro de cada sección, debajo de su resumen compacto (ver ubicarBarra).
  app.barra = h('section', { class: 'barra-contexto', 'aria-label': 'Filtros del detalle' });
  app.contenido = h('main', { class: 'contenido', id: 'contenido', tabindex: '-1' });
  cuerpo.append(nav, h('div', { class: 'columna' }, app.contenido));
  // append() convierte null en el texto «null»: sin franja de modo (servidor) no se agrega nada.
  app.raiz.append(...[
    app.almacen.etiquetaModo ? h('div', { class: 'banda-modo', role: 'note', title: app.almacen.etiquetaModo }, app.almacen.etiquetaModo) : null,
    cab,
    cuerpo,
    navMovil].filter(Boolean));
  // La altura de la cabecera fija varía (celular, nombre largo): el índice de secciones y los anclajes se ubican debajo.
  const fijarAltoCab = () => document.documentElement.style.setProperty('--alto-cab', `${cab.offsetHeight}px`);
  fijarAltoCab();
  if ('ResizeObserver' in window) new ResizeObserver(fijarAltoCab).observe(cab);
  // Pantalla única: el tablero ocupa exactamente el alto visible (100dvh) y cada sección se acomoda dentro; el menú
  // reparte su alto entre todas las secciones para que ninguna (Configuración incluida) quede fuera de la vista.
  document.documentElement.classList.add('pantalla-unica');
  nav.style.setProperty('--n-menu', String(vistas.length));
  // Secciones que se vuelven a dibujar solas (el asistente de carga) se reorganizan al terminar.
  const mo = new MutationObserver(() => {
    const c = app.contenido;
    if (!c || c.querySelector(':scope > .pantalla') || !c.children.length) return;
    const v = VISTAS.find((x) => x.id === app.vista);
    if (v && !v.mod.render.constructor.name.includes('Async')) organizar(v);
  });
  mo.observe(app.contenido, { childList: true });
  // Al pasar de computador a celular (o al revés) cambia la distribución (dos columnas de informes, cifras en pestaña):
  // la sección se vuelve a organizar.
  window.matchMedia?.(MQ_MOVIL).addEventListener?.('change', () => { if (app.modelo) { pintarBarra(); pintarVista(); } });
  // En celular el nombre no cabe en la cabecera: el saludo se muestra como aviso al entrar.
  const saludo = textoSaludo();
  if (saludo && esMovil()) aviso(saludo, 'ok', 6000);
  window.addEventListener('hashchange', enrutar);
}

function enrutar() {
  const id = (location.hash.match(/^#\/([a-z]+)/) || [])[1] || 'resumen';
  const v = VISTAS.find((x) => x.id === id) || VISTAS[0];
  // Al cambiar de sección, la nueva se abre con todos sus informes en el mosaico (ninguno ampliado).
  if (app.vista !== v.id) olvidarAmpliado();
  app.vista = v.id;
  document.querySelectorAll('[data-vista]').forEach((a) => {
    if (a.dataset.vista === v.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  // Celular: las secciones que no están en la barra inferior se abren desde «Más», que queda marcado.
  document.querySelector('.nav-movil [data-mas]')?.classList.toggle('activo', !v.movil);
  document.title = `${v.nombre} · Tablero San Fiorano`;
  pintarBarra();
  pintarVista();
  app.contenido?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function pintarVista() {
  const v = VISTAS.find((x) => x.id === app.vista);
  destruirGraficos();
  limpiar(app.contenido);
  // La altura del índice de secciones la vuelve a fijar la vista que lo tenga (encabezados fijos de las tablas).
  app.contenido.style.removeProperty('--alto-indice');
  if (v.gestion && !ctx.esGestion) { app.contenido.appendChild(avisoCaja('Esta sección es solo para el rol de Gestión.', 'error')); return; }
  const seccion = app.seccion;
  app.seccion = null;
  let asincrona = false;
  try {
    const r = v.mod.render(app.contenido, ctx);
    if (r && r.then) {
      // Sección que consulta datos antes de dibujarse (historial): se organiza cuando termina.
      asincrona = true;
      r.catch((e) => { console.error(e); app.contenido.appendChild(avisoCaja(`Error al mostrar la sección: ${e.message}`, 'error')); })
        .finally(() => { if (app.vista === v.id) organizar(v, seccion); });
    }
  } catch (e) {
    console.error(e);
    app.contenido.appendChild(avisoCaja(`Error al mostrar la sección: ${e.message}`, 'error'));
  }
  ubicarBarra(v);
  if (!asincrona) organizar(v, seccion);
}

// Pantalla única: reparte la sección en un encabezado compacto y un mosaico con todos sus informes a la vez.
// seccion: informe pedido al entrar (por ejemplo, desde «Ver todos» del resumen): se abre ampliado.
function organizar(v, seccion = null) {
  const p = organizarVista(app.contenido, { clave: v.id, titulo: v.nombre });
  colocarLinea2();
  if (p && seccion) {
    const el = document.getElementById(`sec-${seccion}`);
    if (el) p.activarPanel(el);
  }
}

// Orden de cada sección: resumen compacto, barra de filtros y detalle. La barra va después del bloque marcado
// .zona-resumen (o de las tarjetas de indicadores); si la sección no tiene tarjetas, después de su encabezado.
// Las secciones de gestión (carga, historial, configuración) no llevan barra de filtros.
function ubicarBarra(v) {
  const b = app.barra;
  if (v.filtros === false) { b.remove(); return; }
  const c = app.contenido;
  if (c.contains(b)) return;
  const hijos = [...c.children];
  const ancla = hijos.find((el) => el.classList.contains('zona-resumen'))
    || hijos.find((el) => el.classList.contains('kpis') || el.classList.contains('bloque-kpis'))
    || hijos.find((el) => el.classList.contains('vista-cab'));
  if (ancla) ancla.after(b); else c.prepend(b);
}

// Menú de íconos: rótulo flotante con el nombre de la sección (cursor y foco de teclado; Esc lo oculta). Se ubica
// fuera del menú para que no lo recorte su desplazamiento vertical. Los lectores de pantalla usan el aria-label.
function montarRotulosMenu(nav) {
  const tip = h('div', { class: 'menu-rotulo', 'aria-hidden': 'true', hidden: true });
  document.body.appendChild(tip);
  const mostrar = (a) => {
    const r = a.getBoundingClientRect();
    tip.textContent = a.dataset.rotulo;
    tip.hidden = false;
    tip.style.top = `${Math.round(r.top + r.height / 2 - tip.offsetHeight / 2)}px`;
    tip.style.left = `${Math.round(r.right + 10)}px`;
  };
  const ocultar = () => { tip.hidden = true; };
  nav.addEventListener('mouseover', (e) => { const a = e.target.closest('.nav-enlace'); if (a) mostrar(a); });
  nav.addEventListener('mouseout', (e) => { if (!nav.contains(e.relatedTarget)) ocultar(); });
  nav.addEventListener('focusin', (e) => { const a = e.target.closest('.nav-enlace'); if (a && a.matches(':focus-visible')) mostrar(a); });
  nav.addEventListener('focusout', ocultar);
  nav.addEventListener('click', ocultar);
  nav.addEventListener('scroll', ocultar, { passive: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ocultar(); });
}

// ---------------------------------------------------------------- Barra de contexto y filtros
function textoPeriodo(f) {
  if (!f.anio && !f.mes && !f.desde && !f.hasta) return 'Todo el período disponible';
  const partes = [];
  if (f.anio) partes.push(f.mes ? `${MESES[+f.mes - 1]} de ${f.anio}` : `Año ${f.anio}`);
  else if (f.mes) partes.push(`${MESES[+f.mes - 1]} (todos los años)`);
  if (f.desde || f.hasta) partes.push(`del ${f.desde ? fecha(f.desde) : 'inicio'} al ${f.hasta ? fecha(f.hasta) : 'último dato'}`);
  return partes.join(', ');
}

function nombreFiltro(clave, valor) {
  const L = app.modelo.listas;
  const lista = { cliente: L.clientes, segmento: L.segmentos, proveedor: L.proveedores, producto: L.productos, cuenta: L.cuentas, grupo: L.grupos }[clave];
  return lista ? (lista.find((o) => o.id === valor)?.nombre || valor) : valor;
}

// En las descargas: los filtros con los que se calculó la sección (en Compras o Gastos, con su grupo).
// fx: filtros propios de una cifra (p. ej. las tarjetas del resumen anual, que solo usan el año).
function textoFiltros(fx = null) {
  const f = fx || filtrosEfectivos();
  const out = [];
  for (const k of Object.keys(ETIQUETAS_FILTRO)) if (f[k]) out.push(`${ETIQUETAS_FILTRO[k]}: ${nombreFiltro(k, f[k])} (aplica a ${modulosDe(k)})`);
  return out;
}

function pintarBarra() {
  const b = app.barra;
  if (!b || !app.modelo) return;
  limpiar(b);
  app.linea2?.remove();
  const f = app.filtros;
  // En Compras, Gastos y Activos el grupo lo fija la sección: el filtro de grupo no se muestra ni se cuenta allí
  // (lo elegido se conserva para Resumen, Línea de tiempo y Comparaciones).
  const grupoFijo = grupoDeVista();
  const fe = filtrosEfectivos();
  const m = app.modelo;
  const L = m.listas;
  const set = (k) => (v) => ctx.setFiltros({ [k]: v });
  const usaFiltro = (k) => !!f[k] && !(k === 'grupo' && grupoFijo);
  const vistaActual = VISTAS.find((v) => v.id === app.vista);
  // Dimensión de la fila principal según la sección (cliente, proveedor, línea o cuenta); las demás van en «Más filtros».
  const dim = vistaActual?.dimension || 'cliente';
  const CLAVES_DIM = ['cliente', 'segmento', 'proveedor', 'vendedor', 'linea', 'producto', 'grupo', 'categoria', 'banco', 'cuenta'];
  const clavesPanel = CLAVES_DIM.filter((k) => k !== dim && !(k === 'grupo' && grupoFijo));
  // «Más filtros» cuenta solo los que están dentro del panel.
  const avanzados = clavesPanel.filter(usaFiltro).length;

  const sinDetalle = !m.ventas.tieneDetalle;
  const nombreVista = vistaActual?.nombre || '';
  // Los filtros sin relación con la sección actual se atenúan y se rotulan; siguen editables porque se conservan
  // al cambiar de sección.
  const marcar = (k, el) => {
    if (!noAplicaEnVista(k)) return el;
    el.classList.add('campo-no-aplica');
    el.appendChild(h('small', { class: 'campo-no-aplica-nota' }, `No aplica en ${nombreVista}`));
    return el;
  };
  const CAMPOS = {
    cliente: () => selectorBuscable({ etiqueta: 'Cliente', opciones: L.clientes, valor: f.cliente, alCambiar: set('cliente'), placeholder: 'Todos los clientes' }),
    segmento: () => selector({ etiqueta: 'Segmento comercial', opciones: L.segmentos || [], valor: f.segmento, alCambiar: set('segmento') }),
    proveedor: () => selectorBuscable({ etiqueta: 'Proveedor', opciones: L.proveedores, valor: f.proveedor, alCambiar: set('proveedor'), placeholder: 'Todos los proveedores' }),
    vendedor: () => selector({ etiqueta: `Vendedor${sinDetalle ? ' (sin datos)' : ''}`, opciones: L.vendedores, valor: f.vendedor, alCambiar: set('vendedor') }),
    linea: () => selector({ etiqueta: 'Línea', opciones: L.lineas, valor: f.linea, alCambiar: set('linea') }),
    producto: () => selectorBuscable({ etiqueta: 'Producto / referencia', opciones: L.productos, valor: f.producto, alCambiar: set('producto') }),
    grupo: () => selector({ etiqueta: 'Compras, gastos o activos', opciones: L.grupos, valor: f.grupo, alCambiar: set('grupo') }),
    // En Compras o Gastos, solo las categorías de esa sección (en Gastos, las finalidades): nunca una lista universal.
    categoria: () => selector({ etiqueta: grupoDeVista() === 'gastos' ? 'Finalidad del gasto' : 'Categoría de compra', opciones: L.categoriasPorGrupo?.[grupoDeVista()] || L.categorias, valor: f.categoria, alCambiar: set('categoria') }),
    banco: () => selector({ etiqueta: `Banco${L.bancos.length ? '' : ' (sin datos)'}`, opciones: L.bancos, valor: f.banco, alCambiar: set('banco') }),
    cuenta: () => selector({ etiqueta: `Cuenta${L.cuentas.length ? '' : ' (sin datos)'}`, opciones: L.cuentas, valor: f.cuenta, alCambiar: set('cuenta') }),
  };
  const campoDim = marcar(dim, CAMPOS[dim]());
  campoDim.classList.add('campo-dimension');

  // Desde / Hasta: mientras se escribe el año, el navegador entrega fechas como 0020-01-01; solo se aplica una fecha
  // completa entre 2000 y 2100 y posterior (o anterior) a la otra. Al salir del campo con una fecha no válida, se
  // restituye la vigente y se explica.
  const campoFecha = (k, etiqueta) => {
    const input = h('input', { type: 'date', class: 'campo', value: f[k], min: `${ANIO_MIN}-01-01`, max: `${ANIO_MAX}-12-31` });
    const otro = () => (k === 'desde' ? f.hasta : f.desde);
    const enOrden = (v) => !otro() || (k === 'desde' ? v <= otro() : v >= otro());
    input.addEventListener('change', () => {
      const v = input.value;
      if (v === f[k]) return;
      if (!v) { set(k)(''); return; }
      if (fechaValida(v) && enOrden(v)) set(k)(v);
    });
    input.addEventListener('blur', () => {
      const v = input.value;
      if (!input.isConnected || v === f[k] || !v) return;
      if (!fechaValida(v)) aviso(`La fecha «${etiqueta}» no es válida: use un año entre ${ANIO_MIN} y ${ANIO_MAX}. Se conserva la anterior.`, 'error', 7000);
      else if (!enOrden(v)) aviso('«Desde» debe ser anterior o igual a «Hasta». Se conserva la fecha anterior.', 'error', 7000);
      else return;
      input.value = f[k];
    });
    return h('label', { class: 'campo-grupo campo-fecha' }, h('span', { class: 'campo-etiqueta' }, etiqueta), input);
  };

  // Pantalla única: los filtros van en una franja de una línea. «Más filtros» abre una ventana con las demás
  // dimensiones; en celular, «Filtros y período» abre todos los filtros en una ventana.
  const botonMas = h('button', { type: 'button', class: 'btn btn-sec btn-peq', 'aria-haspopup': 'dialog', onclick: () => abrirMasFiltros(false) },
    `Más filtros${avanzados ? ` (${avanzados})` : ''}`);
  const botonRestablecer = h('button', { type: 'button', class: 'btn btn-pri-borde btn-peq', 'aria-label': 'Restablecer filtros', onclick: () => ctx.setFiltros({ ...FILTROS_VACIOS, anio: predeterminadoAnio() }) }, 'Restablecer');
  const campoAnio = () => selector({ etiqueta: 'Año', opciones: m.anios.map((a) => ({ id: a, nombre: a })), valor: f.anio, alCambiar: set('anio') });
  const campoMes = () => selector({ etiqueta: 'Mes', opciones: MESES.map((n, i) => ({ id: String(i + 1).padStart(2, '0'), nombre: n[0].toUpperCase() + n.slice(1) })), valor: f.mes, alCambiar: set('mes') });
  const periodo = h('div', { class: 'filtros-periodo' },
    campoAnio(), campoMes(), campoFecha('desde', 'Desde'), campoFecha('hasta', 'Hasta'), campoDim,
    h('div', { class: 'filtros-botones' }, botonMas, botonRestablecer));

  // Ventana de filtros. Cada cambio se aplica de inmediato (como en la franja) y la ventana se actualiza con los
  // valores vigentes; «Listo» la cierra. todos: también período y dimensión principal (celular).
  function abrirMasFiltros(todos) {
    const cuerpo = h('div', { class: 'filtros-ventana' });
    app.ventanaFiltros = { cuerpo, todos };
    llenarVentanaFiltros();
    const cerrar = abrirModal({ titulo: todos ? 'Filtros y período' : 'Más filtros', ancho: 'normal', ajustado: true,
      contenido: h('div', { class: 'filtros-ventana-marco' }, cuerpo,
        h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'btn btn-sec', onclick: () => ctx.setFiltros({ ...FILTROS_VACIOS, anio: predeterminadoAnio() }) }, 'Restablecer'),
          h('button', { type: 'button', class: 'btn btn-pri', onclick: () => cerrar() }, 'Listo'))) });
  }
  // Se llama también al volver a pintar la barra (después de cada cambio) si la ventana sigue abierta.
  function llenarVentanaFiltros() {
    const vf = app.ventanaFiltros;
    if (!vf || !vf.cuerpo) return;
    const campos = vf.todos
      ? [campoAnio(), campoMes(), campoFecha('desde', 'Desde'), campoFecha('hasta', 'Hasta'), marcar(dim, CAMPOS[dim]()), ...clavesPanel.map((k) => marcar(k, CAMPOS[k]()))]
      : clavesPanel.map((k) => marcar(k, CAMPOS[k]()));
    vf.cuerpo.replaceChildren(h('div', { class: 'filtros-avanzados' }, campos));
  }
  if (app.ventanaFiltros?.cuerpo?.isConnected) llenarVentanaFiltros(); else app.ventanaFiltros = null;

  const chips = [];
  if (f.anio || f.mes || f.desde || f.hasta) chips.push(h('span', { class: 'chip chip-periodo' }, `Período: ${textoPeriodo(f)}`));
  for (const k of Object.keys(ETIQUETAS_FILTRO)) {
    if (!usaFiltro(k)) continue;
    const fuera = noAplicaEnVista(k);
    const alcance = `aplica a ${modulosDe(k)}${fuera ? ` (no a ${nombreVista})` : ''}`;
    chips.push(h('span', { class: `chip${fuera ? ' chip-no-aplica' : ''}`, title: `${ETIQUETAS_FILTRO[k]}: ${nombreFiltro(k, f[k])} · ${alcance}` },
      h('span', { class: 'chip-texto' }, `${ETIQUETAS_FILTRO[k]}: ${nombreFiltro(k, f[k])}`), h('small', { class: 'sr-only' }, ` · ${alcance}`),
      h('button', { type: 'button', class: 'chip-x', 'aria-label': `Quitar filtro ${ETIQUETAS_FILTRO[k]}`, onclick: () => ctx.setFiltros({ [k]: '' }) }, '×')));
  }

  const rv = rangoEfectivo(f, m.cobertura.ventas);
  const rc = rangoEfectivo(fe, coberturaCompras(m, fe.grupo));
  const cob = (iv) => (iv.length ? iv.map(([a, b]) => `${mesCorto(a.slice(0, 7))}–${mesCorto(b.slice(0, 7))}`).join(', ') : 'sin datos');
  const fc = (x, vacio = 'sin datos') => (x ? fecha(x) : vacio);
  // Compras de inventario y gastos se muestran por separado solo si sus períodos cargados difieren (archivo «solo gastos»).
  const cg = m.cobertura.comprasGrupo;
  const gruposDistintos = !!cg && JSON.stringify(cg.compras) !== JSON.stringify(cg.gastos);
  const corteC = gruposDistintos ? `compras ${fc(m.fechaCorte.comprasGrupo.compras)} · gastos ${fc(m.fechaCorte.comprasGrupo.gastos)}` : `compras ${fc(m.fechaCorte.compras)}`;
  const textoCorte = `ventas ${fc(m.fechaCorte.ventas)} · ${corteC} · bancos ${fc(m.fechaCorte.bancos, 'sin extractos')}${m.fechaCorte.inventario ? ` · inventario ${fecha(m.fechaCorte.inventario)}` : ''}`;
  const textoActualizacion = m.ultimaActualizacion ? fechaHora(m.ultimaActualizacion) : 'sin publicaciones';
  const etiquetaC = fe.grupo ? textosGrupo(fe.grupo).nombre : gruposDistintos ? 'compras y gastos (período común)' : 'compras';
  // Fecha de corte breve en la franja (una sola fecha si todos los módulos coinciden); el corte por módulo, el período
  // consultado y la cobertura, en el botón ⓘ (los meses incompletos también se señalan en cada gráfico y comparación).
  const fechasCorte = [m.fechaCorte.ventas, gruposDistintos ? m.fechaCorte.comprasGrupo.compras : m.fechaCorte.compras,
    gruposDistintos ? m.fechaCorte.comprasGrupo.gastos : null, m.fechaCorte.bancos, m.fechaCorte.inventario].filter(Boolean);
  const corteUnico = fechasCorte.length && fechasCorte.every((x) => x === fechasCorte[0]) ? fecha(fechasCorte[0]) : null;
  const detallePeriodo = () => [
    h('p', null, h('strong', null, 'Fecha de corte: '), textoCorte, '.'),
    h('p', null, h('strong', null, 'Período consultado: '), `ventas ${rv ? `${fecha(rv.desde)} – ${fecha(rv.hasta)}` : 'sin datos'} · ${etiquetaC} ${rc ? `${fecha(rc.desde)} – ${fecha(rc.hasta)}` : 'sin datos'}.`),
    h('p', null, h('strong', null, 'Cobertura: '), `ventas ${cob(m.cobertura.ventas)} · ${gruposDistintos ? `compras ${cob(cg.compras)} · gastos ${cob(cg.gastos)}` : `compras ${cob(m.cobertura.compras)}`} · bancos ${m.bancos.extractos.length ? cob(m.cobertura.bancos) : 'sin extractos'}.`),
    h('p', null, h('strong', null, 'Última actualización: '), `${textoActualizacion}.`),
    h('p', null, h('strong', null, 'Moneda: '), 'pesos colombianos. Ventas, compras y gastos sin IVA.'),
    h('p', { class: 'nota' }, app.vista === 'resumen'
      ? 'Las tarjetas de arriba son el resumen anual y no cambian con el mes, las fechas ni las demás dimensiones; los filtros actúan sobre las gráficas y tablas de abajo.'
      : 'Los filtros actúan sobre las cifras, gráficas y tablas de esta sección a las que corresponden.')];
  const metaLinea = h('div', { class: 'meta-linea' },
    h('span', { class: 'meta-corte', title: `Corte: ${textoCorte}` }, h('strong', null, 'Corte: '), corteUnico || textoCorte),
    h('span', { class: 'meta-act' }, h('strong', null, 'Actualizado: '), textoActualizacion),
    h('span', { class: 'meta-iva' }, 'COP sin IVA'),
    botonInfo('Período, corte y cobertura', detallePeriodo, { etiqueta: 'Período consultado, corte y cobertura' }));

  // Celular: un botón abre todos los filtros en una ventana; los activos, el corte y la actualización siguen a la vista.
  const activos = avanzados + (f[dim] ? 1 : 0) + (f.mes ? 1 : 0) + (f.desde || f.hasta ? 1 : 0);
  const botonMovil = h('button', { type: 'button', class: 'btn btn-sec btn-peq btn-filtros-movil', 'aria-haspopup': 'dialog', 'aria-label': `Filtros y período${activos ? `: ${activos} activos` : ''}`, onclick: () => abrirMasFiltros(true) },
    `Filtros${activos ? ` (${activos})` : ''}`);

  // append() convierte null en el texto «null»: se agregan solo los elementos presentes.
  app.linea2 = h('div', { class: 'barra-linea2' }, botonMovil, chips.length ? h('div', { class: 'chips', 'aria-live': 'polite' }, chips) : null, metaLinea);
  b.append(h('div', { id: 'controles-filtro', class: 'filtros', role: 'search', 'aria-label': 'Filtros' }, periodo), app.linea2);
  colocarLinea2();
}

// Computador: el período, los filtros activos, el corte y la actualización van en la línea del título de la sección, a la
// derecha, y la franja de filtros queda en una sola línea: más alto para los informes. En el resumen (su línea de título ya
// dice el período y el corte) y en celular, siguen debajo de los filtros.
function colocarLinea2() {
  const l2 = app.linea2;
  if (!l2) return;
  const c = app.contenido;
  const cab = c?.querySelector(':scope > .vista-cab');
  const enCab = !!cab && c.contains(app.barra) && !esMovil() && app.vista !== 'resumen';
  if (enCab) cab.insertBefore(l2, cab.querySelector(':scope > .vista-extra'));
  else if (app.barra && l2.parentNode !== app.barra) app.barra.appendChild(l2);
  app.barra?.classList.toggle('barra-una-linea', enCab);
}

// ---------------------------------------------------------------- Detalle y registro de origen
function infoExportacion(extra = [], fx = null) {
  const f = fx || app.filtros;
  const m = app.modelo;
  const tf = textoFiltros(fx);
  return [
    ['Generado', fechaHora(new Date())],
    ['Usuario', `${app.sesion.usuario.nombre} (${ctx.esGestion ? 'Gestión' : 'Consulta'})`],
    ['Período seleccionado', textoPeriodo(f)],
    ['Filtros activos', tf.length ? tf.join(' | ') : 'Ninguno'],
    ['Fecha de corte – ventas', m.fechaCorte.ventas ? fecha(m.fechaCorte.ventas) : 'Sin datos'],
    ...(m.fechaCorte.comprasGrupo && m.fechaCorte.comprasGrupo.compras !== m.fechaCorte.comprasGrupo.gastos
      ? [['Fecha de corte – compras de inventario', m.fechaCorte.comprasGrupo.compras ? fecha(m.fechaCorte.comprasGrupo.compras) : 'Sin datos'],
        ['Fecha de corte – gastos', m.fechaCorte.comprasGrupo.gastos ? fecha(m.fechaCorte.comprasGrupo.gastos) : 'Sin datos'],
        ['Compras y gastos juntos', `Período común hasta ${m.fechaCorte.compras ? fecha(m.fechaCorte.compras) : 'sin datos'}`]]
      : [['Fecha de corte – compras', m.fechaCorte.compras ? fecha(m.fechaCorte.compras) : 'Sin datos']]),
    ['Fecha de corte – bancos', m.fechaCorte.bancos ? fecha(m.fechaCorte.bancos) : 'Sin extractos'],
    ['Último corte de inventario', m.fechaCorte.inventario ? fecha(m.fechaCorte.inventario) : 'Sin inventario'],
    ['Última actualización publicada', m.ultimaActualizacion ? fechaHora(m.ultimaActualizacion) : 'Sin publicaciones'],
    ['Base de cálculo', 'Pesos colombianos sin IVA. Ventas: base imponible por documento; las notas crédito ya vienen en negativo y se suman una sola vez. Compras y gastos: importe sin IVA por referencia; documentos sin detalle, con su base imponible. Compras, gastos y activos se separan línea por línea, según la categoría de cada referencia (Configuración): compras = materias primas, material de envase, material de empaque y mercancía; gastos = servicios, gastos y costos indirectos de producción, por finalidad (administrativos, de producción, de ventas); activos = maquinaria y equipo y otros activos (cuentas PUC 1), que son compras de activos y no su valor contable. Las líneas sin grupo determinable se informan aparte (Calidad).'],
    ...extra,
  ];
}

// Resumen del detalle: registros, valor sin IVA y fechas de los registros visibles (se actualiza con la búsqueda).
function resumenDetalle(columnas) {
  const val = (c) => c.valor || ((r) => r[c.id]);
  // Una columna marcada «resumen» (por ejemplo, «Valor en la selección») tiene prioridad sobre «valor».
  const colValor = columnas.find((c) => c.resumen && c.tipo === 'moneda') || columnas.find((c) => c.id === 'valor' && c.tipo === 'moneda' && c.total !== false);
  const colFecha = columnas.find((c) => c.id === 'fecha' && c.tipo === 'fecha');
  const caja = h('div', { class: 'mini-kpis detalle-resumen', role: 'status', 'aria-live': 'polite' });
  const dato = (etiqueta, valor) => h('div', null, h('span', null, etiqueta), h('strong', null, valor));
  caja.actualizar = (vis) => {
    limpiar(caja);
    caja.append(dato('Registros', numero(vis.length)));
    if (colValor) {
      const nums = vis.map(val(colValor)).filter((v) => typeof v === 'number' && Number.isFinite(v));
      caja.append(dato(colValor.titulo, nums.length ? moneda(nums.reduce((a, v) => a + v, 0)) : 'No disponible'));
    }
    if (colFecha) {
      const fs = vis.map(val(colFecha)).filter(Boolean).sort();
      caja.append(dato('Fechas de los registros', fs.length ? (fs[0] === fs[fs.length - 1] ? fecha(fs[0]) : `${fecha(fs[0])} – ${fecha(fs[fs.length - 1])}`) : 'Sin fechas'));
    }
  };
  return caja;
}

// acciones: botones adicionales junto a «Descargar Excel» (por ejemplo, «Ver origen del documento»).
// filtros / alcance: para una cifra que no usa todos los filtros activos (resumen anual), la descarga informa los suyos.
function abrirDetalle({ titulo, formula, columnas, filas, nombre = 'detalle', nota = null, alClic = null, ordenInicial = undefined, acciones = null, etiquetaFila = null, filtros = null, alcance = null }) {
  // Por defecto, los registros más recientes primero (antes salían en el orden del archivo).
  const orden = ordenInicial !== undefined ? ordenInicial : (columnas.some((c) => c.id === 'fecha') ? { id: 'fecha', dir: 'desc' } : null);
  // Si el detalle se abrió desde una tarjeta, su ficha (cifra completa, variación, período y fórmula) va arriba.
  const ficha = tomarFicha();
  const resumen = resumenDetalle(columnas);
  const t = tabla({ columnas, filas, porPagina: 20, alClic: alClic || ((f) => abrirRegistro(f)), acciones, leyenda: titulo, ordenInicial: orden, ocultarVacias: true, etiquetaFila,
    alFiltrar: resumen.actualizar,
    alDescargar: (visibles, { busqueda }) => ctx.descargar({ nombre, filtros, hojas: [{ nombre: 'Detalle', columnas, filas: visibles }],
      extra: [['Detalle', titulo], ...(alcance ? [['Alcance', alcance]] : []), ['Fórmula', formula || ''], ['Búsqueda dentro del detalle', busqueda || 'Ninguna'], ['Registros', String(visibles.length)]] }) });
  // Pantalla única: la ficha queda en una línea (cifra y variación) y lo demás (fórmula, período, alcance, notas) en «Cómo
  // se calcula» (ⓘ); la tabla ocupa el resto de la ventana y muestra las filas que caben.
  const extras = ficha ? [...ficha.querySelectorAll('.ficha-sub, .ficha-motivo, .ficha-ayuda')] : [];
  extras.forEach((el) => el.remove());
  const info = [formula ? h('p', null, h('strong', null, 'Fórmula: '), formula) : null, ...extras,
    alcance ? h('p', null, h('strong', null, 'Alcance: '), alcance) : null, nota ? avisoCaja(nota) : null].filter(Boolean);
  const cabDetalle = h('div', { class: 'detalle-cab' }, ficha, resumen,
    nota ? avisoBreve(avisoCaja(nota), titulo) : null,
    info.length ? botonInfo('Cómo se calcula', info, { etiqueta: 'Cómo se calcula' }) : null);
  abrirModal({ titulo, subtitulo: formula, ancho: 'grande', contenido: h('div', { class: 'detalle-cuerpo' }, cabDetalle, t) });
}

function abrirRegistro(x) {
  const pares = [
    [x.corte ? 'Fecha de corte del inventario' : 'Fecha', x.fecha ? fecha(x.fecha) : null], ['Almacén', x.corte ? x.almacen : null], ['Tipo de documento', TIPO_DOC[x.tipoDoc] || x.tipoDoc], ['Serie', x.serie], ['Número', x.numero],
    ['Cliente / proveedor', x.tercero], ['Nombre en el archivo', x.nombreOriginal !== x.tercero ? x.nombreOriginal : null], ['NIT', x.nif], ['Código del tercero', x.codigo],
    ['Canal', x.canal], ['Segmento comercial', x.segmentoNombre ? `${x.segmentoNombre}${x.paisDestino ? ` (destino: ${x.paisDestino})` : ''}` : null], ['Vendedor', x.vendedor], ['Referencia', x.referencia], ['Descripción', x.descripcion], ['Talla', x.talla], ['Color', x.color], ['Albarán', x.albaran],
    ['Grupo (según la referencia)', x.grupo ? `${GRUPOS_COMPRA[x.grupo] || x.grupo}${x.reglaGrupo ? ` (${x.reglaGrupo})` : ''}` : null],
    ['Grupos de sus líneas', x.grupos?.length ? x.grupos.map((g) => GRUPOS_COMPRA[g] || g).join(' y ') : null],
    ['Grupo de la serie', x.grupoSerie ? GRUPOS_COMPRA[x.grupoSerie] || x.grupoSerie : null],
    [x.grupo === 'gastos' ? 'Finalidad del gasto' : 'Categoría de compra', x.categoria ? `${x.categoria}${x.reglaFinalidad ? ` (regla: ${x.reglaFinalidad})` : x.grupo !== 'gastos' && x.regla ? ` (regla: ${x.regla})` : ''}` : null],
    ['Concepto', x.concepto && x.concepto !== x.categoria ? `${x.concepto}${x.regla ? ` (regla: ${x.regla})` : ''}` : null], ['Línea', x.linea ? `${x.linea}${x.lineaOriginal && x.lineaOriginal !== x.linea ? ` (original: ${x.lineaOriginal})` : ''}` : null],
    ['Unidad', x.unidad], ['Cantidad / unidades', typeof x.cantidad === 'number' ? numero(x.cantidad, 2) : typeof x.unidades === 'number' ? numero(x.unidades, 2) : null],
    ['Valor sin IVA', typeof x.valor === 'number' ? moneda(x.valor) : null], ['IVA', typeof x.impuestos === 'number' ? moneda(x.impuestos) : null],
    ['Total del documento (archivo)', typeof x.total === 'number' ? moneda(x.total) : null],
    ['Base del documento (archivo por documento)', typeof x.baseDoc === 'number' ? moneda(x.baseDoc) : null],
    ['Suma del detalle', typeof x.sumaLineas === 'number' ? moneda(x.sumaLineas) : null],
    ['Diferencia detalle − documento', typeof x.diferencia === 'number' ? moneda(x.diferencia) : null],
    ['Código de barras', x.codBarras], ['Existencia', typeof x.existencia === 'number' ? numero(x.existencia, 2) : null],
    ['Valoración del inventario', x.corte ? (typeof x.valoracion === 'number' ? moneda(x.valoracion) : 'No disponible') : null],
    ['Valoración ÷ existencia (promedio calculado)', typeof x.costoUnitario === 'number' ? moneda(x.costoUnitario) : null],
    ['Banco', x.banco], ['Cuenta', x.cuenta4 ? `****${x.cuenta4}` : null], ['Período del extracto', x.desde ? `${fecha(x.desde)} – ${fecha(x.hasta)}` : null],
    ['Saldo inicial', typeof x.saldoInicial === 'number' ? moneda(x.saldoInicial) : null], ['Saldo final', typeof x.saldoFinal === 'number' ? moneda(x.saldoFinal) : null],
    ['Página del saldo inicial', x.paginaInicial], ['Página del saldo final', x.paginaFinal],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  const o = x.origen || {};
  const carga = app.modelo.cargaPorId.get(o.carga);
  const origen = [
    ['Archivo de origen', o.archivo], ['Fila del archivo', o.fila], ['Tipo de carga', carga ? TIPOS_CARGA[carga.tipo] : null],
    ['Publicado el', carga?.publicado_en ? fechaHora(carga.publicado_en) : null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  const lista = (ps) => h('dl', { class: 'lista-datos' }, ps.map(([k, v]) => [h('dt', null, k), h('dd', null, String(v))]));
  const botonOriginal = ctx.esGestion && o.ruta ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: async () => {
    try { const url = await app.almacen.urlArchivo(o.ruta); window.open(url, '_blank', 'noopener'); } catch (e) { aviso(e.message, 'error'); }
  } }, 'Abrir archivo original') : null;
  // Pantalla única: los campos se agrupan en pestañas (documento, producto, valores, banco y origen) y cada pestaña se
  // reparte en páginas si no cabe. Ningún campo se omite.
  const GRUPOS_REGISTRO = [
    ['Documento', ['Fecha', 'Fecha de corte del inventario', 'Almacén', 'Tipo de documento', 'Serie', 'Número', 'Cliente / proveedor', 'Nombre en el archivo', 'NIT', 'Código del tercero', 'Canal', 'Segmento comercial', 'Vendedor', 'Grupo (según la serie)', 'Categoría de compra']],
    ['Producto', ['Referencia', 'Descripción', 'Talla', 'Color', 'Albarán', 'Línea', 'Unidad', 'Cantidad / unidades', 'Código de barras', 'Existencia']],
    ['Valores', ['Valor sin IVA', 'IVA', 'Total del documento (archivo)', 'Base del documento (archivo por documento)', 'Suma del detalle', 'Diferencia detalle − documento', 'Valoración del inventario', 'Valoración ÷ existencia (promedio calculado)']],
    ['Banco', ['Banco', 'Cuenta', 'Período del extracto', 'Saldo inicial', 'Saldo final', 'Página del saldo inicial', 'Página del saldo final']],
  ];
  const usados = new Set();
  const grupos = GRUPOS_REGISTRO.map(([n, claves]) => {
    const ps = pares.filter(([k]) => claves.includes(k));
    ps.forEach((p) => usados.add(p));
    return [n, ps];
  });
  const otros = pares.filter((p) => !usados.has(p));
  if (otros.length) grupos[0][1].push(...otros);
  const secciones = [...grupos.filter(([, ps]) => ps.length).map(([n, ps]) => [n, [lista(ps)]]),
    ['Origen', [lista(origen), botonOriginal, !ctx.esGestion && o.ruta ? h('p', { class: 'nota' }, 'El archivo original está disponible para el rol de Gestión.') : null].filter(Boolean)]];
  const paneles = secciones.map(([, nodos]) => h('div', { class: 'registro-panel', role: 'tabpanel' }, h('div', { class: 'registro-hoja' }, nodos)));
  const botones = secciones.map(([n], i) => h('button', { type: 'button', role: 'tab', class: 'pantalla-pestana', 'aria-selected': 'false', onclick: () => mostrar(i) }, n));
  function mostrar(i) {
    paneles.forEach((p, k) => { p.hidden = k !== i; });
    botones.forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.classList.toggle('activa', k === i); b.tabIndex = k === i ? 0 : -1; });
    requestAnimationFrame(() => paginarHijos(paneles[i]));
  }
  abrirModal({ titulo: 'Registro de origen', ancho: 'normal', ajustado: true, contenido: h('div', { class: 'registro' },
    h('div', { class: 'pantalla-pestanas', role: 'tablist', 'aria-label': 'Grupos de datos del registro' }, botones), paneles) });
  mostrar(0);
}

export { formatear };

iniciar();
