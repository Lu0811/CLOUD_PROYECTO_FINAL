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
  // En modo local: rewrite /api al backend Express. En cloud (Amplify, CloudFront),
  // API Gateway maneja /api directamente; NEXT_PUBLIC_API_URL apunta al API Gateway.
  async rewrites() {
    if (process.env.DEPLOY_MODE === 'cloud') return []
    return [{ source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` }]
  },
}

export default nextConfig
