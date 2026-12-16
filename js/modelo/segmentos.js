// Segmento comercial de las ventas (pedido del 15/12/2026): a quién se vendió (cliente o canal comercial). Es
// independiente de la línea de producto y del canal por serie. Cada documento y cada línea de venta pertenece a un
// solo segmento, el de su cliente: una nota crédito conserva el segmento de su cliente y no se reparte.
//
// Reglas, en este orden (se evalúan por cliente, sobre su nombre original tal como viene en el archivo):
//  1. Marcador «-SFI» en el nombre («- SFI», «-SFI», «– SFI») → segmento con regla «marcador_sfi».
//     Contener solo «SFI» no basta (p. ej. «CONSUMIDOR FINAL SFI …» no es colaborador).
//  2. Tabla de homologación (Configuración → Segmentos comerciales): por código de cliente o por NIT. Un NIT que
//     comparten varios códigos de cliente (NIT genérico de consumidor final o de canal) no identifica por sí solo.
//  3. Carácter «/» en el nombre del cliente (nunca en otros campos) → segmento con regla «barra».
//  4. Todo lo demás → segmento con regla «resto».
// Los segmentos, sus colores y la tabla de clientes se guardan en la configuración protegida del servidor: este
// código es público y no lleva nombres ni NIT de clientes.

export const REGLAS_SEGMENTO = {
  resto: 'Resto (clientes sin otra regla)',
  barra: 'Nombre del cliente con «/»',
  marcador_sfi: 'Marcador «-SFI» en el nombre',
};
export const SIN_SEGMENTO = { id: 'sin_segmento', nombre: 'Sin segmento', orden: 999, color: '#B5B5B5', regla: '' };

const MARCADOR_SFI = /[-–—]\s*SFI\b/i;
export const tieneMarcadorSfi = (nombre) => MARCADOR_SFI.test(String(nombre || ''));
export const tieneBarra = (nombre) => String(nombre || '').includes('/');

// Comparación sin mayúsculas, tildes, puntuación ni espacios repetidos (el nombre original se conserva aparte).
export const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[^A-Z0-9]+/g, ' ').trim();
export const normCodigo = (s) => String(s ?? '').trim().toUpperCase().replace(/\.0+$/, '');
export const normNit = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
// Identificador estable del segmento a partir de su nombre.
export const idSegmento = (nombre) => normalizar(nombre).toLowerCase().replace(/ /g, '_') || 'segmento';
export const HEX = /^#[0-9A-F]{6}$/i;

export function segmentosOrdenados(config) {
  const lista = (config.segmentos_comerciales?.segmentos || []).filter((s) => s && s.id && s.nombre);
  return [...lista].sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999));
}
const codigosDe = (e) => [...(e.codigos || []), ...(e.codigo ? [e.codigo] : [])].map(normCodigo).filter(Boolean);

