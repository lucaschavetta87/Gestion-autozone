import path from 'node:path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  output: 'standalone',

  // Fijamos la raiz del workspace en esta carpeta.
  //
  // Sin esto, Next detecta varios package-lock.json (el repositorio de git esta
  // en /home/lucas, un nivel por encima) y elige /home/lucas como raiz. Entonces
  // el dev server termina escaneando toda la carpeta home y se cuelga consumiendo
  // CPU sin llegar a compilar la pagina.
  turbopack: {
    root: path.resolve(__dirname),
  },

  // El navegador nunca debe hablar directo con la IP privada de PostgREST
  // (192.168.100.100:8012): en HTTPS eso lo bloquea el mixed-content y ademas
  // esa IP no es accesible desde afuera. Exponemos Supabase por el mismo origen
  // de la app y Next reenvia server-side al proxy interno.
  async rewrites() {
    const proxy = process.env.SUPABASE_PROXY_URL || 'http://192.168.100.100:8012';
    return [
      { source: '/rest/v1/:path*', destination: `${proxy}/rest/v1/:path*` },
      { source: '/storage/v1/:path*', destination: `${proxy}/storage/v1/:path*` },
    ];
  },
};

export default nextConfig;