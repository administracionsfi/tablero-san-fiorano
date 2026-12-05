// Descarga a Excel de lo consultado: hoja de información (filtros, período, cortes) y hojas de detalle.
// Los totales se calculan sobre las mismas filas que muestra la pantalla.
const aFechaExcel = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function descargarExcel({ nombre, info = [], hojas = [] }) {
  const X = window.XLSX;
  if (!X) throw new Error('La librería de Excel no está disponible.');
  const libro = X.utils.book_new();

  const infoFilas = [['Tablero ejecutivo — Industrias San Fiorano'], [], ...info.map(([k, v]) => [k, v ?? ''])];
  const wsInfo = X.utils.aoa_to_sheet(infoFilas);
  wsInfo['!cols'] = [{ wch: 34 }, { wch: 90 }];
  X.utils.book_append_sheet(libro, wsInfo, 'Información');

  for (const hoja of hojas) {
    const cols = hoja.columnas;
    const filas = hoja.filas.map((f) => cols.map((c) => {
      const v = c.valor ? c.valor(f) : f[c.id];
      if (c.tipo === 'fecha') return aFechaExcel(v);
      if (c.tipo === 'pct' && typeof v === 'number') return v;
      return v === undefined ? null : v;
    }));
    const datos = [cols.map((c) => c.titulo), ...filas];
    // Mismo criterio que la tabla en pantalla: moneda y número suman salvo total:false; otros tipos solo con total:true.
    // Si ninguna fila tiene dato, el total es «No disponible», no cero.
    const sumables = cols.map((c) => (['moneda', 'numero'].includes(c.tipo) && c.total !== false) || c.total === true);
    if (filas.length && sumables.some(Boolean)) {
      datos.push(cols.map((c, j) => {
        if (j === 0) return 'TOTAL';
        if (!sumables[j]) return null;
        const nums = filas.map((f) => f[j]).filter((v) => v !== null && v !== '' && Number.isFinite(Number(v)));
        return nums.length ? nums.reduce((a, v) => a + Number(v), 0) : 'No disponible';
      }));
    }
    const ws = X.utils.aoa_to_sheet(datos, { cellDates: true, dateNF: 'dd/mm/yyyy' });
    const rango = X.utils.decode_range(ws['!ref']);
    for (let C = 0; C < cols.length; C++) {
      const z = cols[C].tipo === 'moneda' ? '#,##0' : cols[C].tipo === 'numero' ? '#,##0.##' : cols[C].tipo === 'decimal' ? '#,##0.00' : cols[C].tipo === 'pct' ? '0.0%' : cols[C].tipo === 'fecha' ? 'dd/mm/yyyy' : null;
      if (!z) continue;
      for (let R = 1; R <= rango.e.r; R++) {
        const cell = ws[X.utils.encode_cell({ r: R, c: C })];
        if (cell && (cell.t === 'n' || cell.t === 'd')) cell.z = z;
      }
    }
    ws['!cols'] = cols.map((c) => ({ wch: Math.min(48, Math.max(10, c.titulo.length + 2, c.ancho || 0)) }));
    X.utils.book_append_sheet(libro, ws, hoja.nombre.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  }
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const archivo = `SanFiorano_${nombre.replace(/[^A-Za-z0-9áéíóúñÁÉÍÓÚÑ_-]+/g, '_')}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.xlsx`;
  X.writeFile(libro, archivo, { compression: true });
  return archivo;
}