// Clasifica los clientes de las ventas y marca cada documento y línea con su segmento. Devuelve los segmentos, la
// homologación por cliente (para Configuración y descargas) y los casos para revisión.
export function segmentarVentas(docs, lineas, config) {
  const segs = segmentosOrdenados(config);
  const porId = new Map(segs.map((s) => [s.id, s]));
  const porRegla = (r) => segs.find((s) => s.regla === r)?.id || null;
  const idResto = porRegla('resto'), idBarra = porRegla('barra'), idSfi = porRegla('marcador_sfi');
  const etiqueta = (s) => porId.get(s)?.nombre || s;
  const orden = (s) => Number(porId.get(s)?.orden) || 999;

  // Clientes: códigos, NIT y nombres originales de todos sus registros.
  const clientes = new Map();
  const codigosPorNit = new Map();
  for (const x of [...docs, ...lineas]) {
    let c = clientes.get(x.terceroId);
    if (!c) clientes.set(x.terceroId, (c = { codigos: new Set(), nits: new Set(), nombres: new Set(), tercero: x.tercero || '' }));
    if (x.codigo) c.codigos.add(normCodigo(x.codigo));
    if (x.nif) c.nits.add(normNit(x.nif));
    if (x.nombreOriginal) c.nombres.add(String(x.nombreOriginal).trim());
    if (x.nif && x.codigo) {
      const k = normNit(x.nif);
      if (!codigosPorNit.has(k)) codigosPorNit.set(k, new Set());
      codigosPorNit.get(k).add(normCodigo(x.codigo));
    }
  }

  // Tabla de homologación, indexada por código y por NIT. Una fila con un segmento que no existe se informa.
  const conflictos = [];
  const tabla = (config.segmentos_comerciales?.clientes || []).filter((e) => {
    if (porId.has(e.segmento)) return true;
    conflictos.push({ cliente: e.nombre || codigosDe(e).join(', ') || e.nit || '', terceroId: '', motivo: `La tabla asigna el segmento «${e.segmento}», que no está definido: la fila no se aplica.` });
    return false;
  });
  const porCodigo = new Map(), porNit = new Map();
  for (const e of tabla) {
    for (const cod of codigosDe(e)) porCodigo.set(cod, e);
    if (e.nit) porNit.set(normNit(e.nit), e);
  }

  const resultado = new Map();
  for (const [terceroId, c] of clientes) {
    const nombres = [...c.nombres];
    const entradas = new Map();
    for (const cod of c.codigos) { const e = porCodigo.get(cod); if (e && !entradas.has(e)) entradas.set(e, 'código de cliente'); }
    for (const nit of c.nits) {
      const e = porNit.get(nit);
      if (e && !entradas.has(e) && (codigosPorNit.get(nit)?.size || 0) <= 1) entradas.set(e, 'NIT');
    }
    const lista = [...entradas.entries()].sort((a, b) => orden(a[0].segmento) - orden(b[0].segmento));
    const distintos = [...new Set(lista.map(([e]) => e.segmento))];
    if (distintos.length > 1) conflictos.push({ cliente: c.tercero, terceroId, motivo: `La tabla lo asigna a varios segmentos (${distintos.map(etiqueta).join(', ')}); se usa «${etiqueta(lista[0][0].segmento)}».` });
    let r;
    if (idSfi && nombres.some(tieneMarcadorSfi)) {
      r = { segmento: idSfi, regla: REGLAS_SEGMENTO.marcador_sfi, alias: lista[0]?.[0].alias || '' };
      if (lista.length && lista[0][0].segmento !== idSfi) conflictos.push({ cliente: c.tercero, terceroId, motivo: `Tiene el marcador «-SFI» y la tabla lo asigna a «${etiqueta(lista[0][0].segmento)}»; prevalece el marcador.` });
    } else if (lista.length) {
      const [e, via] = lista[0];
      r = { segmento: e.segmento, regla: `Tabla de homologación (por ${via})`, alias: e.alias || '', pais: e.pais || '' };
    } else if (idBarra && nombres.some(tieneBarra)) {
      r = { segmento: idBarra, regla: REGLAS_SEGMENTO.barra };
      if (!nombres.every(tieneBarra)) conflictos.push({ cliente: c.tercero, terceroId, motivo: 'Solo algunos de sus nombres en los archivos llevan «/»; se clasificó en el segmento de «/».' });
    } else if (idResto) r = { segmento: idResto, regla: REGLAS_SEGMENTO.resto };
    else r = { segmento: SIN_SEGMENTO.id, regla: 'Ninguna regla aplica (no hay segmento con la regla «resto»)' };
    resultado.set(terceroId, { alias: '', pais: '', ...r, terceroId, tercero: c.tercero, codigos: [...c.codigos], nits: [...c.nits], nombres });
  }

  const usados = new Set([...resultado.values()].map((r) => r.segmento));
  const segmentos = [...segs, ...(usados.has(SIN_SEGMENTO.id) ? [SIN_SEGMENTO] : [])];
  const porIdTodos = new Map(segmentos.map((s) => [s.id, s]));
  for (const r of resultado.values()) r.segmentoNombre = porIdTodos.get(r.segmento)?.nombre || SIN_SEGMENTO.nombre;
  for (const x of [...docs, ...lineas]) {
    const r = resultado.get(x.terceroId);
    x.segmento = r?.segmento || SIN_SEGMENTO.id;
    x.segmentoNombre = r?.segmentoNombre || SIN_SEGMENTO.nombre;
    x.paisDestino = r?.pais || '';
  }
  // Filas de la tabla que no corresponden a ningún cliente con ventas (se informan en Configuración).
  const usadas = new Set();
  for (const c of clientes.values()) {
    for (const cod of c.codigos) if (porCodigo.has(cod)) usadas.add(porCodigo.get(cod));
    for (const nit of c.nits) if (porNit.has(nit)) usadas.add(porNit.get(nit));
  }
  return { segmentos, porId: porIdTodos, clientes: resultado, conflictos, tablaCargada: tabla.length > 0, sinVentas: tabla.filter((e) => !usadas.has(e)) };
}

