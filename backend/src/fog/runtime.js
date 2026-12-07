import { FogMonitoring } from './monitoring.js'
import { createNodeAuthenticator } from './node-auth.js'
import { FogIngestionService } from './ingestion-service.js'
import { MysqlFogRepository } from './mysql-repository.js'
import { createFogRouter } from '../routes/fogRoutes.js'

export function createFogRuntime({ pool, nodeAuthJson, ingestionEnabled = true }) {
  return createFogRouter({ ingestionEnabled, service: new FogIngestionService({ repository: new MysqlFogRepository({ pool }) }),
    monitoring: new FogMonitoring({ pool, registry: JSON.parse(nodeAuthJson) }), authenticate: createNodeAuthenticator(JSON.parse(nodeAuthJson)) })
}
