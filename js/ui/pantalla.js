// Pantalla única (pedido de la usuaria, 15/12/2026): cada sección cabe completa en el área visible del navegador, sin
// desplazamiento vertical ni horizontal. Nada se elimina para que quepa: el detalle se consulta por pestañas, páginas y
// ventanas.
//
// organizarVista() toma lo que dibujó la vista y lo reparte así:
//  - arriba, fijo y compacto: título, tarjetas de cifras, barra de filtros y pestañas propias de la vista;
//  - abajo, el «escenario», que ocupa el resto de la altura: muestra un informe (tarjeta) a la vez y se elige con
//    pestañas. Si un informe tiene gráfica y tabla, se ve una de las dos («Gráfica» / «Datos»). Las listas y formularios
//    largos se reparten en páginas (Anterior / Siguiente);
//  - las notas, explicaciones y avisos largos pasan a un botón de información (ⓘ); los avisos importantes dejan además
//    una línea breve visible que abre su texto completo.
// El tamaño se recalcula al cambiar el de la ventana (ResizeObserver): gráficas y filas de tablas se ajustan al espacio.
import { h, nuevoId, guardarPreferencia, leerPreferencia } from '../util/dom.js';
import { abrirModal, esMovil } from './componentes.js';
import { icono } from './iconos.js';

// Informe activo de cada sección (y de cada ranura del resumen), recordado en este navegador.
const CLAVE_ACTIVOS = 'pantalla_activos';
const activos = () => leerPreferencia(CLAVE_ACTIVOS, {}) || {};
const recordar = (clave, valor) => { const a = activos(); a[clave] = valor; guardarPreferencia(CLAVE_ACTIVOS, a); };
// Una sección puede pedir que se abra un informe la próxima vez que se dibuje (p. ej., la cola tras elegir archivos).
export const elegirInforme = recordar;

const SEL_INFO = ':scope > p.nota, :scope > .nota-plegable, :scope > .caja, :scope > .nota-cobertura, :scope > .linea-comparacion, :scope > details:not(.panel-conservar)';
const esAvisoFuerte = (el) => el.matches('.caja-aviso, .caja-error');
// Un aviso o una nota con campos de formulario (una casilla, una fecha) se queda a la vista: es parte de un paso que
// hay que completar (por ejemplo, «excluir registros fuera del período» en el asistente de carga). Las notas con solo
// botones o enlaces («Ver documentos») sí pasan a la ventana ⓘ, con el mismo nodo: sus botones siguen funcionando.
const interactivo = (el) => !!el.querySelector('input, select, textarea');
const textoDe = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
// Primera oración de un aviso, para la línea breve visible.
const primeraFrase = (t) => { const m = t.match(/^(.{20,160}?[.:;])(\s|$)/); return m ? m[1] : t.slice(0, 140); };

// ---------------------------------------------------------------- Información (ⓘ)
// Ventana con notas y explicaciones. Si no caben, se reparten en páginas.
export function abrirInfo(titulo, nodos) {
  const lista = h('div', { class: 'info-lista' }, nodos.filter(Boolean).map((n) => (typeof n === 'string' ? h('p', null, n) : n)));
  abrirModal({ titulo, ancho: 'normal', ajustado: true, contenido: lista });
  requestAnimationFrame(() => paginarHijos(lista));
}

// Botón ⓘ. nodos: lista de nodos o función que los devuelve al pulsar (para contenido que cambia).
export function botonInfo(titulo, nodos, { etiqueta = 'Información' } = {}) {
  return h('button', { type: 'button', class: 'btn-info', 'aria-label': `${etiqueta}: ${titulo}`, title: etiqueta,
    // Los nodos originales (no copias): así sus botones conservan su acción. Al cerrar la ventana quedan fuera de la página
    // y se vuelven a mostrar al abrirla otra vez.
    onclick: () => abrirInfo(titulo, typeof nodos === 'function' ? nodos() : nodos) },
  icono('info', { clase: 'icono btn-info-icono', grosor: 2 }));
}

