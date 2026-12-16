// Pantalla única (pedido del 15/12/2026): cada sección cabe completa en el área visible del navegador, sin
// desplazamiento vertical ni horizontal. Nada se elimina para que quepa.
//
// Mosaico (pedido del 15/12/2026, reemplaza las pestañas de informes): al entrar a una sección se ven TODOS
// sus informes a la vez, cada uno en un cuadro con información real (su gráfica o sus primeras filas). Un cuadro se
// amplía (botón «Ampliar» o clic en su título) dentro del mismo espacio, con su tabla, búsqueda, orden, páginas y
// descargas; «Volver a …» (o Esc) regresa al mosaico tal como estaba.
//
// organizarVista() toma lo que dibujó la vista y lo reparte así:
//  - arriba, fijo y compacto: título, tarjetas de cifras y barra de filtros;
//  - abajo, el mosaico, que ocupa el resto de la altura: una cuadrícula con un cuadro por informe (tarjeta). Columnas y
//    filas se eligen según el número de informes y el espacio libre, para que todos quepan completos. Si un informe
//    tiene gráfica y tabla, el cuadro muestra la gráfica y la vista ampliada permite elegir («Gráfica» / «Datos»). Las
//    listas y formularios largos se reparten en páginas dentro de su cuadro;
//  - las notas, explicaciones y avisos largos pasan a un botón de información (ⓘ); los avisos importantes dejan además
//    una línea breve visible que abre su texto completo.
// El tamaño se recalcula al cambiar el de la ventana (ResizeObserver): cuadros, gráficas y filas se ajustan al espacio.
import { h, nuevoId, guardarPreferencia, leerPreferencia } from '../util/dom.js';
import { abrirModal, esMovil } from './componentes.js';
import { icono } from './iconos.js';

// Vista elegida en cada informe («Gráfica» / «Datos» de la vista ampliada), recordada en este navegador.
const CLAVE_ACTIVOS = 'pantalla_activos';
const activos = () => leerPreferencia(CLAVE_ACTIVOS, {}) || {};
const recordar = (clave, valor) => { const a = activos(); a[clave] = valor; guardarPreferencia(CLAVE_ACTIVOS, a); };

