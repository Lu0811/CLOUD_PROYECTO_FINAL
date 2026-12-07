import os from 'os'

// Dirección interna del backend (Express). Solo la usa este servidor, nunca el navegador.
const BACKEND_URL = (process.env.BACKEND_URL || 'http://127.0.0.1:3001').replace(/\/$/, '')

// IPv4 de esta PC (WiFi, cable, VPN). Solo se usa en `npm run dev` para permitir
// abrir la app desde otros dispositivos sin escribir la IP a mano.
function localIPv4Addresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter(net => net && net.family === 'IPv4' && !net.internal)
    .map(net => net.address)
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: localIPv4Addresses(),
  devIndicators: false,
  output: process.env.NEXT_OUTPUT || undefined,
  // El servidor Next.js reenvía /api a Express (local o túnel SSM).
  // En EC2, Nginx dirige /api a Express y el servidor personalizado conserva su proxy.
  async rewrites() {
    if (process.env.DEPLOY_MODE === 'cloud') return []
    return [{ source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` }]
  },
}

export default nextConfig