// Aviso breve: la primera frase visible en una línea; al pulsar, el texto completo.
export function avisoBreve(caja, titulo) {
  const texto = textoDe(caja);
  const tipo = caja.classList.contains('caja-error') ? 'error' : 'aviso';
  return h('button', { type: 'button', class: `aviso-breve aviso-breve-${tipo}`, title: texto, 'aria-label': `Aviso: ${texto}. Ver completo`,
    onclick: () => abrirInfo(titulo, [caja]) },
  icono('alerta', { clase: 'icono aviso-breve-icono', grosor: 2 }), h('span', { class: 'aviso-breve-texto' }, primeraFrase(texto)));
}

// ---------------------------------------------------------------- Páginas de contenido
// Reparte los hijos de un contenedor de altura fija en páginas que caben, con «Anterior» y «Siguiente». Si el contenedor
// tiene un solo hijo con varios hijos (una lista, un formulario), se pagina ese hijo. Una tabla (no interactiva) se
// pagina por filas, conservando el encabezado. Los elementos .acciones (Guardar, Volver…) quedan siempre visibles.
// Se recalcula al cambiar el tamaño y cuando cambia el contenido (por ejemplo, al agregar una fila).
export function paginarHijos(cont, { alCambiar = null } = {}) {
  if (!cont || cont.__paginado) return;
  cont.__paginado = true;
  const lista = elegirLista(cont);
  const esDl = lista.tagName === 'DL';
  // Unidades que se paginan: cada hijo (en una lista de definiciones, cada término con sus descripciones).
  const unidades = () => {
    const hijos = [...lista.children].filter((x) => !x.matches('.acciones, .paginador'));
    if (!esDl) return hijos.map((x) => [x]);
    const u = [];
    for (const x of hijos) { if (x.tagName === 'DT' || !u.length) u.push([x]); else u[u.length - 1].push(x); }
    return u;
  };
  let paginas = [[]];
  let pagina = 0;
  let cuenta = -1;
  const txt = h('span', { class: 'paginador-texto', 'aria-live': 'polite' });
  const ant = h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ir(pagina - 1) }, '← Anterior');
  const sig = h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ir(pagina + 1) }, 'Siguiente →');
  const pie = h('div', { class: 'paginador', hidden: true }, ant, txt, sig);
  cont.classList.add('paginado');
  cont.after(pie);
  function mostrar() {
    const en = new Set((paginas[pagina] || []).flat());
    for (const u of unidades()) for (const it of u) { if (en.has(it)) delete it.dataset.pagOculto; else it.dataset.pagOculto = ''; }
    pie.hidden = paginas.length <= 1;
    txt.textContent = `Página ${pagina + 1} de ${paginas.length}`;
    ant.disabled = pagina === 0;
    sig.disabled = pagina >= paginas.length - 1;
    alCambiar?.(pagina, paginas.length);
  }
  function ir(p) { pagina = Math.max(0, Math.min(paginas.length - 1, p)); mostrar(); }
  // El pie de páginas va fuera del contenedor: al aparecer, el contenedor se achica y el cálculo se repite (solo puede
  // dar más páginas, así que no oscila).
  function calcular({ alFinal = false } = {}) {
    if (!cont.isConnected || !cont.offsetParent) return;
    const us = unidades();
    if (!us.length) { paginas = [[]]; pagina = 0; mostrar(); return; }
    const previa = paginas[pagina]?.[0]?.[0];
    for (const u of us) for (const it of u) delete it.dataset.pagOculto;
    const caja = (u) => {
      const rs = u.map((x) => x.getBoundingClientRect());
      return { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
    };
    const cajas = us.map(caja);
    // Lo que no se pagina (encabezado de la tabla, títulos, botones, márgenes) se ve en todas las páginas: se descuenta.
    const span = cajas[cajas.length - 1].bottom - cajas[0].top;
    const fijo = Math.max(0, cont.scrollHeight - span);
    const alto = Math.max(30, cont.clientHeight - fijo - 2);
    const nuevas = [];
    let actual = [];
    let inicio = null;
    us.forEach((u, k) => {
      const r = cajas[k];
      if (inicio === null) inicio = r.top;
      if (actual.length && r.bottom - inicio > alto) { nuevas.push(actual); actual = []; inicio = r.top; }
      actual.push(u);
    });
    nuevas.push(actual);
    paginas = nuevas;
    // Alto de cada elemento al repartir: si después cambia (tipografía que termina de cargar, ancho distinto), se reparte de nuevo.
    altos = new Map(us.map((u, k) => [u[0], cajas[k].bottom - cajas[k].top]));
    if (roUnidades) { roUnidades.disconnect(); us.forEach((u) => roUnidades.observe(u[0])); }
    // Se conserva la página del primer elemento visible; si ese elemento ya no existe (se volvió a dibujar la lista),
    // el mismo número de página.
    const k = previa ? paginas.findIndex((pg) => pg.some((u) => u.includes(previa))) : -1;
    pagina = alFinal ? paginas.length - 1 : k >= 0 ? k : Math.min(pagina, paginas.length - 1);
    mostrar();
  }
  let espera = null;
  const programar = (op) => { cancelAnimationFrame(espera); espera = requestAnimationFrame(() => calcular(op)); };
  // Solo cuentan los elementos visibles (los de otras páginas miden 0 al estar ocultos) y una diferencia real de alto,
  // para no repartir de nuevo al ocultar o mostrar páginas.
  let altos = new Map();
  const roUnidades = 'ResizeObserver' in window ? new ResizeObserver((entradas) => {
    if (!cont.isConnected) { roUnidades.disconnect(); return; }
    const cambio = entradas.some((e) => {
      if (e.target.dataset.pagOculto !== undefined || !e.target.isConnected) return false;
      const antes = altos.get(e.target);
      const alto = e.target.getBoundingClientRect().height;
      return antes !== undefined && alto > 0 && Math.abs(alto - antes) > 1.5;
    });
    if (cambio) programar();
  }) : null;
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => { if (!cont.isConnected) { ro.disconnect(); return; } programar(); });
    ro.observe(cont);
  }
  // Filas o elementos agregados (por ejemplo, «+ Agregar fila»): se recalcula y, si creció, se va a la última página.
  const mo = new MutationObserver(() => {
    if (!cont.isConnected) { mo.disconnect(); return; }
    const n = unidades().length;
    const crecio = cuenta >= 0 && n > cuenta;
    cuenta = n;
    programar({ alFinal: crecio });
  });
  mo.observe(lista, { childList: true });
  cuenta = unidades().length;
  requestAnimationFrame(() => calcular());
  cont.irAPaginaDe = (el) => { const i = paginas.findIndex((pg) => pg.some((u) => u.some((x) => x === el || x.contains(el)))); if (i >= 0) ir(i); };
}