// Informe ampliado de la sección en pantalla. Se conserva al volver a dibujarla (por ejemplo, al cambiar un filtro desde
// la vista ampliada) y se olvida al ir a otra sección (main.js llama a olvidarAmpliado al cambiar de ruta).
let ampliadoActual = null;
export const olvidarAmpliado = () => { ampliadoActual = null; };
// Una sección puede pedir que un informe se abra ampliado la próxima vez que se dibuje.
export const elegirInforme = (clave, nombre) => { ampliadoActual = { clave, nombre }; };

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
    const hijos = [...lista.children].filter((x) => !x.matches('.acciones, .paginador, .caja-breve, .caja-larga'));
    if (!esDl) return hijos.map((x) => [x]);
    const u = [];
    for (const x of hijos) { if (x.tagName === 'DT' || !u.length) u.push([x]); else u[u.length - 1].push(x); }
    return u;
  };
  let paginas = [[]];
  let pagina = 0;
  let cuenta = -1;
  const txt = h('span', { class: 'paginador-texto', 'aria-live': 'polite' });
  // En los cuadros del mosaico se ven solo las flechas (el nombre sigue en la etiqueta accesible).
  const ant = h('button', { type: 'button', class: 'btn btn-sec btn-peq btn-pag', 'aria-label': 'Página anterior', onclick: () => ir(pagina - 1) },
    h('span', { 'aria-hidden': 'true' }, '←'), h('span', { class: 'pag-txt', 'aria-hidden': 'true' }, ' Anterior'));
  const sig = h('button', { type: 'button', class: 'btn btn-sec btn-peq btn-pag', 'aria-label': 'Página siguiente', onclick: () => ir(pagina + 1) },
    h('span', { class: 'pag-txt', 'aria-hidden': 'true' }, 'Siguiente '), h('span', { 'aria-hidden': 'true' }, '→'));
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
    // Las unidades que la hoja de estilos oculta en este tamaño (por ejemplo, en la miniatura) no ocupan lugar ni
    // cuentan para repartir: medidas en 0 abrirían páginas vacías. Al ampliar el cuadro se reparte de nuevo con ellas.
    const visibles = us.filter((u) => u.some((x) => x.getClientRects().length));
    if (!visibles.length) { paginas = [[]]; pagina = 0; mostrar(); return; }
    const caja = (u) => {
      const rs = u.map((x) => x.getBoundingClientRect());
      return { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
    };
    const cajas = visibles.map(caja);
    // Lo que no se pagina (encabezado de la tabla, títulos, botones, márgenes) se ve en todas las páginas: se descuenta.
    const span = cajas[cajas.length - 1].bottom - cajas[0].top;
    const fijo = Math.max(0, cont.scrollHeight - span);
    const alto = Math.max(30, cont.clientHeight - fijo - 2);
    const nuevas = [];
    let actual = [];
    let inicio = null;
    visibles.forEach((u, k) => {
      const r = cajas[k];
      if (inicio === null) inicio = r.top;
      if (actual.length && r.bottom - inicio > alto) { nuevas.push(actual); actual = []; inicio = r.top; }
      actual.push(u);
    });
    nuevas.push(actual);
    paginas = nuevas;
    // Alto de cada elemento al repartir: si después cambia (tipografía que termina de cargar, ancho distinto), se reparte de nuevo.
    altos = new Map(visibles.map((u, k) => [u[0], cajas[k].bottom - cajas[k].top]));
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

// Prepara una tarjeta como cuadro del mosaico: encabezado compacto (título, avisos breves, ⓘ, controles, «Ampliar») y
// un cuerpo que ocupa el resto de la altura.
function prepararPanel(p, titulo) {
  p.classList.add('panel');
  if (!p.id) p.id = `panel-${++secuencia}`;
  if (titulo) p.setAttribute('aria-label', titulo);
  let cab = p.querySelector(':scope > .tarjeta-cab');
  // Cada cuadro muestra su nombre (en el mosaico no hay pestañas que lo digan).
  if (!cab) { cab = h('div', { class: 'tarjeta-cab' }); p.prepend(cab); if (titulo) cab.appendChild(h('h2', null, titulo)); }
  // Si el informe ya trae su propia descarga, la descarga por defecto de sus tablas sobra (no se repite el botón).
  if ([...p.querySelectorAll('button')].some((b) => !b.classList.contains('tabla-descarga-auto') && /Descargar/.test(b.textContent))) {
    for (const b of p.querySelectorAll('.tabla-descarga-auto')) {
      const ac = b.parentElement;
      b.remove();
      if (ac?.matches('.tabla-acciones') && !ac.children.length) ac.remove();
    }
  }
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
  // Si el informe no tiene otro contenido (sin datos, sin permiso, sin extractos), sus avisos y resultados (cajas) son el
  // contenido: se quedan a la vista; las notas explicativas siguen en el ⓘ (si solo hay notas, también se quedan).
  const sinContenido = !textoDe(cuerpo) && !cuerpo.querySelector('table, canvas, svg, img, input, select, textarea, button, .grafico, .tabla-bloque');
  if (sinContenido && infos.length) {
    const cajas = infos.filter((el) => el.matches('.caja'));
    const quedan = cajas.length ? cajas : infos.slice();
    cuerpo.append(...quedan);
    for (const el of quedan) infos.splice(infos.indexOf(el), 1);
    fuertes.length = 0;
    // Un aviso largo: en la miniatura, su primera frase; el texto completo, en la vista ampliada (no se recorta).
    for (const el of quedan) {
      const t = textoDe(el);
      const breve = primeraFrase(t);
      if (t.length <= 110 || breve.length >= t.length - 5 || interactivo(el)) continue;
      const clases = [...el.classList].filter((c) => /^caja/.test(c)).join(' ') || 'nota';
      el.classList.add('caja-larga');
      el.before(h('p', { class: `${clases} caja-breve` }, breve, ' ', h('span', { class: 'caja-breve-mas' }, 'Amplíe para ver más.')));
    }
  }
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
  // «Volver a …» (solo en la vista ampliada) a la izquierda del título; «Ampliar» al final del encabezado.
  const nombre = titulo || 'Informe';
  p.botonVolver = h('button', { type: 'button', class: 'btn-volver', hidden: true },
    icono('volver', { clase: 'icono btn-volver-icono', grosor: 2 }), h('span', { class: 'btn-volver-texto' }, 'Volver'));
  p.botonAmpliar = h('button', { type: 'button', class: 'btn-ampliar-panel', title: `Ampliar «${nombre}»`, 'aria-label': `Ampliar: ${nombre}` },
    icono('ampliar', { clase: 'icono btn-ampliar-icono', grosor: 2 }));
  cab.prepend(p.botonVolver);
  cab.appendChild(p.botonAmpliar);
  return p;
}

// Gráfica y tabla (o varias tablas) del mismo informe: se ve una a la vez. En el cuadro del mosaico, la primera (la
// gráfica, si hay); en la vista ampliada, la elegida con un selector compacto («Gráfica» / «Datos»), que se recuerda.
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
  elegir(0, false);
  p.modoBloques = (ampliado) => elegir(ampliado ? Math.min(bloques.length - 1, Math.max(0, activos()[clave] ?? activo)) : 0, false);
  p.mostrarBloque = (pred) => { const i = bloques.findIndex(pred); if (i >= 0) elegir(i, true); };
}

