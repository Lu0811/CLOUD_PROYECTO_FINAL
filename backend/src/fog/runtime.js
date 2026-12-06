import { createNodeAuthenticator } from './node-auth.js'
import { FogIngestionService } from './ingestion-service.js'
import { MysqlFogRepository } from './mysql-repository.js'
import { createFogRouter } from '../routes/fogRoutes.js'

export function createFogRuntime({ pool, nodeAuthJson }) {
  return createFogRouter({ service: new FogIngestionService({ repository: new MysqlFogRepository({ pool }) }),
    authenticate: createNodeAuthenticator(JSON.parse(nodeAuthJson)) })
}
