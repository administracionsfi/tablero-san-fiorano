// Perfiles de archivo: qué campos necesita cada tipo de carga y con qué encabezados
// suele venir cada campo. El orden de los campos importa cuando un encabezado se repite
// (por ejemplo, "Serie" aparece dos veces en el detalle de compras: albarán y factura).
const doc = (tercero) => [
  { id: 'serie', etiqueta: 'Serie / área de negocio', req: true, tipo: 'texto', sin: ['area de negocio', 'serie', 'prefijo', 'tipo documento', 'tipo de documento'] },
  { id: 'numero', etiqueta: 'Número de documento', req: true, tipo: 'texto', sin: ['numero factura', 'num factura', 'no factura', 'numero documento', 'numero', 'factura', 'documento', 'consecutivo'] },
  { id: 'codigo', etiqueta: `Código del ${tercero}`, req: false, tipo: 'codigo', sin: ['codigo', `codigo ${tercero}`, `cod ${tercero}`] },
  { id: 'nif', etiqueta: 'NIT / NIF', req: false, tipo: 'codigo', sin: ['nif', 'nit', 'identificacion', 'cedula', 'nit nif'] },
  { id: 'tercero', etiqueta: tercero === 'cliente' ? 'Cliente' : 'Proveedor', req: true, tipo: 'texto', sin: tercero === 'cliente' ? ['cliente', 'nombre cliente', 'razon social cliente'] : ['proveedor', 'nombre proveedor', 'razon social proveedor'] },
  { id: 'fecha', etiqueta: 'Fecha del documento', req: true, tipo: 'fecha', sin: ['fecha', 'fecha factura', 'fecha documento', 'fecha de emision', 'fecha emision'] },
  { id: 'base', etiqueta: 'Base sin IVA (subtotal)', req: true, tipo: 'numero', sin: ['base imponible', 'base', 'subtotal', 'valor sin iva', 'valor antes de iva'] },
  { id: 'impuestos', etiqueta: 'IVA / impuestos', req: false, tipo: 'numero', sin: ['impuestos', 'iva', 'valor iva', 'impuesto'] },
  { id: 'total', etiqueta: 'Total del documento', req: false, tipo: 'numero', sin: ['total neto', 'total', 'valor total', 'total documento'] },
];