// Qué se reparte en páginas: si el contenedor tiene un solo hijo (o una sola lista o tabla junto a pocos elementos, como
// el botón «+ Agregar fila»), se baja a esa lista; los demás elementos quedan fijos, visibles en todas las páginas.
const NO_BAJAR = '.tabla-bloque, .grafico, canvas, img, svg, input, select, textarea, button, label';
const tablaDe = (el) => (el.matches('table') ? el : el.matches('.tabla-contenedor') ? el.querySelector(':scope > table') : null);
function elegirLista(cont) {
  let lista = cont;
  for (let i = 0; i < 6; i++) {
    const hijos = [...lista.children].filter((x) => !x.matches('.acciones, .paginador') && !x.hidden);
    const listas = hijos.filter((x) => tablaDe(x) || x.matches('ul, ol, dl, .lista-calidad'));
    let sig = null;
    if (hijos.length === 1) sig = hijos[0];
    else if (listas.length === 1 && hijos.length <= 4) sig = listas[0];
    if (!sig || sig.matches(NO_BAJAR)) break;
    const t = tablaDe(sig);
    if (t) { lista = t.tBodies[0] || t; break; }
    if (!sig.children.length) break;
    lista = sig;
  }
  return lista;
}

// ---------------------------------------------------------------- Paneles (informes)
let secuencia = 0;

