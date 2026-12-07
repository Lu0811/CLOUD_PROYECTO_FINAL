import express from 'express'
import cors from 'cors'
import pool from './config/db.js'
import { getConfig } from './config/env.js'
import apiRoutes from './routes/apiRoutes.js'
import { errorHandler } from './middleware/errorHandler.js'

export function createApp({ fogRouter = null } = {}) {
  const config = getConfig()
  const app = express()

  app.disable('x-powered-by')
  // Necesario para obtener la IP real detrás de un proxy inverso (límite de intentos).
  // En EC2, Nginx se conecta por loopback: usar TRUST_PROXY=loopback.
  if (process.env.TRUST_PROXY) {
    const val = process.env.TRUST_PROXY
    app.set('trust proxy', /^\d+$/.test(val) ? Number(val) : val)
  }

  // Only accept CloudFront's generated protocol through a configured trusted ingress.
  app.use((req, res, next) => {
    if (process.env.TRUST_CLOUDFRONT === 'true' && app.get('trust proxy fn')(req.socket.remoteAddress, 0) && req.headers['cloudfront-forwarded-proto'] === 'https') req.headers['x-forwarded-proto'] = 'https'
    next()
  })

  // Cabeceras de seguridad básicas para una API JSON.
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store'
    })
    next()
  })

  app.use(cors({
    origin(origin, callback) {
      // Peticiones sin Origin (curl, monitoreo) no son de navegador: CORS no aplica.
      if (!origin || config.corsOrigins.includes(origin.replace(/\/$/, ''))) return callback(null, true)
      return callback(null, false)
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  }))

  // Machine authentication must run before the staff JWT router and its body parser.
  if (fogRouter) app.use('/api/fog', (req, res, next) => {
    if (req.path.startsWith('/v1/monitoring/')) return next()
    return fogRouter(req, res, next)
  })

  // La importación masiva de asistencias es el cuerpo más grande que se envía.
  app.use(express.json({ limit: '2mb' }))

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  app.get('/api/ready', async (req, res) => {
    if (app.locals.draining) return res.status(503).json({ status: 'draining' })
    try {
      await pool.query({ sql: 'SELECT 1', timeout: 3000 })
      res.json({ status: 'ready' })
    } catch {
      res.status(503).json({ status: 'unavailable' })
    }
  })

  app.use('/api', apiRoutes)
  app.use(errorHandler)
  return app
}
