// Configuración inicial (editable por Gestión en la pantalla Configuración).
// Las interpretaciones marcadas «por confirmar» son propuestas del diagnóstico, no hechos confirmados.
export const CONFIG_DEFECTO = {
  series_ventas: {
    '5VE': { tipo: 'factura', canal: 'Nacional', nombre: 'Factura de venta nacional' },
    '5VEX': { tipo: 'factura', canal: 'Exportación', nombre: 'Factura de exportación' },
    '5VEC': { tipo: 'factura', canal: 'Sin identificar', nombre: 'Serie 5VEC (por confirmar)' },
    '5VN': { tipo: 'nota_credito', canal: 'Nacional', nombre: 'Nota crédito de venta' },
    '5VNE': { tipo: 'nota_credito', canal: 'Exportación', nombre: 'Nota crédito de exportación' },
  },
  // grupo de la serie: solo para documentos sin detalle de referencias (sin líneas que clasificar); las líneas se
  // separan en compras o gastos por su categoría (reglas_categoria y grupos_categoria, más abajo).
  series_compras: {
    '5GF': { tipo: 'factura', grupo: 'gastos', nombre: 'Factura de gastos y servicios' },
    '5ICF': { tipo: 'factura', grupo: 'compras', nombre: 'Factura de compra de inventario' },
    '5DSG': { tipo: 'documento_soporte', grupo: 'gastos', nombre: 'Documento soporte – gastos' },
    '5DSC': { tipo: 'documento_soporte', grupo: 'compras', nombre: 'Documento soporte – compras' },
    '5GS': { tipo: 'factura', grupo: 'gastos', nombre: 'Serie 5GS (por confirmar)' },
    '5GD': { tipo: 'ajuste', grupo: 'gastos', nombre: 'Devolución o descuento sobre gastos' },
    '5ICD': { tipo: 'ajuste', grupo: 'compras', nombre: 'Devolución de compra de inventario' },
    '5DNG': { tipo: 'ajuste', grupo: 'gastos', nombre: 'Nota a documento soporte – gastos' },
    '5DNC': { tipo: 'ajuste', grupo: 'compras', nombre: 'Nota a documento soporte – compras' },
  },
  // NIT genéricos que agrupan ventas a consumidores finales.
  canales_nif: {
    '10101010101': 'Web / consumidor final',
    '10101010102': 'Web / consumidor final',
  },
  // Segmentos comerciales de las ventas (ver modelo/segmentos.js). Aquí solo van los segmentos de reglas generales;
  // los demás segmentos, sus colores y la tabla de clientes se cargan en Configuración → Segmentos comerciales y se
  // guardan en el servidor (este código es público: no lleva nombres ni NIT de clientes).
  segmentos_comerciales: {
    segmentos: [
      { id: 'mayoristas', nombre: 'Mayoristas', orden: 1, color: '#00B050', regla: 'resto' },
      { id: 'farmacias', nombre: 'Farmacias', orden: 2, color: '#00B0F0', regla: 'barra' },
      { id: 'colaboradores', nombre: 'Colaboradores', orden: 3, color: '#7030A0', regla: 'marcador_sfi' },
    ],
    clientes: [],
  },
  // Clasificación de cada línea de compra, en tres pasos (ver clasificarCompra en datos.js):
  //  1. Categoría (qué se compró): excepción por referencia o primera regla que coincide con el inicio de la referencia.
  //  2. Grupo (Compras, Gastos o Activos): según la categoría (grupos_categoria). La serie del documento solo decide el grupo de
  //     los documentos sin detalle de líneas.
  //  3. Finalidad del gasto (administración, producción o ventas): según la cuenta PUC (reglas_finalidad).
  // Las reglas de materiales siguen el maestro de referencias (CAT03 = MEN y MEM; CAT04 y CAT05 = MPL y MPS; código 770 = producto).
  reglas_categoria: [
    { prefijos: ['MP'], categoria: 'Materias primas', nota: 'Artículos MPL… y MPS… (materia prima líquida y sólida en el maestro de referencias)' },
    { prefijos: ['MEN'], categoria: 'Material de envase', nota: 'Artículos MEN… (envases, bolsas, válvulas y bases del maestro de referencias)' },
    { prefijos: ['ME'], categoria: 'Material de empaque', nota: 'Artículos MEM… y demás ME… (etiquetas, cajas, liners)' },
    { codigo_barras: true, categoria: 'Mercancía', nota: 'Código de barras de 12 a 14 dígitos (p. ej. 770…): es un producto según el maestro de referencias, no una cuenta PUC' },
    { prefijos: ['15'], categoria: 'Maquinaria y equipo', nota: 'PUC 15: maquinaria, equipo y flota de transporte (activo fijo)' },
    { prefijos: ['1'], categoria: 'Otros activos', nota: 'Resto de cuentas PUC 1 (p. ej. 17: programas y licencias)' },
    { prefijos: ['7'], categoria: 'Costos indirectos de producción', nota: 'Cuentas PUC 7 (costos de producción)' },
    { prefijos: ['5110', '5120', '5135', '5150', '5155', '5210', '5220', '5235', '5250', '5255'], categoria: 'Servicios', nota: 'Honorarios, arrendamientos, servicios, adecuaciones y viajes (PUC)' },
    { prefijos: ['5'], categoria: 'Gastos', nota: 'Resto de cuentas PUC 5' },
    { alfabetico: true, categoria: 'Mercancía', nota: 'Códigos de artículo alfabéticos (productos para comercializar)' },
  ],
  excepciones_categoria: {},
  // Grupo de cada categoría. Compras = materiales directos y mercancía; Gastos = servicios y gastos de funcionamiento o
  // apoyo; Activos = maquinaria, equipo y otros activos (cuentas PUC 1; sección propia, pedido del 15/12/2026);
  // «sin_grupo» = pendiente de determinar (se señala en Calidad y alertas, con su origen e importe).
  grupos_categoria: {
    'Materias primas': 'compras', 'Material de envase': 'compras', 'Material de empaque': 'compras', 'Mercancía': 'compras',
    'Servicios': 'gastos', 'Gastos': 'gastos', 'Costos indirectos de producción': 'gastos',
    'Maquinaria y equipo': 'activos', 'Otros activos': 'activos', 'Sin clasificar': 'sin_grupo',
  },
  // Finalidad de cada gasto según el inicio de su cuenta PUC. Si ninguna coincide, el gasto queda en Gastos como
  // «Finalidad pendiente de asignación».
  reglas_finalidad: [
    { prefijos: ['51'], finalidad: 'Gastos administrativos', nota: 'PUC 51: gastos operacionales de administración' },
    { prefijos: ['52'], finalidad: 'Gastos de ventas', nota: 'PUC 52: gastos operacionales de ventas' },
    { prefijos: ['7'], finalidad: 'Gastos de producción', nota: 'PUC 7: costos de producción (indirectos y contratos de servicios)' },
  ],
  // Asignación de línea cuando el archivo no la informa: primero por referencia exacta, luego por prefijo.
  // Vacías por defecto: los prefijos observados (p. ej. GCC) mezclan líneas y deben confirmarse.
  excepciones_linea: {},
  reglas_linea: [],
  // Líneas oficiales = categorías del catálogo maestro de productos (CAT01–CAT07), adoptadas por la empresa
  // el 03/12/2026 en lugar de las 4 iniciales del encargo (Lubricantes, Cosméticos, Juguetes, Lencería).
  lineas: ['Cosméticos y lubricantes', 'Juguetes', 'Material de empaque y envase', 'Materia prima líquida', 'Materia prima sólida', 'Productos no fabricados', 'Testers'],
  umbrales: {
    caida_ventas_pct: 15,
    concentracion_cliente_top1_pct: 30,
    concentracion_cliente_top5_pct: 60,
    concentracion_proveedor_top5_pct: 50,
    devoluciones_pct: 5,
    aumento_devoluciones_pp: 2,
    tolerancia_saldos: 1,
  },
};

