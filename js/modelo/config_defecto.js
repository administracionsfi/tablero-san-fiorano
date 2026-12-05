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
  // grupo: separa las compras (de inventario) de los gastos según la serie del documento.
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
  // Primera regla que coincide con el inicio de la referencia define la categoría.
  reglas_categoria: [
    { prefijos: ['15'], categoria: 'Maquinaria y equipo', nota: 'PUC 15: maquinaria, equipo y flota de transporte (1540, por confirmar)' },
    { prefijos: ['1'], categoria: 'Otros activos', nota: 'Resto de cuentas PUC 1' },
    { prefijos: ['MP'], categoria: 'Materias primas', nota: 'Artículos con código MP…' },
    { prefijos: ['ME'], categoria: 'Material de empaque', nota: 'Artículos con código ME… (por confirmar si se agrupa con materias primas)' },
    { prefijos: ['7'], categoria: 'Costos indirectos de producción', nota: 'Cuentas PUC 7 (por confirmar)' },
    { prefijos: ['5110', '5120', '5135', '5150', '5155', '5210', '5220', '5235', '5250', '5255'], categoria: 'Servicios', nota: 'Honorarios, arrendamientos, servicios, adecuaciones y viajes (PUC)' },
    { prefijos: ['5'], categoria: 'Gastos', nota: 'Resto de cuentas PUC 5' },
    { alfabetico: true, categoria: 'Mercancía', nota: 'Códigos de artículo alfabéticos (productos para reventa)' },
  ],
  excepciones_categoria: {},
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

// Grupos de los documentos de compra (por serie). Las entradas de almacén sin factura van con «Compras».
export const GRUPOS_COMPRA = { compras: 'Compras', gastos: 'Gastos', sin_grupo: 'Sin grupo (serie sin configurar)' };
export const ORDEN_GRUPOS = ['compras', 'gastos', 'sin_grupo'];
// Grupo de una serie; si la configuración guardada es anterior al grupo, se usa el valor inicial de esa serie.
export function grupoDeSerie(serie, config) {
  return config.series_compras?.[serie]?.grupo || CONFIG_DEFECTO.series_compras[serie]?.grupo || 'sin_grupo';
}

export const ORDEN_CATEGORIAS = [
  'Mercancía', 'Materias primas', 'Material de empaque', 'Servicios', 'Gastos',
  'Costos indirectos de producción', 'Maquinaria y equipo', 'Otros activos', 'Sin detalle de líneas', 'Sin clasificar',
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