// Prepara una tarjeta como panel del escenario: encabezado compacto (título, avisos breves, ⓘ, controles) y un cuerpo
// que ocupa el resto de la altura.
function prepararPanel(p, titulo) {
  p.classList.add('panel');
  if (!p.id) p.id = `panel-${++secuencia}`;
  p.setAttribute('role', 'tabpanel');
  let cab = p.querySelector(':scope > .tarjeta-cab');
  if (!cab) { cab = h('div', { class: 'tarjeta-cab' }); p.prepend(cab); if (titulo) cab.appendChild(h('h2', { class: 'sr-only' }, titulo)); }
  // Notas y avisos (también los que estaban en envoltorios simples del cuerpo) → ⓘ y avisos breves.
  const infos = [];
  const recoger = (raiz) => {
    for (const el of raiz.querySelectorAll(SEL_INFO)) {
      if (el.closest('.grafico, .tabla-bloque, .acciones, .kpis, .mini-kpis') || interactivo(el)) continue;
      infos.push(el);
    }
  };
  recoger(p);
  for (const sub of p.querySelectorAll(':scope > div:not([class]), :scope > div.rejilla-2 > div:not([class])')) recoger(sub);
  const fuertes = infos.filter(esAvisoFuerte);
  infos.forEach((el) => el.remove());
  const cuerpo = h('div', { class: 'panel-cuerpo' });
  for (const n of [...p.childNodes]) if (n !== cab) cuerpo.appendChild(n);
  p.appendChild(cuerpo);
  // Si el informe no tiene otro contenido (sin datos, sin permiso, sin extractos), sus avisos son el contenido: se quedan
  // a la vista en lugar de pasar al ⓘ.
  const sinContenido = !textoDe(cuerpo) && !cuerpo.querySelector('table, canvas, svg, img, input, select, textarea, button, .grafico, .tabla-bloque');
  if (sinContenido && infos.length) { cuerpo.append(...infos); infos.length = 0; fuertes.length = 0; }
  const extra = h('div', { class: 'panel-extra' },
    fuertes.slice(0, 1).map((c) => avisoBreve(c, titulo || 'Aviso')),
    infos.length ? botonInfo(titulo || 'Información', infos, { etiqueta: 'Notas y explicaciones' }) : null);
  const h2 = cab.querySelector(':scope > h2');
  if (h2) h2.after(extra); else cab.prepend(extra);

  // Envoltorios simples (div sin clase, rejillas) se aplanan para que gráficas y tablas queden como bloques del cuerpo;
  // un subtítulo (h3) da el nombre del bloque que le sigue.
  const aplanar = (el) => {
    for (const hijo of [...el.children]) {
      if (hijo.matches('div:not([class]), .rejilla-2')) { aplanar(hijo); hijo.replaceWith(...hijo.childNodes); }
    }
  };
  aplanar(cuerpo);
  // Una tabla o gráfica plegada («Registros sin correspondencia (869)») se vuelve una vista más del informe, con ese
  // nombre, en lugar de desplegarse hacia abajo.
  for (const d of [...cuerpo.querySelectorAll(':scope > details')]) {
    const internos = [...d.children].filter((x) => x.matches('.tabla-bloque, .grafico'));
    if (!internos.length) continue;
    const nombre = textoDe(d.querySelector(':scope > summary') || { textContent: '' });
    internos.forEach((b) => { if (!b.dataset.nombre && nombre) b.dataset.nombre = nombre; });
    d.replaceWith(...[...d.children].filter((x) => !x.matches('summary')));
  }
  const bloques = [...cuerpo.children].filter((x) => x.matches('.grafico, .tabla-bloque'));
  for (const sub of cuerpo.querySelectorAll(':scope > h3')) {
    let sig = sub.nextElementSibling;
    while (sig && !sig.matches('.grafico, .tabla-bloque')) sig = sig.nextElementSibling;
    if (sig && !sig.dataset.nombre) sig.dataset.nombre = textoDe(sub);
    sub.remove();
  }
  if (bloques.length) {
    cuerpo.classList.add('panel-ajustado');
    p.classList.toggle('panel-con-datos', bloques.some((b) => b.matches('.tabla-bloque')) && bloques.some((b) => b.matches('.grafico')));
    if (bloques.length > 1) selectorBloques(p, cab, bloques, titulo);
  } else {
    cuerpo.classList.add('panel-paginado');
    requestAnimationFrame(() => paginarHijos(cuerpo));
  }
  return p;
}

