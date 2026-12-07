import { Router } from 'express'
export function createFogMonitoringRouter({ authorize, getMonitoring }) {
  const router = Router()
  router.use(authorize)
  for (const resource of ['nodes', 'summary', 'activity']) router.get('/' + resource, async (req, res) => {
    try { res.json((await getMonitoring().read())[resource]) }
    catch { res.status(503).json({ message: 'Monitoreo Fog no disponible' }) }
  })
  return router
}