// ---------------------------------------------------------------- Mosaico de informes
const mcd = (a, b) => (b ? mcd(b, a % b) : a);
const mcm = (a, b) => (a * b) / mcd(a, b);

// Escape vuelve al mosaico desde un informe ampliado (si no hay una ventana abierta: esa la cierra componentes.js).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || document.body.classList.contains('con-modal')) return;
  const z = document.querySelector('.mosaico-con-ampliado');
  if (z?.reducir) { e.preventDefault(); z.reducir(); }
});

// Todos los informes a la vista en una cuadrícula que llena el alto libre. columnas: fija el número de columnas
// (resumen: dos filas). volverTexto: rótulo del botón que regresa al mosaico desde un informe ampliado.
function crearMosaico(paneles, clave, { columnas = null, volverTexto = 'Volver' } = {}) {
  const zona = h('section', { class: 'mosaico', 'aria-label': 'Informes de esta sección' });
  const nombres = paneles.map((p) => p.dataset.corto || textoDe(p.querySelector(':scope > .tarjeta-cab h2') || { textContent: '' }) || 'Información');
  paneles.forEach((p) => zona.appendChild(p));
  // Con un solo informe, el cuadro ya ocupa todo el espacio: no hace falta ampliarlo.
  const unico = paneles.length < 2;
  if (unico) zona.classList.add('mosaico-unico');
  let actual = -1;

  function ampliar(i, { foco = true } = {}) {
    if (unico || i < 0 || i >= paneles.length) return;
    actual = i;
    ampliadoActual = { clave, nombre: nombres[i] };
    zona.classList.add('mosaico-con-ampliado');
    paneles.forEach((p, k) => {
      p.classList.toggle('panel-ampliado', k === i);
      p.botonVolver.hidden = k !== i;
      p.botonAmpliar.hidden = k === i;
    });
    paneles[i].modoBloques?.(true);
    if (foco) paneles[i].botonVolver.focus({ preventScroll: true });
  }
  function reducir({ foco = true } = {}) {
    if (actual < 0) return;
    const p = paneles[actual];
    actual = -1;
    ampliadoActual = null;
    zona.classList.remove('mosaico-con-ampliado');
    for (const x of paneles) {
      x.classList.remove('panel-ampliado');
      x.botonVolver.hidden = true;
      x.botonAmpliar.hidden = unico;
      x.modoBloques?.(false);
    }
    if (foco) p.botonAmpliar.focus({ preventScroll: true });
  }
  paneles.forEach((p, i) => {
    p.botonVolver.querySelector('.btn-volver-texto').textContent = volverTexto;
    p.botonVolver.setAttribute('aria-label', `${volverTexto} (cerrar «${nombres[i]}» ampliado)`);
    p.botonVolver.addEventListener('click', () => reducir());
    p.botonAmpliar.hidden = unico;
    p.botonAmpliar.addEventListener('click', () => ampliar(i));
    // Clic en el título del cuadro: también amplía (el botón «Ampliar» es el acceso con teclado).
    const h2 = p.querySelector(':scope > .tarjeta-cab > h2');
    if (h2 && !unico) {
      h2.classList.add('panel-titulo-ampliable');
      h2.title = `${textoDe(h2)} · pulse para ampliar`;
      h2.addEventListener('click', () => { if (actual !== i) ampliar(i); });
    }
  });

  // Columnas y filas: se prueba cada número de columnas y se elige el que deja cuadros más cercanos a la proporción
  // buscada (más anchos que altos en computador, casi cuadrados en celular), sin bajar de un tamaño mínimo legible.
  // La última fila, si queda incompleta, reparte su ancho entre sus cuadros (ninguno queda vacío ni oculto).
  function distribuir() {
    const n = paneles.length;
    const W = zona.clientWidth;
    const H = zona.clientHeight;
    if (!n || !W || !H) return;
    const movil = esMovil();
    const gap = parseFloat(getComputedStyle(zona).rowGap) || 8;
    // Formularios y listas (Configuración, Calidad) caben mejor en cuadros casi cuadrados; gráficas, en cuadros anchos.
    const formularios = paneles.filter((p) => p.querySelector(':scope > .panel-paginado')).length >= n / 2;
    const objetivo = formularios ? 1 : movil ? 1.2 : 1.7;
    const minW = movil ? 150 : 240;
    const minH = movil ? 100 : 160;
    let mejor = null;
    // En un celular angosto, como máximo dos columnas (con tres, los cuadros quedan de menos de 120 px).
    for (let c = 1; c <= Math.min(n, movil ? (W < 480 ? 2 : 3) : 5); c++) {
      if (columnas && c !== Math.min(columnas, n, movil ? (W < 480 ? 2 : 3) : 5)) continue;
      const r = Math.ceil(n / c);
      const bw = (W - (c - 1) * gap) / c;
      const bh = (H - (r - 1) * gap) / r;
      // Cada espacio que la última fila deja sin cuadro resta (sus cuadros se ensanchan y el mosaico queda desparejo).
      const puntaje = Math.abs(Math.log(bw / bh / objetivo)) + 2 * Math.max(0, (minW - bw) / minW) + 2 * Math.max(0, (minH - bh) / minH) + 0.15 * (c * r - n);
      if (!mejor || puntaje < mejor.puntaje) mejor = { c, r, puntaje };
    }
    const { c, r } = mejor;
    const ultima = n - (r - 1) * c;
    const L = mcm(c, ultima);
    zona.style.setProperty('--m-cols', String(L));
    zona.style.setProperty('--m-filas', String(r));
    paneles.forEach((p, k) => p.style.setProperty('--m-span', String(k >= (r - 1) * c ? L / ultima : L / c)));
    zona.dataset.cuadricula = `${c}×${r}`;
  }
  if ('ResizeObserver' in window) {
    let espera = null;
    const ro = new ResizeObserver(() => {
      if (!zona.isConnected) { ro.disconnect(); return; }
      cancelAnimationFrame(espera);
      espera = requestAnimationFrame(distribuir);
    });
    ro.observe(zona);
  }
  zona.distribuir = distribuir;
  zona.reducir = reducir;
  zona.activarPanel = (el) => { const i = paneles.findIndex((p) => p === el || p.contains(el)); if (i >= 0) ampliar(i); return i >= 0; };
  // Al volver a dibujar la sección con un informe ampliado (por ejemplo, tras cambiar un filtro), sigue ampliado.
  zona.restaurar = () => {
    if (ampliadoActual?.clave !== clave) return;
    const i = nombres.indexOf(ampliadoActual.nombre);
    if (i >= 0) ampliar(i, { foco: false }); else ampliadoActual = null;
  };
  return zona;
}

