// Arranque, sesión, estructura, navegación y filtros globales del tablero.
import { crearAlmacen } from './store/almacen.js';
import { CONFIG_DEFECTO, mezclarConfig, GRUPOS_COMPRA } from './modelo/config_defecto.js';
import { construirModelo } from './modelo/datos.js';
import { FILTROS_VACIOS, APLICA, rangoFiltro, rangoEfectivo, coberturaCompras, textosGrupo } from './modelo/consultas.js';
import { revisarCalidad } from './modelo/calidad.js';
import { h, limpiar, aviso, guardarPreferencia, leerPreferencia } from './util/dom.js';
import { fecha, fechaHora, mesCorto, MESES, moneda, numero } from './util/formato.js';
import { abrirModal, tabla, selector, selectorBuscable, cargando, avisoCaja, formatear, esMovil } from './ui/componentes.js';
import { destruirGraficos } from './ui/graficos.js';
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

const VISTAS = [
  { id: 'resumen', nombre: 'Resumen', icono: '◎', mod: vResumen, movil: true },
  { id: 'ventas', nombre: 'Ventas', icono: '↗', mod: vVentas, movil: true },
  // Compras y gastos en secciones separadas (pedido de la usuaria, 11/12/2026): la misma vista, con el grupo fijo según
  // Configuración → Series de documentos de compra. En estas dos secciones el filtro «Compras o gastos» no se usa.
  { id: 'compras', nombre: 'Compras', icono: '↘', mod: vCompras, movil: true, grupo: 'compras' },
  { id: 'gastos', nombre: 'Gastos', icono: '⊖', mod: vCompras, movil: true, grupo: 'gastos' },
  { id: 'lineas', nombre: 'Líneas y productos', icono: '▦', mod: vLineas },
  { id: 'bancos', nombre: 'Bancos', icono: '⌂', mod: vBancos, movil: true },
  { id: 'inventario', nombre: 'Inventario', icono: '▤', mod: vInventario },
  { id: 'tiempo', nombre: 'Línea de tiempo', icono: '◷', mod: vTiempo },
  { id: 'comparar', nombre: 'Comparaciones', icono: '⇄', mod: vComparar },
  { id: 'calidad', nombre: 'Calidad y alertas', icono: '⚑', mod: vCalidad },
  { id: 'cargar', nombre: 'Cargar datos', icono: '⇪', mod: vCargar, gestion: true },
  { id: 'historial', nombre: 'Historial de cargas', icono: '☰', mod: vHistorial, gestion: true },
  { id: 'configuracion', nombre: 'Configuración', icono: '⚙', mod: vConfig, gestion: true },
];

const CLAVE_MENU = 'sf_menu_contraido'; // localStorage: '1' = menú lateral solo con íconos

