// Parámetros públicos de conexión con Supabase.
// La "anon key" es pública por diseño: la protección la dan la autenticación y las políticas RLS
// definidas en supabase/esquema.sql. Aquí NUNCA se coloca la "service_role key" ni contraseñas.
// Mientras estos valores estén vacíos, el tablero solo funciona en modo local de prueba (localhost).
window.SF_CONFIG = {
  supabaseUrl: 'https://riztmovghdwcllqiudmm.supabase.co',
  supabaseAnonKey: 'sb_publishable_QdaXbxCAj3-PqRD3bjbWPA_4ZE0TVym',
  bucketOriginales: 'originales',
};
