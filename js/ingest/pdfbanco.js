// Lectura de extractos bancarios en PDF (texto). Propone datos con su evidencia y página.
// Se publican sin revisión manual solo los extractos con todos los datos y cuyo cuadre
// (saldo inicial + abonos − cargos = saldo final) se verifica; los demás pasan a revisión.
// Nunca se inventan saldos: si un dato no se encuentra con suficiente confianza queda vacío.
import { sha256 } from './lector.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

let cargando = null;
function cargarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  cargando ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = PDFJS;
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; res(window.pdfjsLib); };
    s.onerror = () => rej(new Error('No se pudo cargar el lector de PDF. Verifique la conexión a internet.'));
    document.head.appendChild(s);
  });
  return cargando;
}

export const BANCOS = [
  ['Bancolombia', /bancolombia/i], ['Davivienda', /davivienda/i], ['BBVA', /\bbbva\b/i],
  ['Banco de Bogotá', /banco\s+de\s+bogot[aá]/i], ['Banco de Occidente', /banco\s+de\s+occidente/i],
  ['Banco Popular', /banco\s+popular/i], ['Banco AV Villas', /av\s*villas/i], ['Banco Caja Social', /caja\s+social/i],
  ['Scotiabank Colpatria', /colpatria|scotiabank/i], ['Itaú', /ita[uú]/i], ['Banco Agrario', /banco\s+agrario/i],
  ['GNB Sudameris', /sudameris/i], ['Banco Pichincha', /pichincha/i], ['Banco Falabella', /banco\s+falabella/i],
  ['Bancoomeva', /bancoomeva/i], ['Banco W', /banco\s+w\b/i], ['Banco Serfinanza', /serfinanza/i], ['Banco Finandina', /finandina/i],
  ['Nequi', /\bnequi\b/i], ['Lulo Bank', /lulo\s*bank/i], ['Nu Colombia', /\bnu\s+colombia\b|\bnubank\b/i],
];

const MESES = { ene: 1, enero: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4, may: 5, mayo: 5, jun: 6, junio: 6, jul: 7, julio: 7, ago: 8, agosto: 8, sep: 9, sept: 9, septiembre: 9, setiembre: 9, oct: 10, octubre: 10, nov: 11, noviembre: 11, dic: 12, diciembre: 12 };
const pad = (n) => String(n).padStart(2, '0');

