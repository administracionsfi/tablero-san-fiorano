// Ayudas mínimas para construir la interfaz sin librerías.
export function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      // Por CSSOM y no como atributo: la política de seguridad (CSP) no admite estilos en línea.
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'multiple' || k === 'hidden') el[k] = !!v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  agregar(el, hijos);
  return el;
}

function agregar(el, hijos) {
  for (const c of hijos) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) agregar(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function limpiar(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let contadorId = 0;
export const nuevoId = (p = 'el') => `${p}-${++contadorId}`;

export function aviso(mensaje, tipo = 'info', duracion = 5000) {
  let zona = document.getElementById('zona-avisos');
  if (!zona) {
    zona = h('div', { id: 'zona-avisos', class: 'zona-avisos', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(zona);
  }
  const t = h('div', { class: `toast toast-${tipo}` }, mensaje);
  zona.appendChild(t);
  setTimeout(() => t.remove(), duracion);
}

export function guardarPreferencia(clave, valor) {
  try { localStorage.setItem(`sf_${clave}`, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
}
export function leerPreferencia(clave, porDefecto = null) {
  try {
    const v = localStorage.getItem(`sf_${clave}`);
    return v === null ? porDefecto : JSON.parse(v);
  } catch { return porDefecto; }
}
