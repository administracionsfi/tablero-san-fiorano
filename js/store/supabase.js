// Adaptador de producción: Supabase (autenticación, PostgreSQL con RLS, almacenamiento privado).
// La autorización real ocurre en el servidor (políticas RLS y funciones del esquema SQL).
const LOTE = 1000;

function traducir(error) {
  const m = error?.message || String(error);
  if (/Invalid login credentials/i.test(m)) return new Error('Correo o contraseña incorrectos.');
  if (/Email not confirmed/i.test(m)) return new Error('El correo aún no ha sido confirmado.');
  if (/No autorizado|42501|permission denied|row-level security/i.test(m)) return new Error('No tiene permiso para esta acción.');
  if (/Failed to fetch|NetworkError/i.test(m)) return new Error('No hay conexión con el servidor. Verifique su conexión a internet.');
  return new Error(m);
}

const nombreSeguro = (n) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');

// ---- Copia local de la información publicada (IndexedDB del dispositivo).
// La información publicada pesa decenas de MB; se descarga completa solo cuando cambia
// (nueva publicación o reversión). Se borra al cerrar sesión.
const CACHE_DB = 'sf_cache_publicado';
function abrirCache() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(CACHE_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('datos');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function leerCache(clave) {
  try {
    const db = await abrirCache();
    const valor = await new Promise((res) => {
      const q = db.transaction('datos').objectStore('datos').get(clave);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    });
    db.close();
    return valor;
  } catch { return null; }
}
async function guardarCache(clave, valor) {
  try {
    const db = await abrirCache();
    await new Promise((res) => {
      const tx = db.transaction('datos', 'readwrite');
      tx.objectStore('datos').put(valor, clave);
      tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
    });
    db.close();
  } catch { /* sin espacio o sin IndexedDB: se trabaja sin copia local */ }
}
export function borrarCache() {
  return new Promise((res) => {
    try {
      const r = indexedDB.deleteDatabase(CACHE_DB);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    } catch { res(); }
  });
}
// Huella de lo publicado: cambia con cada publicación o reversión (únicas vías por las que cambian los registros vigentes).
export const huellaPublicado = (cargas, total) =>
  `${total}|${cargas.filter((c) => c.estado === 'publicada').map((c) => `${c.id}:${c.publicado_en}`).sort().join(',')}`;

export function crearAlmacenSupabase(cfg) {
  const cli = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const bucket = cfg.bucketOriginales || 'originales';

  async function perfilDe(user) {
    const { data, error } = await cli.from('perfiles').select('nombre, rol, saludo').eq('user_id', user.id).maybeSingle();
    if (error) throw traducir(error);
    return { usuario: { id: user.id, email: user.email, nombre: data?.nombre || user.email, saludo: data?.saludo || '' }, rol: data?.rol || null };
  }

  // Lee los registros vigentes por tramos del identificador (uuid), en paralelo y sin saltos (OFFSET):
  // cada página continúa desde el último id leído, así el costo no crece con el tamaño de la tabla.
  async function registrosVigentes(total, progreso) {
    const hex = '0123456789abcdef';
    const tramos = [...hex].map((d, i) => ({ desde: `${d}0000000-0000-0000-0000-000000000000`, hasta: i < 15 ? `${hex[i + 1]}0000000-0000-0000-0000-000000000000` : null }));
    const salida = tramos.map(() => []);
    let leidos = 0;
    const leerTramo = async (i) => {
      const t = tramos[i];
      let ultimo = null;
      for (;;) {
        let q = cli.from('registros').select('id,carga_id,tipo,clave,ambito,fecha,valor,fila,datos').eq('vigente', true);
        q = ultimo ? q.gt('id', ultimo) : q.gte('id', t.desde);
        if (t.hasta) q = q.lt('id', t.hasta);
        const { data, error } = await q.order('id').limit(LOTE);
        if (error) throw traducir(error);
        salida[i].push(...data);
        leidos += data.length;
        progreso?.(total ? Math.min(1, leidos / total) : 1);
        if (data.length < LOTE) return;
        ultimo = data[data.length - 1].id;
      }
    };
    const cola = [...tramos.keys()];
    await Promise.all(Array.from({ length: 6 }, async () => { while (cola.length) await leerTramo(cola.shift()); }));
    return salida.flat();
  }

  return {
    modo: 'supabase',
    etiquetaModo: null,

    async sesion() {
      const { data } = await cli.auth.getSession();
      if (!data.session) return null;
      return perfilDe(data.session.user);
    },
    alCambiarSesion(cb) {
      cli.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') borrarCache(); cb(evento); });
    },
    async iniciarSesion(email, clave) {
      const { data, error } = await cli.auth.signInWithPassword({ email, password: clave });
      if (error) throw traducir(error);
      return perfilDe(data.user);
    },
    async cerrarSesion() { await borrarCache(); await cli.auth.signOut(); },
    async recuperarClave(email) {
      const { error } = await cli.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      if (error) throw traducir(error);
    },
    // Cambia la contraseña del usuario con la sesión iniciada (auth.updateUser). La contraseña no se guarda ni se registra.
    // Errores con código: same_password, weak_password (requisitos del servidor) y reauthentication_needed (la
    // configuración de cambio seguro exige un ingreso reciente): este último se marca con e.reautenticar.
    async cambiarClave(nueva) {
      const { error } = await cli.auth.updateUser({ password: nueva });
      if (!error) return;
      const codigo = error.code || '';
      const m = error.message || '';
      if (codigo === 'reauthentication_needed' || /reauthenticat/i.test(m)) {
        const e = new Error('Por seguridad, confirme su contraseña actual para continuar.');
        e.reautenticar = true;
        throw e;
      }
      if (codigo === 'same_password' || /different from the old password/i.test(m)) throw new Error('La nueva contraseña debe ser distinta de la actual.');
      if (codigo === 'weak_password' || error.name === 'AuthWeakPasswordError') {
        const motivos = { length: 'es demasiado corta', characters: 'debe combinar los tipos de caracteres que exige el servidor (minúsculas, mayúsculas, números o símbolos)', pwned: 'aparece en filtraciones conocidas; elija otra' };
        const r = (error.reasons || []).map((x) => motivos[x]).filter(Boolean);
        throw new Error(r.length ? `La contraseña no cumple los requisitos del servidor: ${r.join('; ')}.` : `La contraseña no cumple los requisitos del servidor. ${m}`.trim());
      }
      if (codigo === 'session_not_found' || codigo === 'session_expired' || /Auth session missing/i.test(m)) throw new Error('Su sesión venció. Salga e ingrese de nuevo para cambiar la contraseña.');
      throw traducir(error);
    },
    // Vuelve a ingresar con la contraseña actual del mismo usuario (para el cambio seguro). Si falla, la sesión sigue igual.
    async reautenticar(claveActual) {
      const { data } = await cli.auth.getSession();
      const email = data.session?.user?.email;
      if (!email) throw new Error('Su sesión venció. Salga e ingrese de nuevo.');
      const { error } = await cli.auth.signInWithPassword({ email, password: claveActual });
      if (error) throw /Invalid login credentials/i.test(error.message || '') ? new Error('La contraseña actual no es correcta.') : traducir(error);
    },

    async cargarPublicado(progreso) {
      const { data: s } = await cli.auth.getSession();
      const uid = s.session?.user?.id;
      const [rCount, rCargas, rConf] = await Promise.all([
        cli.from('registros').select('id', { count: 'exact', head: true }).eq('vigente', true),
        cli.from('cargas').select('*').order('creado_en', { ascending: false }),
        cli.from('configuracion').select('clave, valor'),
      ]);
      for (const r of [rCount, rCargas, rConf]) if (r.error) throw traducir(r.error);
      const count = rCount.count || 0;
      const cargas = rCargas.data || [];
      const huella = huellaPublicado(cargas, count);
      const copia = uid ? await leerCache(uid) : null;
      let registros;
      if (copia && copia.huella === huella && copia.registros?.length === count) {
        registros = copia.registros;
        progreso?.(1);
      } else {
        registros = count ? await registrosVigentes(count, progreso) : [];
        for (const r of registros) r.valor = r.valor === null ? null : Number(r.valor);
        // Solo se guarda la copia si la lectura es completa (si se publicó algo durante la descarga, la próxima vez se descarga de nuevo).
        if (uid && registros.length === count) await guardarCache(uid, { huella, registros, guardado_en: new Date().toISOString() });
      }
      return { registros, cargas, config: Object.fromEntries((rConf.data || []).map((c) => [c.clave, c.valor])), desdeCopiaLocal: registros === copia?.registros };
    },

    async listarCargas() {
      const { data, error } = await cli.from('cargas').select('*').order('creado_en', { ascending: false });
      if (error) throw traducir(error);
      const { data: perfiles } = await cli.from('perfiles').select('user_id, nombre');
      const nombres = Object.fromEntries((perfiles || []).map((p) => [p.user_id, p.nombre]));
      return data.map((c) => ({ ...c, creado_nombre: nombres[c.creado_por] || '', publicado_nombre: nombres[c.publicado_por] || '' }));
    },

    // Guarda la carga como borrador (invisible para Consulta). Si algo falla, se elimina el borrador.
    async crearBorrador(carga, registros, archivo, progreso) {
      const { data: c, error } = await cli.from('cargas').insert({ ...carga, estado: 'borrador' }).select().single();
      if (error) throw traducir(error);
      const ruta = `${c.id}/${nombreSeguro(carga.archivo)}`;
      try {
        if (archivo) {
          const { error: eu } = await cli.storage.from(bucket).upload(ruta, archivo, { upsert: false, contentType: archivo.type || undefined });
          if (eu) throw eu;
          const { error: ea } = await cli.from('cargas').update({ ruta_original: ruta }).eq('id', c.id);
          if (ea) throw ea;
        }
        for (let i = 0; i < registros.length; i += LOTE) {
          const lote = registros.slice(i, i + LOTE).map((r) => ({
            carga_id: c.id, tipo: r.tipo, clave: r.clave, ambito: r.ambito, fecha: r.fecha, valor: r.valor, fila: r.fila, datos: r.datos,
          }));
          const { error: er } = await cli.from('registros').insert(lote);
          if (er) throw er;
          progreso?.(Math.min(1, (i + LOTE) / registros.length));
        }
      } catch (e) {
        await cli.rpc('descartar_carga', { p_carga: c.id });
        if (archivo) await cli.storage.from(bucket).remove([ruta]);
        throw traducir(e);
      }
      return c.id;
    },
    async publicar(id) {
      const { data, error } = await cli.rpc('publicar_carga', { p_carga: id });
      if (error) throw traducir(error);
      return data;
    },
    async revertir(id) {
      const { data, error } = await cli.rpc('revertir_carga', { p_carga: id });
      if (error) throw traducir(error);
      return data;
    },
    async descartar(id, ruta) {
      const { error } = await cli.rpc('descartar_carga', { p_carga: id });
      if (error) throw traducir(error);
      if (ruta) await cli.storage.from(bucket).remove([ruta]);
    },
    async guardarConfig(clave, valor) {
      const { error } = await cli.from('configuracion').upsert({ clave, valor, actualizado_en: new Date().toISOString() });
      if (error) throw traducir(error);
    },
    async urlArchivo(ruta) {
      const { data, error } = await cli.storage.from(bucket).createSignedUrl(ruta, 300);
      if (error) throw traducir(error);
      return data.signedUrl;
    },
  };
}