// ---------------------------------------------------------------- Organizador de la sección
// raiz: el contenedor principal (main). clave: id de la sección. En celular (o si ocupan demasiado alto), las tarjetas
// de cifras de los módulos pasan a un cuadro «Cifras» para dejar espacio a los informes.
export function organizarVista(raiz, { clave, titulo = '' } = {}) {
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

  // En celular, las tarjetas de cifras de los módulos (no las del resumen) pasan al primer cuadro si ocupan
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
  // Resumen ejecutivo: sus informes en dos filas (evolución, líneas y segmentos arriba; clientes y proveedores abajo).
  const enRanura = paneles.filter((p) => p.dataset.ranura).length;
  const columnas = enRanura ? Math.ceil(enRanura / 2) : null;
  const volverTexto = clave === 'resumen' ? 'Volver al resumen' : `Volver a ${titulo || 'la sección'}`;
  const zona = paneles.length ? crearMosaico(paneles, clave, { columnas, volverTexto }) : null;
  if (zona) pantalla.appendChild(zona);
  raiz.appendChild(pantalla);
  // Primera distribución en el acto (sin esperar al observador), para que los cuadros no aparezcan en una columna.
  zona?.distribuir();
  zona?.restaurar();
  pantalla.activarPanel = (el) => !!zona?.activarPanel(el);
  return pantalla;
}
