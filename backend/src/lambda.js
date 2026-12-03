// Punto de entrada para AWS Lambda (API Gateway HTTP o REST).
//
// La misma app Express del modo local, envuelta para serverless.
// Uso: en el template SAM/CDK apuntar el handler a "src/lambda.handler".
//
// Requisito: instalar serverless-http  →  npm i serverless-http
//   (ya listado como dependencia opcional en package.json)

import { getConfig } from './config/env.js'

let _handler

export async function handler(event, context) {
  // Reutilizar la instancia entre invocaciones en caliente.
  if (!_handler) {
    getConfig() // falla rápido si falta configuración crítica

    const { default: serverless } = await import('serverless-http')
    const { createApp } = await import('./app.js')

    const app = createApp()
    _handler = serverless(app)
  }
  return _handler(event, context)
}
