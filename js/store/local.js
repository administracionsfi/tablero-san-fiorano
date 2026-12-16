// Adaptador LOCAL DE PRUEBA (IndexedDB del navegador). Solo se habilita en localhost.
// No ofrece autenticación ni protección: sirve para verificar el tablero antes del despliegue.
// Replica la lógica de publicar/revertir del esquema SQL para que el comportamiento sea idéntico.
const NOMBRE_BD = 'sf_tablero_local';

function abrir() {
  return new Promise((res, rej) => {
    // Sin número de versión: abre la versión existente o crea la base (v1) si no existe.
    const r = indexedDB.open(NOMBRE_BD);
    r.onupgradeneeded = (ev) => {
      if (ev.oldVersion >= 1) return;
      const db = r.result;
      db.createObjectStore('cargas', { keyPath: 'id' });
      const s = db.createObjectStore('registros', { keyPath: 'id' });
      s.createIndex('carga', 'carga_id');
      db.createObjectStore('config', { keyPath: 'clave' });
      db.createObjectStore('archivos', { keyPath: 'ruta' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

const prom = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const finTx = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Transacción cancelada')); });

export function crearAlmacenLocal() {
  let bd = null;
  const db = async () => (bd ||= await abrir());
  const rol = () => { try { return sessionStorage.getItem('sf_rol_local') || 'gestion'; } catch { return 'gestion'; } };
  const exigirGestion = () => { if (rol() !== 'gestion') throw new Error('No tiene permiso para esta acción (rol Consulta).'); };
  const todos = async (almacen) => { const d = await db(); return prom(d.transaction(almacen).objectStore(almacen).getAll()); };

  return {
    modo: 'local',
    etiquetaModo: 'MODO LOCAL DE PRUEBA — los datos quedan solo en este navegador y no hay protección por contraseña. No usar para compartir información.',

    async sesion() {
      return { usuario: { id: 'local', email: 'local', nombre: rol() === 'gestion' ? 'Gestión (prueba local)' : 'Consulta (prueba local)' }, rol: rol() };
    },
    alCambiarSesion() {},
    async iniciarSesion() { return this.sesion(); },
    async cerrarSesion() {},
    async recuperarClave() { throw new Error('No aplica en modo local.'); },
    async cambiarClave() { throw new Error('No aplica en modo local: aquí no hay contraseñas. Pruebe la función en el tablero publicado.'); },
    async reautenticar() { throw new Error('No aplica en modo local.'); },
    cambiarRolLocal(nuevo) { try { sessionStorage.setItem('sf_rol_local', nuevo); } catch { /* */ } },

    async cargarPublicado(progreso) {
      const regs = await todos('registros');
      progreso?.(1);
      const cargas = await todos('cargas');
      const conf = await todos('config');
      const visibles = rol() === 'gestion' ? cargas : cargas.filter((c) => c.estado === 'publicada');
      return {
        registros: regs.filter((r) => r.vigente),
        cargas: visibles.sort((a, b) => (b.creado_en || '').localeCompare(a.creado_en || '')),
        config: Object.fromEntries(conf.map((c) => [c.clave, c.valor])),
      };
    },

    async listarCargas() {
      const cargas = await todos('cargas');
      return cargas.sort((a, b) => (b.creado_en || '').localeCompare(a.creado_en || ''))
        .map((c) => ({ ...c, creado_nombre: 'Gestión (local)', publicado_nombre: c.publicado_en ? 'Gestión (local)' : '' }));
    },

    async crearBorrador(carga, registros, archivo, progreso) {
      exigirGestion();
      const d = await db();
      const id = crypto.randomUUID();
      const ruta = archivo ? `${id}/${carga.archivo}` : null;
      const c = {
        ...carga, id, estado: 'borrador', ruta_original: ruta, creado_en: new Date().toISOString(), creado_por: 'local',
        registros_nuevos: null, registros_duplicados: null, registros_reemplazados: null,
      };
      const tx = d.transaction(['cargas', 'registros', 'archivos'], 'readwrite');
      tx.objectStore('cargas').put(c);
      if (archivo) tx.objectStore('archivos').put({ ruta, nombre: carga.archivo, tipo: archivo.type, datos: archivo });
      const sr = tx.objectStore('registros');
      registros.forEach((r) => sr.put({
        id: crypto.randomUUID(), carga_id: id, tipo: r.tipo, clave: r.clave, ambito: r.ambito, fecha: r.fecha,
        valor: r.valor, fila: r.fila, datos: r.datos, vigente: false, reemplazado_por: null,
      }));
      await finTx(tx);
      progreso?.(1);
      return id;
    },

    async publicar(idCarga) {
      exigirGestion();
      const d = await db();
      const cargas = await todos('cargas');
      const c = cargas.find((x) => x.id === idCarga);
      if (!c) throw new Error('La carga no existe');
      if (c.estado !== 'borrador') throw new Error(`Solo se puede publicar una carga en borrador (estado actual: ${c.estado})`);
      const cambios = [];
      let reemp = 0;
      // Modo «agregar»: un registro solo puede chocar con registros vigentes del mismo tipo, y esos solo existen
      // en cargas publicadas de ese tipo. Se leen por el índice de carga (p. ej. extractos: pocas cargas de 1 registro)
      // en vez de recorrer toda la base.
      const delTipo = cargas.filter((x) => x.tipo === c.tipo && x.estado === 'publicada');
      const rapidos = c.modo !== 'sustituir' && delTipo.reduce((s, x) => s + (x.registros || 0), 0) <= 20000
        ? await (async () => {
          const ix = d.transaction('registros').objectStore('registros').index('carga');
          const [propios, ...otras] = await Promise.all([idCarga, ...delTipo.map((x) => x.id)].map((id) => prom(ix.getAll(id))));
          return { propios, activas: new Set(otras.flat().filter((x) => x.vigente && x.tipo === c.tipo).map((x) => x.clave)) };
        })() : null;
      if (rapidos && rapidos.propios.length) {
        const clavesCarga = new Set();
        let nuevos = 0;
        for (const r of rapidos.propios) {
          if (clavesCarga.has(r.clave)) throw new Error(`Clave repetida dentro de la carga: ${r.clave}`);
          clavesCarga.add(r.clave);
          if (!rapidos.activas.has(r.clave)) { r.vigente = true; rapidos.activas.add(r.clave); cambios.push(r); nuevos++; }
        }
        const total = rapidos.propios.length;
        const tx = d.transaction(['cargas', 'registros'], 'readwrite');
        cambios.forEach((r) => tx.objectStore('registros').put(r));
        tx.objectStore('cargas').put({
          ...c, estado: 'publicada', publicado_en: new Date().toISOString(), publicado_por: 'local',
          registros_nuevos: nuevos, registros_duplicados: total - nuevos, registros_reemplazados: 0,
        });
        await finTx(tx);
        return { nuevos, duplicados: total - nuevos, reemplazados: 0 };
      }
      const regs = await todos('registros');
      const propios = regs.filter((r) => r.carga_id === idCarga);
      if (!propios.length) throw new Error('La carga no tiene registros');
      if (c.modo === 'sustituir') {
        if (!c.periodo_desde || !c.periodo_hasta) throw new Error('Falta el período a sustituir');
        const todosAmb = (c.ambitos || ['*']).includes('*');
        for (const r of regs) {
          if (r.vigente && r.tipo === c.tipo && r.carga_id !== c.id && r.fecha >= c.periodo_desde && r.fecha <= c.periodo_hasta
            && (todosAmb || c.ambitos.includes(r.ambito))) {
            r.vigente = false; r.reemplazado_por = c.id; cambios.push(r); reemp++;
          }
        }
      }
      const activas = new Set(regs.filter((r) => r.vigente).map((r) => `${r.tipo}\u0001${r.clave}`));
      const clavesCarga = new Set();
      let nuevos = 0;
      for (const r of propios) {
        const k = `${r.tipo}\u0001${r.clave}`;
        if (clavesCarga.has(k)) throw new Error(`Clave repetida dentro de la carga: ${r.clave}`);
        clavesCarga.add(k);
        if (!activas.has(k)) { r.vigente = true; activas.add(k); cambios.push(r); nuevos++; }
      }
      const tx = d.transaction(['cargas', 'registros'], 'readwrite');
      const sr = tx.objectStore('registros');
      cambios.forEach((r) => sr.put(r));
      tx.objectStore('cargas').put({
        ...c, estado: 'publicada', publicado_en: new Date().toISOString(), publicado_por: 'local',
        registros_nuevos: nuevos, registros_duplicados: propios.length - nuevos, registros_reemplazados: reemp,
      });
      await finTx(tx);
      return { nuevos, duplicados: propios.length - nuevos, reemplazados: reemp };
    },

    async revertir(idCarga) {
      exigirGestion();
      const d = await db();
      const cargas = await todos('cargas');
      const c = cargas.find((x) => x.id === idCarga);
      if (!c) throw new Error('La carga no existe');
      if (c.estado !== 'publicada') throw new Error('Solo se puede revertir una carga publicada');
      const estadoCarga = new Map(cargas.map((x) => [x.id, x]));
      estadoCarga.set(c.id, { ...c, estado: 'revertida' });
      const regs = await todos('registros');
      const cambios = [];
      let retirados = 0;
      const clavesCarga = new Set();
      for (const r of regs) {
        if (r.carga_id === c.id) {
          clavesCarga.add(`${r.tipo}\u0001${r.clave}`);
          if (r.vigente) { r.vigente = false; cambios.push(r); retirados++; }
        }
      }
      const activas = new Set(regs.filter((r) => r.vigente).map((r) => `${r.tipo}\u0001${r.clave}`));
      // Candidatos: lo sustituido por esta carga y duplicados de otras cargas publicadas.
      const candidatos = new Map();
      for (const r of regs) {
        const k = `${r.tipo}\u0001${r.clave}`;
        const kc = estadoCarga.get(r.carga_id);
        if (r.carga_id === c.id || r.vigente || !kc || kc.estado !== 'publicada') continue;
        if (r.reemplazado_por === c.id || (r.reemplazado_por === null && clavesCarga.has(k))) {
          const actual = candidatos.get(k);
          if (!actual || (kc.publicado_en || '') > (estadoCarga.get(actual.carga_id).publicado_en || '')) candidatos.set(k, r);
        }
      }
      let restaurados = 0;
      for (const [k, r] of candidatos) {
        if (activas.has(k)) continue;
        r.vigente = true; r.reemplazado_por = null; cambios.push(r); activas.add(k); restaurados++;
      }
      const tx = d.transaction(['cargas', 'registros'], 'readwrite');
      const sr = tx.objectStore('registros');
      cambios.forEach((r) => sr.put(r));
      tx.objectStore('cargas').put({ ...c, estado: 'revertida', revertido_en: new Date().toISOString(), revertido_por: 'local' });
      await finTx(tx);
      return { retirados, restaurados };
    },

    async descartar(idCarga, ruta) {
      exigirGestion();
      const d = await db();
      const cargas = await todos('cargas');
      const c = cargas.find((x) => x.id === idCarga);
      if (!c || c.estado !== 'borrador') throw new Error('Solo se pueden descartar cargas en borrador');
      const ids = await prom(d.transaction('registros').objectStore('registros').index('carga').getAllKeys(idCarga));
      const tx = d.transaction(['cargas', 'registros', 'archivos'], 'readwrite');
      ids.forEach((k) => tx.objectStore('registros').delete(k));
      tx.objectStore('cargas').delete(idCarga);
      if (ruta) tx.objectStore('archivos').delete(ruta);
      await finTx(tx);
    },

    async guardarConfig(clave, valor) {
      exigirGestion();
      const d = await db();
      const tx = d.transaction('config', 'readwrite');
      tx.objectStore('config').put({ clave, valor, actualizado_en: new Date().toISOString() });
      await finTx(tx);
    },

    async urlArchivo(ruta) {
      const d = await db();
      const a = await prom(d.transaction('archivos').objectStore('archivos').get(ruta));
      if (!a) throw new Error('Archivo original no encontrado');
      return URL.createObjectURL(a.datos);
    },

    async borrarTodoLocal() {
      if (bd) { bd.close(); bd = null; }
      await new Promise((res, rej) => { const r = indexedDB.deleteDatabase(NOMBRE_BD); r.onsuccess = res; r.onerror = () => rej(r.error); r.onblocked = res; });
    },
  };
}