// Gráfica y tabla (o varias tablas) del mismo informe: se ve una a la vez, elegida con un selector compacto.
function selectorBloques(p, cab, bloques, titulo) {
  const nombres = bloques.map((b, i) => b.dataset.nombre
    || (b.matches('.grafico') ? (bloques.filter((x) => x.matches('.grafico')).length > 1 ? `Gráfica ${i + 1}` : 'Gráfica')
      : (b.querySelector('.tabla-contenedor')?.getAttribute('aria-label') && bloques.filter((x) => x.matches('.tabla-bloque')).length > 1
        ? b.querySelector('.tabla-contenedor').getAttribute('aria-label') : 'Datos')));
  const clave = `bloque:${titulo}`;
  let activo = Math.min(bloques.length - 1, Math.max(0, activos()[clave] ?? 0));
  const botones = bloques.map((b, i) => h('button', { type: 'button', class: 'vista-bloque', 'aria-pressed': 'false', onclick: () => elegir(i, true) },
    b.matches('.grafico') ? icono('barras', { clase: 'icono vista-bloque-icono', grosor: 2 }) : icono('tabla', { clase: 'icono vista-bloque-icono', grosor: 2 }),
    h('span', null, nombres[i])));
  const grupo = h('div', { class: 'vistas-bloque', role: 'group', 'aria-label': `Vista de «${titulo}»` }, botones);
  const extra = cab.querySelector('.panel-extra');
  extra.after(grupo);
  function elegir(i, guardar) {
    activo = i;
    if (guardar) recordar(clave, i);
    bloques.forEach((b, k) => { b.hidden = k !== i; });
    botones.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    // Los controles de la gráfica (en el encabezado) solo se muestran con la gráfica a la vista.
    for (const c of cab.querySelectorAll('.grafico-controles')) c.hidden = !bloques[i].matches('.grafico');
  }
  elegir(activo, false);
  p.mostrarBloque = (pred) => { const i = bloques.findIndex(pred); if (i >= 0) elegir(i, true); };
}

// ---------------------------------------------------------------- Pestañas del escenario
function crearZona(paneles, clave, { etiqueta = 'Informes de esta sección' } = {}) {
  const zona = h('section', { class: 'zona-informes', 'aria-label': etiqueta });
  const barra = h('div', { class: 'pantalla-pestanas', role: 'tablist', 'aria-label': etiqueta });
  const mas = h('select', { class: 'campo campo-peq pestanas-mas', 'aria-label': 'Más informes', hidden: true, onchange: (e) => { if (e.target.value) activar(+e.target.value, true); } });
  const escenario = h('div', { class: 'pantalla-escenario' });
  const nombres = paneles.map((p) => p.dataset.corto || textoDe(p.querySelector(':scope > .tarjeta-cab h2, :scope > h2') || { textContent: '' }) || 'Información');
  const botones = paneles.map((p, i) => {
    const id = nuevoId('pestana');
    p.setAttribute('aria-labelledby', id);
    return h('button', { type: 'button', role: 'tab', id, class: 'pantalla-pestana', 'aria-controls': p.id, 'aria-selected': 'false', tabindex: '-1', title: nombres[i],
      onclick: () => activar(i, true),
      onkeydown: (e) => {
        const vis = botones.filter((b) => !b.hidden);
        const k = vis.indexOf(e.currentTarget);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const sig = vis[(k + (e.key === 'ArrowRight' ? 1 : vis.length - 1)) % vis.length];
          sig.focus(); sig.click();
        }
      } }, nombres[i]);
  });
  barra.append(...botones, mas);
  paneles.forEach((p) => escenario.appendChild(p));
  zona.append(barra, escenario);
  if (paneles.length < 2) barra.hidden = true;
  let actual = -1;
  function activar(i, guardar) {
    if (i < 0 || i >= paneles.length) return;
    actual = i;
    paneles.forEach((p, k) => { p.hidden = k !== i; });
    botones.forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1; b.classList.toggle('activa', k === i); });
    if (guardar) recordar(clave, nombres[i]);
    ajustar();
  }
  // Las pestañas que no caben en una línea pasan a la lista «Más informes».
  function ajustar() {
    if (paneles.length < 2 || !barra.isConnected) return;
    // Se mide con las pestañas a su ancho natural; al final, si solo queda la activa y aún no cabe, se acorta con «…».
    barra.classList.add('pestanas-midiendo');
    try { repartir(); } finally { barra.classList.remove('pestanas-midiendo'); }
  }
  function repartir() {
    botones.forEach((b) => { b.hidden = false; });
    mas.hidden = true;
    const ancho = barra.clientWidth;
    if (barra.scrollWidth <= ancho + 1) return;
    mas.hidden = false;
    const reserva = 150;
    let usado = 0;
    const ocultos = [];
    botones.forEach((b, k) => {
      usado += b.offsetWidth + 4;
      if (usado > ancho - reserva && k !== actual) { b.hidden = true; ocultos.push(k); }
    });
    // La pestaña activa siempre se ve: si quedó lejos, se ocultan las anteriores que hagan falta.
    while (barra.scrollWidth > ancho + 1) {
      const k = botones.findIndex((b, j) => !b.hidden && j !== actual);
      if (k < 0) break;
      botones[k].hidden = true; ocultos.push(k);
    }
    const llenar = () => {
      ocultos.sort((a, b) => a - b);
      mas.replaceChildren(h('option', { value: '' }, `Más informes (${ocultos.length})`), ...ocultos.map((k) => h('option', { value: String(k) }, nombres[k])));
      mas.value = '';
    };
    llenar();
    // El texto de la lista cambia su ancho: si aún no cabe, se ocultan más pestañas (la activa se acorta con «…»).
    let cambio = false;
    while (barra.scrollWidth > ancho + 1) {
      const k = botones.findIndex((b, j) => !b.hidden && j !== actual);
      if (k < 0) break;
      botones[k].hidden = true; ocultos.push(k); cambio = true;
    }
    if (cambio) llenar();
  }
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => { if (!barra.isConnected) { ro.disconnect(); return; } ajustar(); });
    ro.observe(barra);
  }
  const guardado = activos()[clave];
  const inicial = Math.max(0, nombres.indexOf(guardado));
  activar(inicial, false);
  zona.activarPanel = (el) => { const i = paneles.findIndex((p) => p === el || p.contains(el)); if (i >= 0) activar(i, true); return i >= 0; };
  return zona;
}

