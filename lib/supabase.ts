import { createClient } from '@supabase/supabase-js';

/**
 * Cliente unico de Supabase para todo el sistema de gestion.
 *
 * Lee las variables de entorno, pero trae los valores por defecto para que el
 * proyecto funcione apenas se clone el repo (sin tener que configurar nada).
 * Si preferís usar variables, copiá .env.example a .env.local.
 */
const supabaseUrl =
  // En el navegador usamos el mismo origen de la app: next.config.ts reenvia
  // /rest/v1 y /storage/v1 al proxy de Supabase. Asi no hay mixed-content ni
  // llamadas del navegador a una IP privada.
  (typeof window !== 'undefined'
    ? window.location.origin
    : process.env.SUPABASE_INTERNAL_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      'http://192.168.100.100:8012');

const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

// Fallo temprano y con un mensaje entendible en vez del error crudo de
// Supabase ("supabaseUrl is required"), que rompia el build entero.
if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Faltan las variables de Supabase. Copiá .env.example a .env.local y completá ' +
      'NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);