const ETIQUETAS_FILTRO = { cliente: 'Cliente', proveedor: 'Proveedor', vendedor: 'Vendedor', linea: 'Línea', producto: 'Producto', grupo: 'Compras o gastos', categoria: 'Categoría de compra', banco: 'Banco', cuenta: 'Cuenta' };
const NOMBRE_MODULO = { ventas: 'ventas', compras: 'compras', bancos: 'bancos', inventario: 'inventario' };
// «ventas, compras e inventario»
const modulosDe = (k) => {
  const n = APLICA[k].map((x) => NOMBRE_MODULO[x]);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} ${/^i/.test(n[n.length - 1]) ? 'e' : 'y'} ${n[n.length - 1]}` : n[0];
};
// Módulos de datos que muestra cada sección. Las secciones que no figuran (resumen, línea de tiempo, comparaciones,
// calidad) combinan varios módulos y cada filtro actúa en la parte que le corresponde.
const MODULOS_VISTA = { ventas: ['ventas'], compras: ['compras'], gastos: ['compras'], bancos: ['bancos'], lineas: ['ventas', 'compras'], inventario: ['inventario'] };
// Grupo fijo de la sección actual (Compras o Gastos) y filtros que la sección usa: los elegidos, con ese grupo.
const grupoDeVista = () => VISTAS.find((v) => v.id === app.vista)?.grupo || '';
const filtrosEfectivos = () => (grupoDeVista() ? { ...app.filtros, grupo: grupoDeVista() } : app.filtros);
// Sección que muestra un grupo de compras: los gastos van a «Gastos»; compras de inventario (y sin grupo), a «Compras».
export const vistaDeGrupo = (grupo) => (grupo === 'gastos' ? 'gastos' : 'compras');
const noAplicaEnVista = (k) => {
  const mods = MODULOS_VISTA[app.vista];
  return !!mods && !APLICA[k].some((x) => mods.includes(x));
};

const app = { almacen: null, sesion: null, config: null, modelo: null, filtros: { ...FILTROS_VACIOS }, vista: 'resumen', calidad: null, raiz: null, contenido: null, barra: null };
// Celular: ¿está desplegado el período consultado y la cobertura en la barra de contexto?
let metaMovilAbierta = false;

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
  descargar({ nombre, hojas, extra = [] }) {
    try {
      const archivo = descargarExcel({ nombre, info: infoExportacion(extra), hojas });
      aviso(`Descarga generada: ${archivo}`, 'ok');
    } catch (e) { aviso(`No se pudo generar el Excel: ${e.message}`, 'error'); }
  },
  textoFiltros,
  TIPO_DOC,
};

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
  app.filtros = { ...FILTROS_VACIOS, ...(guardados || {}) };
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
  const nav = h('nav', { class: 'nav-lateral', id: 'nav-lateral', 'aria-label': 'Secciones' }, h('ul', null, vistas.map((v) => h('li', null,
    h('a', { href: `#/${v.id}`, class: 'nav-enlace', dataset: { vista: v.id } }, h('span', { class: 'nav-icono', 'aria-hidden': 'true' }, v.icono), h('span', { class: 'nav-texto' }, v.nombre))))));
  const masItems = vistas.filter((v) => !v.movil);
  const navMovil = h('nav', { class: 'nav-movil', 'aria-label': 'Secciones principales' },
    vistas.filter((v) => v.movil).map((v) => h('a', { href: `#/${v.id}`, class: 'nav-movil-enlace', dataset: { vista: v.id }, 'aria-label': v.nombre }, h('span', { 'aria-hidden': 'true', class: 'nav-icono' }, v.icono), h('span', { 'aria-hidden': 'true' }, v.nombreMovil || v.nombre))),
    h('button', { type: 'button', class: 'nav-movil-enlace', onclick: () => {
      const cerrar = abrirModal({ titulo: 'Más secciones', ancho: 'peq', contenido: h('ul', { class: 'lista-mas' }, masItems.map((v) => h('li', null,
        h('a', { href: `#/${v.id}`, class: 'nav-enlace', onclick: () => cerrar() }, h('span', { class: 'nav-icono', 'aria-hidden': 'true' }, v.icono), v.nombre)))) });
    } }, h('span', { 'aria-hidden': 'true', class: 'nav-icono' }, '⋯'), h('span', null, 'Más')));

  // Menú lateral encogible (computador), como en Gmail: el botón de tres rayas lo deja solo con íconos y amplía el
  // espacio del contenido; la preferencia se recuerda en este navegador. En celular se usa la barra inferior.
  const cuerpo = h('div', { class: 'cuerpo' });
  const btnMenu = h('button', { type: 'button', class: 'btn-menu', 'aria-controls': 'nav-lateral' },
    [1, 2, 3].map(() => h('span', { class: 'btn-menu-raya', 'aria-hidden': 'true' })));
  const aplicarMenu = (contraido) => {
    cuerpo.classList.toggle('menu-contraido', contraido);
    const texto = contraido ? 'Ampliar el menú lateral' : 'Contraer el menú lateral';
    btnMenu.setAttribute('aria-expanded', String(!contraido));
    btnMenu.setAttribute('aria-label', texto);
    btnMenu.title = texto;
  };
  btnMenu.addEventListener('click', () => {
    const contraido = !cuerpo.classList.contains('menu-contraido');
    aplicarMenu(contraido);
    try { localStorage.setItem(CLAVE_MENU, contraido ? '1' : '0'); } catch { /* sin almacenamiento: solo esta sesión */ }
  });
  aplicarMenu((() => { try { return localStorage.getItem(CLAVE_MENU) === '1'; } catch { return false; } })());

  const rolTxt = ctx.esGestion ? 'Gestión' : 'Consulta';
  const cab = h('header', { class: 'cabecera' },
    btnMenu,
    h('a', { href: '#/resumen', class: 'cab-marca', 'aria-label': 'Ir al resumen' }, h('img', { src: 'assets/logo.png', alt: 'SEN ÍNTIMO', class: 'logo-cab' })),
    // En celular se muestra «San Fiorano» para que la cabecera quede en una línea.
    h('div', { class: 'cab-titulo' }, h('span', { class: 'cab-empresa' }, h('span', { class: 'cab-empresa-pre' }, 'Industrias '), 'San Fiorano'), h('span', { class: 'cab-sub' }, 'Tablero ejecutivo · ventas, compras, bancos e inventario')),
    h('div', { class: 'cab-usuario' },
      // Con el selector de simulación (solo prueba local), la insignia repite el rol: en celular se oculta.
      h('span', { class: 'cab-nombre' }, app.sesion.usuario.saludo ? [`${app.sesion.usuario.saludo}, `, h('strong', null, app.sesion.usuario.nombre)] : app.sesion.usuario.nombre), h('span', { class: `insignia insignia-${app.sesion.rol}${app.almacen.modo === 'local' ? ' insignia-con-simulador' : ''}` }, rolTxt),
      app.almacen.modo === 'local' ? h('select', { class: 'campo campo-peq', 'aria-label': 'Simular rol (solo prueba local)', onchange: (e) => { app.almacen.cambiarRolLocal(e.target.value); location.reload(); } },
        h('option', { value: 'gestion', selected: ctx.esGestion }, 'Simular: Gestión'), h('option', { value: 'consulta', selected: !ctx.esGestion }, 'Simular: Consulta')) : null,
      app.almacen.modo !== 'local' ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: async () => { await app.almacen.cerrarSesion(); location.hash = ''; location.reload(); } }, 'Salir') : null));

  app.barra = h('div', { class: 'barra-contexto' });
  app.contenido = h('main', { class: 'contenido', id: 'contenido', tabindex: '-1' });
  cuerpo.append(nav, h('div', { class: 'columna' }, app.barra, app.contenido));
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
  // En celular el nombre no cabe en la cabecera: el saludo se muestra como aviso al entrar.
  const saludo = textoSaludo();
  if (saludo && esMovil()) aviso(saludo, 'ok', 6000);
  window.addEventListener('hashchange', enrutar);
}

