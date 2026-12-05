// Selecciona el almacenamiento según la configuración y el lugar de ejecución.
import { crearAlmacenSupabase } from './supabase.js';
import { crearAlmacenLocal } from './local.js';

export function crearAlmacen(cfg = {}) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
    if (!window.supabase?.createClient) return { error: 'No se pudo cargar la librería de conexión con el servidor. Verifique su conexión a internet.' };
    if (location.protocol !== 'https:' && !local) return { error: 'El tablero solo funciona mediante una conexión segura (HTTPS).' };
    return crearAlmacenSupabase(cfg);
  }
  if (local) return crearAlmacenLocal();
  return { error: 'Configuración pendiente: falta indicar la dirección del servidor (config.js). El tablero no mostrará información sin un servidor con autenticación.' };
}
