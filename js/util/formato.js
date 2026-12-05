// Formatos numéricos y de fecha para Colombia (es-CO).
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const ND = 'No disponible';

const nfMoneda = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const nf0 = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

export const esNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function moneda(v) {
  if (!esNum(v)) return ND;
  return nfMoneda.format(Math.round(v)).replace(/ /g, ' ');
}

// Valor abreviado en millones de pesos (M) para tarjetas y gráficos.
export function monedaCorta(v) {
  if (!esNum(v)) return ND;
  const a = Math.abs(v);
  const s = v < 0 ? '−' : '';
  if (a >= 1e6) {
    const m = a / 1e6;
    return `${s}$ ${(m >= 100 ? nf0 : nf1).format(m)} M`;
  }
  return `${s}$ ${nf0.format(Math.round(a))}`;
}

export function numero(v, dec = 0) {
  if (!esNum(v)) return ND;
  return dec === 0 ? nf0.format(Math.round(v)) : (dec === 1 ? nf1 : nf2).format(v);
}

export function pct(v, dec = 1) {
  if (!esNum(v)) return ND;
  return `${(dec === 1 ? nf1 : nf0).format(v * 100)} %`;
}

// 'YYYY-MM-DD' -> 'DD/MM/YYYY'
export function fecha(iso) {
  if (!iso) return ND;
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function fechaHora(ts) {
  if (!ts) return ND;
  const d = new Date(ts);
  if (isNaN(d)) return ND;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 'YYYY-MM' -> 'ene 2026'
export function mesCorto(ym) {
  const [y, m] = ym.split('-');
  return `${MESES_CORTOS[+m - 1]} ${y}`;
}
export function mesLargo(ym) {
  const [y, m] = ym.split('-');
  return `${MESES[+m - 1]} de ${y}`;
}

export function hoyISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Variación entre un valor y su base de comparación, con explicación cuando el
// porcentaje no es interpretable. magnitud=true compara valores absolutos
// (útil para notas crédito, que vienen en negativo).
export function variacion(actual, anterior, { magnitud = false } = {}) {
  if (!esNum(actual)) return { abs: null, pct: null, motivo: 'Sin dato en el período seleccionado' };
  if (!esNum(anterior)) return { abs: null, pct: null, motivo: 'Sin datos en el período de comparación' };
  const a = magnitud ? Math.abs(actual) : actual;
  const b = magnitud ? Math.abs(anterior) : anterior;
  const abs = a - b;
  if (b === 0) return { abs, pct: null, motivo: 'La base de comparación es cero: el porcentaje no es interpretable' };
  return { abs, pct: abs / Math.abs(b), motivo: null };
}

export function textoVariacion(v, formatoAbs = monedaCorta) {
  if (!v) return '';
  if (v.abs === null) return v.motivo;
  const signo = v.abs > 0 ? '+' : (v.abs < 0 ? '−' : '');
  const absTxt = formatoAbs(Math.abs(v.abs)).replace(/^−/, '');
  if (v.pct === null) return `${signo}${absTxt} · ${v.motivo}`;
  return `${signo}${absTxt} (${signo}${nf1.format(Math.abs(v.pct) * 100)} %)`;
}

export function normalizarTexto(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