// Segmento que tendría un cliente solo por las reglas generales (sin la tabla): al cargar la tabla se guardan
// únicamente las filas que cambian algo (las demás ya quedan bien por regla).
export function segmentoPorReglas(nombres, config) {
  const segs = segmentosOrdenados(config);
  const id = (r) => segs.find((s) => s.regla === r)?.id || null;
  if (id('marcador_sfi') && nombres.some(tieneMarcadorSfi)) return id('marcador_sfi');
  if (id('barra') && nombres.some(tieneBarra)) return id('barra');
  return id('resto') || SIN_SEGMENTO.id;
}

// Palabras que no distinguen a un cliente: no sirven para proponer coincidencias.
const GENERICAS = new Set(['SAS', 'S', 'A', 'SA', 'LTDA', 'LLC', 'INC', 'SPA', 'SAC', 'CORP', 'CI', 'C', 'I', 'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'E',
  'GROUP', 'GRUPO', 'COMPANY', 'COMERCIALIZADORA', 'DISTRIBUIDORA', 'DISTRIBUCIONES', 'DISTRIBUTIONS', 'INVERSIONES', 'CONSUMIDOR', 'FINAL',
  'VENTAS', 'VENTA', 'TIENDA', 'ALMACEN', 'ALMACENES', 'FARMACIA', 'DROGUERIA', 'SFI', 'WEB', 'PAGINA', 'BOGOTA', 'MEDELLIN', 'COLOMBIA',
  'INTERNACIONAL', 'INDUSTRIAS', 'INDUSTRIALES', 'MODA', 'LOGISTICS', 'LOGISTICA', 'SERVICIOS', 'CONFECCIONES', 'EXPORTACION', 'MANUFACTURAS']);
const distintivas = (s) => normalizar(s).split(' ').filter((p) => p.length >= 4 && !GENERICAS.has(p) && !/^\d+$/.test(p));

// Clientes clasificados por la regla general (resto) cuyo nombre contiene el alias verificado de un cliente de la tabla
// o, sin alias, sus dos primeras palabras distintivas (la única, si solo tiene una): un nombre de pila suelto, como
// «MARÍA», no basta. Son propuestas para revisión: no se aplican.
export function propuestasSegmento(S, config, valorCli = new Map()) {
  const tabla = config.segmentos_comerciales?.clientes || [];
  const claves = [];
  for (const e of tabla) {
    const alias = normalizar(e.alias);
    const palabras = alias.length >= 4 ? [alias] : distintivas(e.nombre).slice(0, 2);
    if (palabras.length) claves.push({ palabras, e });
  }
  const out = [];
  for (const c of S.clientes.values()) {
    if (c.regla !== REGLAS_SEGMENTO.resto) continue;
    const nom = ` ${normalizar(c.nombres.join(' '))} `;
    const hit = claves.find((k) => k.palabras.every((p) => nom.includes(` ${p} `)));
    if (hit) out.push({ cliente: c.tercero, identificacion: c.terceroId.replace(/^[A-Z]+:/, ''), segmento_actual: c.segmentoNombre,
      parecido_a: hit.e.nombre || hit.e.alias, segmento_propuesto: S.porId.get(hit.e.segmento)?.nombre || hit.e.segmento, coincidencia: hit.palabras.join(' + '), monto: valorCli.get(c.terceroId) || 0 });
  }
  return out.sort((a, b) => b.monto - a.monto);
}