function fechaDe(t) {
  t = t.trim();
  let m = t.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (m) return valida(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return valida(y, +m[2], +m[1]); }
  m = t.match(/^(\d{1,2})\s*(?:de\s+)?([a-záé]+)\.?\s*(?:de\s+|del\s+)?(\d{4})$/i);
  if (m && MESES[m[2].toLowerCase()]) return valida(+m[3], MESES[m[2].toLowerCase()], +m[1]);
  return null;
}
function valida(y, mo, d) {
  if (y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 ? `${y}-${pad(mo)}-${pad(d)}` : null;
}
const ultimoDia = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();

// Interpreta montos en formato colombiano (1.234.567,89) o estadounidense (1,234,567.89).
export function montoDe(t) {
  let s = t.replace(/[\s$]/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (/^[.,]\d{1,2}$/.test(s)) return (neg ? -1 : 1) * Number(`0.${s.slice(1)}`) || 0; // «$ .00» = cero
  if (!/^\d[\d.,]*$/.test(s)) return null;
  let entero = s, dec = '';
  const m = s.match(/^(.*)[.,](\d{1,2})$/);
  if (m) { entero = m[1]; dec = m[2]; }
  if (!/^(\d{1,3}([.,]\d{3})*|\d+)$/.test(entero)) return null;
  const n = Number(entero.replace(/[.,]/g, '') + (dec ? `.${dec}` : ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}
// Incluye «$ .00» (cero sin parte entera, como lo escribe Bancolombia) solo cuando lleva el signo $.
const RE_MONTO = /\(?-?\$?\s?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?\)?-?|\(?-?\$?\s?\d+[.,]\d{2}\)?-?|\(?-?\$\s?[.,]\d{2}\b\)?-?/g;

function lineasDePagina(items) {
  const filas = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    let f = filas.find((r) => Math.abs(r.y - y) < 3);
    if (!f) { f = { y, partes: [] }; filas.push(f); }
    f.partes.push({ x, s: it.str });
  }
  filas.sort((a, b) => b.y - a.y);
  return filas.map((f) => f.partes.sort((a, b) => a.x - b.x).map((p) => p.s).join(' ').replace(/\s+/g, ' ').trim());
}

function enmascarar(texto, cuentaCompleta) {
  let t = texto;
  if (cuentaCompleta) {
    const digs = cuentaCompleta.replace(/\D/g, '');
    const patron = new RegExp(digs.split('').join('[\\s-]?'), 'g');
    t = t.replace(patron, `****${digs.slice(-4)}`);
  }
  return t.replace(/\b\d[\d\s-]{8,}\d\b/g, (x) => {
    const d = x.replace(/\D/g, '');
    return d.length >= 10 ? `****${d.slice(-4)}` : x;
  });
}

function buscarSaldo(paginas, reEtiqueta) {
  for (let p = 0; p < paginas.length; p++) {
    const ls = paginas[p];
    for (let i = 0; i < ls.length; i++) {
      const m = ls[i].match(reEtiqueta);
      if (!m) continue;
      const resto = ls[i].slice(m.index + m[0].length);
      // Tramo entre la etiqueta y la siguiente palabra (p. ej. «SALDO ANTERIOR $ 1.234,56 SALDO PROMEDIO …»):
      // si allí hay un único monto, corresponde a la etiqueta.
      const tramo = resto.split(/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/)[0];
      const enTramo = tramo.match(RE_MONTO);
      if (enTramo?.length === 1) {
        const v = montoDe(enTramo[0]);
        if (v !== null) return { valor: v, pagina: p + 1, evidencia: ls[i], confianza: 'alta' };
      }
      const montos = resto.match(RE_MONTO);
      if (montos?.length) {
        const v = montoDe(montos[0]);
        if (v !== null) return { valor: v, pagina: p + 1, evidencia: ls[i], confianza: montos.length === 1 ? 'alta' : 'media' };
      }
      const sig = ls[i + 1]?.match(RE_MONTO);
      if (sig?.length) {
        const v = montoDe(sig[0]);
        if (v !== null) return { valor: v, pagina: p + 1, evidencia: `${ls[i]} / ${ls[i + 1]}`, confianza: 'baja' };
      }
    }
  }
  return null;
}

export function analizarTexto(paginas) {
  const todo = paginas.map((l) => l.join('\n')).join('\n');
  const r = { banco: null, cuenta: null, tipoCuenta: null, desde: null, hasta: null, saldoInicial: null, saldoFinal: null, cuentaCompleta: null };

  for (const [nombre, re] of BANCOS) {
    for (let p = 0; p < paginas.length; p++) {
      const l = paginas[p].find((x) => re.test(x));
      if (l) { r.banco = { valor: nombre, pagina: p + 1, evidencia: l, confianza: p === 0 ? 'alta' : 'media' }; break; }
    }
    if (r.banco) break;
  }

  const reCuenta = /(?:n[uú]mero\s+de\s+(?:la\s+)?cuenta|no\.?\s*(?:de\s+)?cuenta|cuenta\s+(?:de\s+)?(?:ahorros?|corriente)(?:\s+n[oº°.]*)?|cuenta\s*(?:n[oº°.]+|#)|cta\.?\s*(?:n[oº°.]+|#)?|producto)\s*[:#]?\s*((?:[*xX]{2,}[\s-]?)?\d(?:[\d\s-]{2,22}\d)?)/i;
  for (let p = 0; p < paginas.length && !r.cuenta; p++) {
    for (const l of paginas[p]) {
      const m = l.match(reCuenta);
      if (m) {
        const d = m[1].replace(/\D/g, '');
        if (d.length >= 4) {
          r.cuentaCompleta = /[*xX]/.test(m[1]) ? null : m[1];
          r.cuenta = { valor: d.slice(-4), pagina: p + 1, evidencia: l, confianza: d.length >= 6 ? 'alta' : 'media' };
          break;
        }
      }
    }
  }
  // Formato tipo Bancolombia: «CUENTA CORRIENTE» en una línea y «NÚMERO 0000000000» en otra.
  if (!r.cuenta && paginas[0] && /cuenta/i.test(paginas[0].join(' '))) {
    for (const l of paginas[0]) {
      const m = l.match(/^n[uú]mero\s*[:#]?\s*(\d[\d\s-]{4,22}\d)\s*$/i);
      if (m) {
        const d = m[1].replace(/\D/g, '');
        r.cuentaCompleta = m[1];
        r.cuenta = { valor: d.slice(-4), pagina: 1, evidencia: l, confianza: d.length >= 6 ? 'alta' : 'media' };
        break;
      }
    }
  }
  if (/ahorro/i.test(todo)) r.tipoCuenta = 'Ahorros';
  else if (/corriente/i.test(todo)) r.tipoCuenta = 'Corriente';

  const F = '(\\d{4}[/.-]\\d{1,2}[/.-]\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2}\\s*(?:de\\s+)?[a-záé]+\\.?\\s*(?:de\\s+|del\\s+)?\\d{4})';
  const patrones = [
    new RegExp(`desde\\s*:?\\s*${F}\\s*(?:hasta|al|a)\\s*:?\\s*${F}`, 'i'),
    new RegExp(`(?:per[ií]odo|periodo\\s+facturado|extracto\\s+del?)\\s*:?\\s*(?:del?\\s*)?${F}\\s*(?:-|–|a|al|hasta)\\s*${F}`, 'i'),
    new RegExp(`del?\\s+${F}\\s+(?:al|a|hasta)\\s+${F}`, 'i'),
  ];
  outer: for (let p = 0; p < paginas.length; p++) {
    for (const l of paginas[p]) {
      for (const re of patrones) {
        const m = l.match(re);
        if (m) {
          const a = fechaDe(m[1]); const b = fechaDe(m[2]);
          if (a && b && a <= b) {
            r.desde = { valor: a, pagina: p + 1, evidencia: l, confianza: 'alta' };
            r.hasta = { valor: b, pagina: p + 1, evidencia: l, confianza: 'alta' };
            break outer;
          }
        }
      }
    }
  }
  if (!r.desde) {
    // Mes y año sueltos (p. ej. "ENERO 2026"): confianza baja, se debe confirmar.
    for (let p = 0; p < Math.min(paginas.length, 1); p++) {
      for (const l of paginas[p]) {
        const m = l.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:de\s+)?(\d{4})\b/i);
        if (m) {
          const mo = MESES[m[1].toLowerCase()], y = +m[2];
          r.desde = { valor: `${y}-${pad(mo)}-01`, pagina: p + 1, evidencia: l, confianza: 'baja' };
          r.hasta = { valor: `${y}-${pad(mo)}-${pad(ultimoDia(y, mo))}`, pagina: p + 1, evidencia: l, confianza: 'baja' };
          break;
        }
      }
    }
  }

  r.saldoInicial = buscarSaldo(paginas, /saldo\s+(?:anterior|inicial|del\s+per[ií]odo\s+anterior)/i);
  r.saldoFinal = buscarSaldo(paginas, /(?:saldo\s+(?:final|actual|a\s+la\s+fecha|al\s+corte|nuevo|disponible\s+final)|nuevo\s+saldo)/i);

  // Totales del resumen, solo para verificar los saldos (no se usan como ingresos ni egresos).
  r.totalAbonos = buscarSaldo(paginas, /total\s+(?:de\s+)?(?:abonos|cr[eé]ditos|consignaciones|dep[oó]sitos)/i);
  r.totalCargos = buscarSaldo(paginas, /total\s+(?:de\s+)?(?:cargos|d[eé]bitos|retiros)/i);
  const confiable = (x) => x && x.confianza !== 'baja';
  if (confiable(r.saldoInicial) && confiable(r.saldoFinal) && confiable(r.totalAbonos) && confiable(r.totalCargos)) {
    const dif = Math.round((r.saldoInicial.valor + r.totalAbonos.valor - Math.abs(r.totalCargos.valor) - r.saldoFinal.valor) * 100) / 100;
    r.cuadre = { ok: Math.abs(dif) <= 1, diferencia: dif };
  }

  for (const k of ['banco', 'cuenta', 'desde', 'hasta', 'saldoInicial', 'saldoFinal', 'totalAbonos', 'totalCargos']) {
    if (r[k]) r[k].evidencia = enmascarar(r[k].evidencia, r.cuentaCompleta);
  }
  delete r.cuentaCompleta;
  return r;
}

export async function leerExtracto(archivo, clave) {
  const buffer = await archivo.arrayBuffer();
  const hash = await sha256(buffer);
  const pdfjs = await cargarPdfJs();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), password: clave || undefined, isEvalSupported: false, disableFontFace: true }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') return { hash, requiereClave: true, claveIncorrecta: e.code === 2 };
    return { hash, error: `No se pudo abrir el PDF (${e?.message || e}). Puede estar dañado; complete los datos manualmente.` };
  }
  const paginas = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const tc = await pg.getTextContent();
    paginas.push(lineasDePagina(tc.items));
  }
  const chars = paginas.flat().join('').replace(/\s/g, '').length;
  if (chars < 30) {
    return { hash, numPaginas: doc.numPages, sinTexto: true, propuesta: null,
      error: 'El PDF no contiene texto legible (probablemente es una imagen escaneada). Diligencie los datos revisando el documento.' };
  }
  return { hash, numPaginas: doc.numPages, propuesta: analizarTexto(paginas) };
}
