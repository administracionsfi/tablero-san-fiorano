// «Mi cuenta»: datos del usuario con la sesión iniciada y cambio de su propia contraseña (cualquier rol, también Consulta).
// Usa el cliente de Supabase de la sesión (auth.updateUser): no hay claves administrativas en el navegador ni correo de
// recuperación. Las contraseñas solo viven en los campos del formulario: no se guardan, no se registran y se borran
// al terminar o al cerrar la ventana.
import { h, aviso } from '../util/dom.js';
import { abrirModal } from '../ui/componentes.js';

export const MIN_CLAVE = 10; // mismo mínimo que la pantalla «Defina su nueva contraseña»

let n = 0;
function campoClave(etiqueta, autocomplete, ayuda = null) {
  const id = `cuenta-clave-${++n}`;
  const input = h('input', { type: 'password', id, class: 'campo', autocomplete, required: true, spellcheck: 'false', 'aria-describedby': ayuda ? `${id}-ayuda` : null });
  const grupo = h('label', { class: 'campo-grupo', for: id }, h('span', { class: 'campo-etiqueta' }, etiqueta), input,
    ayuda ? h('span', { class: 'nota', id: `${id}-ayuda` }, ayuda) : null);
  return { input, grupo };
}

export function abrirMiCuenta({ almacen, sesion }) {
  const u = sesion.usuario;
  const local = almacen.modo === 'local';
  const nueva = campoClave('Nueva contraseña', 'new-password', `Mínimo ${MIN_CLAVE} caracteres. El servidor puede exigir además otros requisitos; si no los cumple, se lo indicará.`);
  const confirma = campoClave('Confirmar la nueva contraseña', 'new-password');
  const actual = campoClave('Contraseña actual', 'current-password', 'Solo se usa para confirmar que es usted; no se guarda.');
  const zonaActual = h('div', { class: 'cuenta-reautenticar', hidden: true },
    h('p', { class: 'caja caja-aviso', role: 'note' }, 'Por seguridad, el servidor pide confirmar su contraseña actual antes de cambiarla.'), actual.grupo);
  const estado = h('p', { class: 'error-form', role: 'alert', 'aria-live': 'assertive' });
  const guardar = h('button', { type: 'submit', class: 'btn btn-pri' }, 'Guardar');
  const limpiarCampos = () => { for (const c of [nueva, confirma, actual]) c.input.value = ''; };

  // Campo de usuario oculto: permite que el gestor de contraseñas del navegador asocie la nueva clave a esta cuenta.
  const form = h('form', { class: 'form-cuenta', novalidate: true },
    h('input', { type: 'text', name: 'username', autocomplete: 'username', value: u.email || '', hidden: true, readonly: true, tabindex: '-1', 'aria-hidden': 'true' }),
    nueva.grupo, confirma.grupo, zonaActual, estado, h('div', { class: 'acciones' }, guardar));

  const validar = () => {
    const a = nueva.input.value, b = confirma.input.value;
    if (!a) return { msg: 'Escriba la nueva contraseña.', campo: nueva.input };
    if (a.length < MIN_CLAVE) return { msg: `La nueva contraseña debe tener al menos ${MIN_CLAVE} caracteres.`, campo: nueva.input };
    if (!b) return { msg: 'Confirme la nueva contraseña.', campo: confirma.input };
    if (a !== b) return { msg: 'La confirmación no coincide con la nueva contraseña.', campo: confirma.input };
    if (!zonaActual.hidden && !actual.input.value) return { msg: 'Escriba su contraseña actual.', campo: actual.input };
    return null;
  };

  let cerrar = null;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    estado.textContent = '';
    for (const c of [nueva, confirma, actual]) c.input.removeAttribute('aria-invalid');
    const v = validar();
    if (v) { estado.textContent = v.msg; v.campo.setAttribute('aria-invalid', 'true'); v.campo.focus(); return; }
    guardar.disabled = true;
    guardar.textContent = 'Guardando…';
    try {
      if (!zonaActual.hidden) await almacen.reautenticar(actual.input.value);
      await almacen.cambiarClave(nueva.input.value);
      limpiarCampos();
      cerrar?.();
      aviso('Contraseña actualizada. Úsela la próxima vez que ingrese.', 'ok', 8000);
    } catch (er) {
      if (er.reautenticar) {
        zonaActual.hidden = false;
        estado.textContent = er.message;
        actual.input.focus();
      } else {
        estado.textContent = er.message;
        if (!zonaActual.hidden && /actual no es correcta/.test(er.message)) { actual.input.value = ''; actual.input.setAttribute('aria-invalid', 'true'); actual.input.focus(); }
      }
    } finally {
      guardar.disabled = false;
      guardar.textContent = 'Guardar';
    }
  });

  const datos = h('dl', { class: 'cuenta-datos' },
    h('dt', null, 'Usuario'), h('dd', null, u.nombre || '—'),
    h('dt', null, 'Correo'), h('dd', null, local ? 'No aplica (prueba local)' : (u.email || '—')),
    h('dt', null, 'Permiso'), h('dd', null, sesion.rol === 'gestion' ? 'Gestión: cargar, validar, corregir y publicar' : 'Consulta: consultar y descargar'));

  cerrar = abrirModal({
    titulo: 'Mi cuenta', ancho: 'peq',
    contenido: h('div', { class: 'cuenta' }, datos,
      h('h3', { class: 'cuenta-sub' }, 'Cambiar contraseña'),
      h('p', { class: 'nota' }, 'Cambia solo la contraseña de la cuenta con la que ingresó. No se envía ningún correo.'),
      local ? h('p', { class: 'caja caja-aviso', role: 'note' }, 'En la prueba local no hay contraseñas: el cambio solo funciona en el tablero publicado.') : null,
      form),
  });
  // Al cerrar la ventana por cualquier vía, los campos se vacían (el formulario sale del documento).
  const obs = new MutationObserver(() => { if (!form.isConnected) { limpiarCampos(); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
  nueva.input.focus();
}