function enrutar() {
  const id = (location.hash.match(/^#\/([a-z]+)/) || [])[1] || 'resumen';
  const v = VISTAS.find((x) => x.id === id) || VISTAS[0];
  app.vista = v.id;
  document.querySelectorAll('[data-vista]').forEach((a) => {
    if (a.dataset.vista === v.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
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
  try {
    const r = v.mod.render(app.contenido, ctx);
    if (r && r.catch) r.catch((e) => { console.error(e); app.contenido.appendChild(avisoCaja(`Error al mostrar la sección: ${e.message}`, 'error')); });
  } catch (e) {
    console.error(e);
    app.contenido.appendChild(avisoCaja(`Error al mostrar la sección: ${e.message}`, 'error'));
  }
  if (app.seccion) {
    const s = app.seccion; app.seccion = null;
    requestAnimationFrame(() => document.getElementById(`sec-${s}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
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
  const lista = { cliente: L.clientes, proveedor: L.proveedores, producto: L.productos, cuenta: L.cuentas, grupo: L.grupos }[clave];
  return lista ? (lista.find((o) => o.id === valor)?.nombre || valor) : valor;
}

// En las descargas: los filtros con los que se calculó la sección (en Compras o Gastos, con su grupo).
function textoFiltros() {
  const f = filtrosEfectivos();
  const out = [];
  for (const k of Object.keys(ETIQUETAS_FILTRO)) if (f[k]) out.push(`${ETIQUETAS_FILTRO[k]}: ${nombreFiltro(k, f[k])} (aplica a ${modulosDe(k)})`);
  return out;
}

function pintarBarra() {
  const b = app.barra;
  if (!b || !app.modelo) return;
  limpiar(b);
  const f = app.filtros;
  // En Compras y Gastos el grupo lo fija la sección: el filtro «Compras o gastos» no se muestra ni se cuenta allí
  // (lo elegido se conserva para Resumen, Línea de tiempo y Comparaciones).
  const grupoFijo = grupoDeVista();
  const fe = filtrosEfectivos();
  const m = app.modelo;
  const L = m.listas;
  const set = (k) => (v) => ctx.setFiltros({ [k]: v });
  const usaFiltro = (k) => !!f[k] && !(k === 'grupo' && grupoFijo);
  // El cliente va en la fila principal; «Más filtros» cuenta solo los que están dentro del panel.
  const avanzados = ['proveedor', 'vendedor', 'linea', 'producto', 'grupo', 'categoria', 'banco', 'cuenta'].filter(usaFiltro).length;
  const abierto = leerPreferencia('filtros_abiertos', false);

  const sinDetalle = !m.ventas.tieneDetalle;
  const nombreVista = VISTAS.find((v) => v.id === app.vista)?.nombre || '';
  // Los filtros sin relación con la sección actual se atenúan y se rotulan; siguen editables porque se conservan
  // al cambiar de sección.
  const marcar = (k, el) => {
    if (!noAplicaEnVista(k)) return el;
    el.classList.add('campo-no-aplica');
    el.appendChild(h('small', { class: 'campo-no-aplica-nota' }, `No aplica en ${nombreVista}`));
    return el;
  };
  const campoCliente = selectorBuscable({ etiqueta: 'Cliente', opciones: L.clientes, valor: f.cliente, alCambiar: set('cliente'), placeholder: 'Todos los clientes' });
  campoCliente.classList.add('campo-cliente');

  const periodo = h('div', { class: 'filtros-periodo' },
    selector({ etiqueta: 'Año', opciones: m.anios.map((a) => ({ id: a, nombre: a })), valor: f.anio, alCambiar: set('anio') }),
    selector({ etiqueta: 'Mes', opciones: MESES.map((n, i) => ({ id: String(i + 1).padStart(2, '0'), nombre: n[0].toUpperCase() + n.slice(1) })), valor: f.mes, alCambiar: set('mes') }),
    h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Desde'), h('input', { type: 'date', class: 'campo', value: f.desde, onchange: (e) => set('desde')(e.target.value) })),
    h('label', { class: 'campo-grupo' }, h('span', { class: 'campo-etiqueta' }, 'Hasta'), h('input', { type: 'date', class: 'campo', value: f.hasta, onchange: (e) => set('hasta')(e.target.value) })),
    marcar('cliente', campoCliente),
    h('div', { class: 'filtros-botones' },
      h('button', { type: 'button', class: 'btn btn-sec', 'aria-expanded': String(abierto), onclick: () => { guardarPreferencia('filtros_abiertos', !abierto); pintarBarra(); } },
        `Más filtros${avanzados ? ` (${avanzados})` : ''}`),
      h('button', { type: 'button', class: 'btn btn-pri-borde', onclick: () => ctx.setFiltros({ ...FILTROS_VACIOS, anio: predeterminadoAnio() }) }, 'Restablecer filtros')));

  const panel = abierto ? h('div', { class: 'filtros-avanzados' },
    marcar('proveedor', selectorBuscable({ etiqueta: 'Proveedor', opciones: L.proveedores, valor: f.proveedor, alCambiar: set('proveedor') })),
    marcar('vendedor', selector({ etiqueta: `Vendedor${sinDetalle ? ' (sin datos)' : ''}`, opciones: L.vendedores, valor: f.vendedor, alCambiar: set('vendedor') })),
    marcar('linea', selector({ etiqueta: 'Línea', opciones: L.lineas, valor: f.linea, alCambiar: set('linea') })),
    marcar('producto', selectorBuscable({ etiqueta: 'Producto / referencia', opciones: L.productos, valor: f.producto, alCambiar: set('producto') })),
    grupoFijo ? null : marcar('grupo', selector({ etiqueta: 'Compras o gastos', opciones: L.grupos, valor: f.grupo, alCambiar: set('grupo') })),
    marcar('categoria', selector({ etiqueta: 'Categoría de compra', opciones: L.categorias, valor: f.categoria, alCambiar: set('categoria') })),
    marcar('banco', selector({ etiqueta: `Banco${L.bancos.length ? '' : ' (sin datos)'}`, opciones: L.bancos, valor: f.banco, alCambiar: set('banco') })),
    marcar('cuenta', selector({ etiqueta: `Cuenta${L.cuentas.length ? '' : ' (sin datos)'}`, opciones: L.cuentas, valor: f.cuenta, alCambiar: set('cuenta') }))) : null;

  const chips = [];
  if (f.anio || f.mes || f.desde || f.hasta) chips.push(h('span', { class: 'chip chip-periodo' }, `Período: ${textoPeriodo(f)}`));
  for (const k of Object.keys(ETIQUETAS_FILTRO)) {
    if (!usaFiltro(k)) continue;
    const fuera = noAplicaEnVista(k);
    chips.push(h('span', { class: `chip${fuera ? ' chip-no-aplica' : ''}`, title: `Aplica a ${modulosDe(k)}${fuera ? `; no a ${nombreVista}` : ''}` },
      `${ETIQUETAS_FILTRO[k]}: ${nombreFiltro(k, f[k])}`, h('small', null, ` · aplica a ${modulosDe(k)}${fuera ? ` (no a ${nombreVista})` : ''}`),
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
  const meta = h('div', { id: 'meta-contexto', class: `meta-contexto${metaMovilAbierta ? ' meta-abierta' : ''}` },
    h('span', null, h('strong', null, 'Período consultado: '), `ventas ${rv ? `${fecha(rv.desde)} – ${fecha(rv.hasta)}` : 'sin datos'} · ${etiquetaC} ${rc ? `${fecha(rc.desde)} – ${fecha(rc.hasta)}` : 'sin datos'}`),
    h('span', { class: 'meta-sin-movil' }, h('strong', null, 'Fecha de corte: '), textoCorte),
    h('span', null, h('strong', null, 'Cobertura: '), `ventas ${cob(m.cobertura.ventas)} · ${gruposDistintos ? `compras ${cob(cg.compras)} · gastos ${cob(cg.gastos)}` : `compras ${cob(m.cobertura.compras)}`} · bancos ${m.bancos.extractos.length ? cob(m.cobertura.bancos) : 'sin extractos'}`),
    h('span', { class: 'meta-sin-movil' }, h('strong', null, 'Última actualización: '), textoActualizacion),
    h('span', { class: 'meta-iva meta-sin-movil' }, 'Valores en pesos colombianos, sin IVA.'));
  // Celular: fecha de corte y última actualización siempre visibles en dos líneas; período consultado y cobertura
  // se despliegan con el botón (los meses incompletos también se señalan en cada gráfico y comparación).
  const metaMovil = h('div', { class: 'meta-movil' },
    h('span', null, h('strong', null, 'Corte: '), textoCorte),
    h('span', null, h('strong', null, 'Actualizado: '), textoActualizacion, h('span', { class: 'meta-iva' }, ' · Sin IVA')),
    h('button', { type: 'button', class: 'btn-enlace meta-movil-mas', 'aria-expanded': String(metaMovilAbierta), 'aria-controls': 'meta-contexto',
      onclick: () => { metaMovilAbierta = !metaMovilAbierta; pintarBarra(); } }, metaMovilAbierta ? 'Ocultar período y cobertura' : 'Ver período consultado y cobertura'));

  // En celular los controles se pliegan para que las cifras queden a la vista; los filtros activos,
  // la fecha de corte, la cobertura y la última actualización siguen visibles debajo.
  const movilAbierto = leerPreferencia('filtros_movil_abiertos', false);
  const activos = avanzados + (f.cliente ? 1 : 0) + (f.mes ? 1 : 0) + (f.desde || f.hasta ? 1 : 0);
  const botonMovil = h('button', {
    type: 'button', class: 'btn btn-sec btn-filtros-movil', 'aria-expanded': String(movilAbierto), 'aria-controls': 'controles-filtro',
    onclick: () => { guardarPreferencia('filtros_movil_abiertos', !movilAbierto); pintarBarra(); },
  }, `${movilAbierto ? 'Ocultar filtros' : 'Filtros y período'}${activos ? ` (${activos} activos)` : ''}`);

  b.append(botonMovil, h('div', { id: 'controles-filtro', class: `filtros${movilAbierto ? '' : ' filtros-plegados'}`, role: 'search', 'aria-label': 'Filtros' }, periodo, panel),
    h('div', { class: 'chips', 'aria-live': 'polite' }, chips.length ? chips : h('span', { class: 'chip chip-vacio' }, 'Sin filtros activos')), metaMovil, meta);
}

// ---------------------------------------------------------------- Detalle y registro de origen
function infoExportacion(extra = []) {
  const f = app.filtros;
  const m = app.modelo;
  const tf = textoFiltros();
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
    ['Base de cálculo', 'Pesos colombianos sin IVA. Ventas: base imponible por documento; las notas crédito ya vienen en negativo y se suman una sola vez. Compras y gastos: importe sin IVA por referencia; documentos sin detalle, con su base imponible. Compras (de inventario) y gastos se separan por la serie del documento (Configuración).'],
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
function abrirDetalle({ titulo, formula, columnas, filas, nombre = 'detalle', nota = null, alClic = null, ordenInicial = undefined, acciones = null, etiquetaFila = null }) {
  // Por defecto, los registros más recientes primero (antes salían en el orden del archivo).
  const orden = ordenInicial !== undefined ? ordenInicial : (columnas.some((c) => c.id === 'fecha') ? { id: 'fecha', dir: 'desc' } : null);
  const resumen = resumenDetalle(columnas);
  const t = tabla({ columnas, filas, porPagina: 20, alClic: alClic || ((f) => abrirRegistro(f)), acciones, leyenda: titulo, ordenInicial: orden, ocultarVacias: true, etiquetaFila,
    alFiltrar: resumen.actualizar,
    alDescargar: (visibles, { busqueda }) => ctx.descargar({ nombre, hojas: [{ nombre: 'Detalle', columnas, filas: visibles }],
      extra: [['Detalle', titulo], ['Fórmula', formula || ''], ['Búsqueda dentro del detalle', busqueda || 'Ninguna'], ['Registros', String(visibles.length)]] }) });
  abrirModal({ titulo, subtitulo: formula, ancho: 'grande', contenido: h('div', null, nota ? avisoCaja(nota) : null, resumen, t) });
}

function abrirRegistro(x) {
  const pares = [
    [x.corte ? 'Fecha de corte del inventario' : 'Fecha', x.fecha ? fecha(x.fecha) : null], ['Almacén', x.corte ? x.almacen : null], ['Tipo de documento', TIPO_DOC[x.tipoDoc] || x.tipoDoc], ['Serie', x.serie], ['Número', x.numero],
    ['Cliente / proveedor', x.tercero], ['Nombre en el archivo', x.nombreOriginal !== x.tercero ? x.nombreOriginal : null], ['NIT', x.nif], ['Código del tercero', x.codigo],
    ['Canal', x.canal], ['Vendedor', x.vendedor], ['Referencia', x.referencia], ['Descripción', x.descripcion], ['Talla', x.talla], ['Color', x.color], ['Albarán', x.albaran],
    ['Grupo (según la serie)', x.grupo ? GRUPOS_COMPRA[x.grupo] || x.grupo : null],
    ['Categoría de compra', x.categoria ? `${x.categoria} (regla: ${x.regla})` : null], ['Línea', x.linea ? `${x.linea}${x.lineaOriginal && x.lineaOriginal !== x.linea ? ` (original: ${x.lineaOriginal})` : ''}` : null],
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
  abrirModal({ titulo: 'Registro de origen', ancho: 'normal', contenido: h('div', null, lista(pares), h('h3', null, 'Trazabilidad'), lista(origen), botonOriginal,
    !ctx.esGestion && o.ruta ? h('p', { class: 'nota' }, 'El archivo original está disponible para el rol de Gestión.') : null) });
}

export { formatear };

iniciar();