// Grupos de las líneas de compra. Cada línea pertenece a uno solo, según su categoría (grupos_categoria).
export const GRUPOS_COMPRA = { compras: 'Compras', gastos: 'Gastos', activos: 'Activos', sin_grupo: 'Pendiente de determinar grupo' };
export const ORDEN_GRUPOS = ['compras', 'gastos', 'activos', 'sin_grupo'];
// Grupo de una serie (solo para documentos sin detalle de líneas y para el alcance de las cargas «solo gastos» o
// «solo compras»); si la configuración guardada es anterior al grupo, se usa el valor inicial de esa serie.
export function grupoDeSerie(serie, config) {
  return config.series_compras?.[serie]?.grupo || CONFIG_DEFECTO.series_compras[serie]?.grupo || 'sin_grupo';
}
// Grupo de una categoría: la configuración guardada manda; si no la tiene, el valor inicial; si es una categoría nueva
// sin grupo, queda pendiente de determinar (no se supone).
export function grupoDeCategoria(categoria, config) {
  return config.grupos_categoria?.[categoria] || CONFIG_DEFECTO.grupos_categoria[categoria] || 'sin_grupo';
}

// Categorías que ve cada sección. En Gastos la categoría es la finalidad (un gasto se cuenta una sola vez).
export const FINALIDAD_PENDIENTE = 'Finalidad pendiente de asignación';
export const SIN_DETALLE = 'Sin detalle de líneas';
export const CATEGORIAS_COMPRAS = ['Mercancía', 'Materias primas', 'Material de envase', 'Material de empaque'];
export const FINALIDADES_GASTO = ['Gastos administrativos', 'Gastos de producción', 'Gastos de ventas'];
export const CATEGORIAS_ACTIVOS = ['Maquinaria y equipo', 'Otros activos'];
export const ORDEN_CATEGORIAS = [
  ...CATEGORIAS_COMPRAS, ...FINALIDADES_GASTO, FINALIDAD_PENDIENTE,
  ...CATEGORIAS_ACTIVOS, SIN_DETALLE, 'Sin clasificar',
];

export function mezclarConfig(defecto, guardada = {}) {
  const c = structuredClone(defecto);
  for (const [k, v] of Object.entries(guardada || {})) {
    if (v === null || v === undefined) continue;
    if (k === 'umbrales') c.umbrales = { ...c.umbrales, ...v };
    else c[k] = v;
  }
  return c;
}