export const PERFILES = {
  ventas_doc: {
    id: 'ventas_doc', nombre: 'Ventas por documento', fuente: 'ventas',
    descripcion: 'Una fila por factura o nota crédito de venta (sin detalle de artículos).',
    campos: doc('cliente'), valorCampo: 'base',
  },
  ventas_det: {
    id: 'ventas_det', nombre: 'Ventas por artículo', fuente: 'ventas',
    descripcion: 'Una fila por artículo vendido dentro de cada documento (con producto, línea, vendedor y cantidad).',
    campos: [
      { id: 'serie', etiqueta: 'Serie / área de negocio', req: true, tipo: 'texto', sin: ['area de negocio', 'serie factura', 'serie', 'prefijo'] },
      { id: 'numero', etiqueta: 'Número de documento', req: true, tipo: 'texto', sin: ['numero factura', 'num factura', 'numero', 'factura', 'documento'] },
      { id: 'fecha', etiqueta: 'Fecha', req: true, tipo: 'fecha', sin: ['fecha', 'fecha factura', 'fecha documento'] },
      { id: 'codigo', etiqueta: 'Código del cliente', req: false, tipo: 'codigo', sin: ['codigo cliente', 'cod cliente', 'codigo'] },
      { id: 'nif', etiqueta: 'NIT / NIF', req: false, tipo: 'codigo', sin: ['nif', 'nit', 'identificacion'] },
      { id: 'tercero', etiqueta: 'Cliente', req: true, tipo: 'texto', sin: ['cliente', 'nombre cliente', 'razon social'] },
      { id: 'vendedor', etiqueta: 'Vendedor', req: false, tipo: 'texto', sin: ['vendedor', 'nombre vendedor', 'asesor', 'comercial'] },
      { id: 'referencia', etiqueta: 'Código de producto', req: true, tipo: 'codigo', sin: ['referencia', 'codigo producto', 'codigo articulo', 'cod articulo', 'articulo', 'sku'] },
      { id: 'descripcion', etiqueta: 'Descripción', req: false, tipo: 'texto', sin: ['descripcion', 'nombre producto', 'producto', 'descripcion articulo'] },
      { id: 'linea', etiqueta: 'Línea', req: false, tipo: 'texto', sin: ['linea', 'familia', 'linea producto', 'categoria', 'seccion'] },
      { id: 'unidad', etiqueta: 'Unidad de medida', req: false, tipo: 'texto', sin: ['unidad de medida', 'unidad medida', 'um', 'u m', 'unidad'] },
      { id: 'cantidad', etiqueta: 'Cantidad', req: true, tipo: 'numero', sin: ['cantidad', 'unidades', 'uds', 'cant'] },
      { id: 'base', etiqueta: 'Valor sin IVA de la línea', req: true, tipo: 'numero', sin: ['base imponible', 'importe total', 'importe', 'subtotal', 'valor sin iva', 'valor'] },
      { id: 'impuestos', etiqueta: 'IVA de la línea', req: false, tipo: 'numero', sin: ['iva', 'impuestos', 'valor iva'] },
    ],
    valorCampo: 'base',
  },
  compras_doc: {
    id: 'compras_doc', nombre: 'Compras por documento', fuente: 'compras',
    descripcion: 'Una fila por factura, documento soporte o nota de compra.',
    campos: doc('proveedor'), valorCampo: 'base',
  },
  compras_det: {
    id: 'compras_det', nombre: 'Compras por referencia', fuente: 'compras',
    descripcion: 'Una fila por referencia (artículo o cuenta contable) dentro de cada documento de compra.',
    campos: [
      { id: 'referencia', etiqueta: 'Referencia (artículo o cuenta)', req: true, tipo: 'codigo', sin: ['referencia', 'codigo articulo', 'articulo', 'cuenta'] },
      { id: 'descripcion', etiqueta: 'Descripción', req: false, tipo: 'texto', sin: ['descripcion', 'nombre articulo', 'concepto'] },
      { id: 'cod_barras', etiqueta: 'Código de barras', req: false, tipo: 'codigo', sin: ['cod barras', 'codigo de barras', 'codigo barras', 'ean'] },
      { id: 'talla', etiqueta: 'Talla', req: false, tipo: 'texto', sin: ['talla 1', 'talla'] },
      { id: 'color', etiqueta: 'Color', req: false, tipo: 'texto', sin: ['color 1', 'color'] },
      { id: 'serie_alb', etiqueta: 'Serie del albarán (entrada)', req: false, tipo: 'texto', sin: ['serie albaran', 'serie'] },
      { id: 'num_alb', etiqueta: 'Número del albarán (entrada)', req: false, tipo: 'texto', sin: ['num albaran', 'numero albaran', 'albaran'] },
      { id: 'fecha', etiqueta: 'Fecha', req: true, tipo: 'fecha', sin: ['fecha', 'fecha factura', 'fecha documento'] },
      { id: 'serie', etiqueta: 'Serie de la factura', req: true, tipo: 'texto', sin: ['serie factura', 'serie', 'area de negocio'] },
      // «Número Documento»: formato sin albarán (desde noviembre de 2026), con una sola serie y el número de la factura.
      { id: 'numero', etiqueta: 'Número de la factura', req: true, tipo: 'texto', sin: ['num factura', 'numero factura', 'factura', 'numero documento', 'num documento'] },
      { id: 'codigo', etiqueta: 'Código del proveedor', req: true, tipo: 'codigo', sin: ['codigo', 'codigo proveedor', 'cod proveedor'] },
      { id: 'tercero', etiqueta: 'Proveedor', req: true, tipo: 'texto', sin: ['nombre proveedor', 'proveedor'] },
      { id: 'unidades', etiqueta: 'Unidades', req: false, tipo: 'numero', sin: ['unidades', 'uds', 'cantidad', 'cant'] },
      { id: 'importe', etiqueta: 'Importe sin IVA', req: true, tipo: 'numero', sin: ['importe total', 'importe', 'base imponible', 'valor', 'subtotal'] },
    ],
    valorCampo: 'importe',
  },
  // Inventario: foto de existencias a una fecha de corte. La fecha no viene en las filas: se toma del nombre del
  // archivo o la indica Gestión al cargar. La valoración es la del sistema contable; no es costo de ventas.
  inventario: {
    id: 'inventario', nombre: 'Inventario (existencias a una fecha de corte)', fuente: 'inventario', corte: true,
    descripcion: 'Una fila por referencia con su existencia (stock) y su valoración a una fecha de corte. La fecha de corte se toma del nombre del archivo o se indica al cargar.',
    campos: [
      { id: 'referencia', etiqueta: 'Referencia', req: true, tipo: 'codigo', sin: ['referencia', 'codigo articulo', 'codigo producto', 'articulo', 'codigo'] },
      { id: 'descripcion', etiqueta: 'Descripción', req: false, tipo: 'texto', sin: ['descripcion', 'nombre articulo', 'producto'] },
      { id: 'talla', etiqueta: 'Talla', req: false, tipo: 'texto', sin: ['talla 1', 'talla'] },
      { id: 'color', etiqueta: 'Color', req: false, tipo: 'texto', sin: ['color 1', 'color'] },
      { id: 'cod_barras', etiqueta: 'Código de barras', req: false, tipo: 'codigo', sin: ['cod barras', 'codigo de barras', 'codigo barras', 'ean'] },
      { id: 'unidad', etiqueta: 'Unidad de medida', req: false, tipo: 'texto', sin: ['unidad de medida', 'unidad medida', 'um', 'unidad'] },
      { id: 'almacen', etiqueta: 'Almacén / bodega', req: false, tipo: 'texto', sin: ['almacen', 'bodega'] },
      { id: 'cantidad', etiqueta: 'Existencia (stock)', req: true, tipo: 'numero', sin: ['stock', 'existencia', 'existencias', 'saldo', 'cantidad'] },
      { id: 'valoracion', etiqueta: 'Valoración del inventario', req: false, tipo: 'numero', sin: ['valoracion', 'valor inventario', 'valorizado', 'costo total', 'valor total'] },
    ],
    valorCampo: 'valoracion',
  },
};

export const TIPOS_CARGA = {
  ventas_doc: 'Ventas por documento',
  ventas_det: 'Ventas por artículo',
  compras_doc: 'Compras por documento',
  compras_det: 'Compras por referencia',
  banco: 'Extracto bancario',
  inventario: 'Inventario',
};