// ---------------------------------------------------------------- Organizador de la sección
// raiz: el contenedor principal (main). clave: id de la sección. cifrasEnPanel: en celular, las tarjetas de cifras de
// los módulos pasan a una pestaña «Cifras» para dejar espacio a los informes.
// irANuevo: al aparecer un informe que antes no estaba (pasos del asistente de carga), se abre ese informe.
const nombresPrevios = new Map();
export function organizarVista(raiz, { clave, titulo = '', irANuevo = false } = {}) {
  if (raiz.querySelector(':scope > .pantalla')) return null;
  // Contenedores simples (sin clase) de primer nivel se deshacen: sus tarjetas y avisos se reparten como los demás.
  for (const d of [...raiz.querySelectorAll(':scope > div:not([class])')]) d.replaceWith(...d.childNodes);
  const hijos = [...raiz.children];
  const cab = hijos.find((e) => e.matches('.vista-cab'));
  const infos = [];
  const paneles = [];
  let ultimo = null;
  const nuevoPanel = (contenido, nombre) => {
    const t = h('section', { class: 'tarjeta panel-suelto', dataset: { corto: nombre } }, contenido);
    paneles.push(t); ultimo = t; return t;
  };
  for (const el of hijos) {
    if (el === cab || el.matches('.barra-contexto, .pestanas, .zona-resumen, .kpis, .bloque-kpis')) continue;
    // Encabezado de un paso (asistente de carga: archivo y «Volver a la lista»): queda arriba, siempre visible.
    if (el.matches('.tarjeta-cab')) { el.classList.add('cab-paso'); continue; }
    if (el.matches('.indice-secciones')) { el.remove(); continue; }
    if (el.matches('.tarjeta')) { paneles.push(el); ultimo = el; continue; }
    if (el.matches('.rejilla-2')) {
      for (const t of [...el.children]) { if (t.matches('.tarjeta')) { paneles.push(t); ultimo = t; } else if (ultimo) ultimo.appendChild(t); }
      el.remove(); continue;
    }
    if (el.matches('.caja, p.nota, .nota-plegable, .nota-cobertura, .linea-comparacion')) { if (!interactivo(el)) { infos.push(el); el.remove(); } continue; }
    if (el.matches('.estado-vacio, .estado-cargando')) { el.remove(); nuevoPanel(el, 'Información'); continue; }
    el.remove();
    if (ultimo) ultimo.appendChild(el); else nuevoPanel(el, 'Información');
  }
  // Sin informes (sección sin datos o solo para otro rol), los avisos de primer nivel son el contenido: se muestran.
  if (!paneles.length && infos.length) nuevoPanel(infos.splice(0), titulo || 'Información');
  // Bloque de indicadores (Compras): sus notas pasan al ⓘ de la sección.
  for (const b of raiz.querySelectorAll(':scope > .bloque-kpis, :scope > .zona-resumen')) {
    for (const n of b.querySelectorAll(SEL_INFO)) { if (!interactivo(n)) { infos.push(n); n.remove(); } }
    b.querySelector(':scope > .zona-titulo')?.classList.add('sr-only');
  }

  // Encabezado: título y una línea de contexto; las notas, al ⓘ; los avisos importantes, en una línea breve.
  if (cab) {
    for (const n of cab.querySelectorAll(SEL_INFO)) { if (!interactivo(n)) { infos.push(n); n.remove(); } }
    const fuertes = infos.filter(esAvisoFuerte);
    const extra = h('div', { class: 'vista-extra' },
      fuertes.slice(0, 1).map((c) => avisoBreve(c, titulo || 'Aviso')),
      fuertes.length > 1 ? h('span', { class: 'vista-extra-mas' }, `+${fuertes.length - 1}`) : null,
      infos.length ? botonInfo(`${titulo}: notas y explicaciones`, infos, { etiqueta: 'Notas y explicaciones' }) : null);
    // Botones que la sección ya puso en su encabezado (alertas, información de las cifras) van con los demás, a la derecha.
    extra.prepend(...cab.querySelectorAll(':scope > .btn-info, :scope > .aviso-breve'));
    cab.appendChild(extra);
    cab.botonesExtra = extra;
  }

  // En celular, las tarjetas de cifras de los módulos (no las del resumen) pasan a la primera pestaña si ocupan
  // demasiado alto; en computador, si ocupan más de un tercio de la pantalla.
  const kpis = raiz.querySelector(':scope > .kpis, :scope > .bloque-kpis');
  if (kpis && !kpis.matches('.kpis-resumen')) {
    const limite = raiz.clientHeight * (esMovil() ? 0.24 : 0.3);
    if (kpis.offsetHeight > limite) {
      kpis.remove();
      const t = h('section', { class: 'tarjeta panel-cifras', dataset: { corto: 'Cifras' } }, h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Cifras')), kpis);
      paneles.unshift(t);
    }
  }

  const pantalla = h('div', { class: 'pantalla' });
  paneles.forEach((p) => prepararPanel(p, textoDe(p.querySelector(':scope > .tarjeta-cab h2') || { textContent: '' }) || p.dataset.corto || titulo));
  const ranuras = [...new Set(paneles.map((p) => p.dataset.ranura).filter(Boolean))];
  const zonas = [];
  if (irANuevo) {
    const nombres = paneles.map((p) => textoDe(p.querySelector(':scope > .tarjeta-cab h2') || { textContent: '' }));
    const previos = nombresPrevios.get(clave);
    const nuevo = previos ? nombres.findIndex((n) => n && !previos.includes(n)) : -1;
    nombresPrevios.set(clave, nombres);
    if (nuevo >= 0) recordar(clave, paneles[nuevo].dataset.corto || nombres[nuevo]);
  }
  if (ranuras.length > 1 && !esMovil()) {
    pantalla.classList.add('pantalla-ranuras');
    for (const r of ranuras) zonas.push(crearZona(paneles.filter((p) => p.dataset.ranura === r), `${clave}:${r}`, { etiqueta: `Informes (${r})` }));
  } else if (paneles.length) {
    zonas.push(crearZona(paneles, clave));
  }
  pantalla.append(...zonas);
  raiz.appendChild(pantalla);
  pantalla.activarPanel = (el) => zonas.some((z) => z.activarPanel(el));
  return pantalla;
}
