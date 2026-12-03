import { getConfig } from '../config/env.js'

const MYSQL_CLIENT_ERRORS = {
  ER_DUP_ENTRY: [409, 'El registro ya existe (dato duplicado)', 'DUPLICATE'],
  ER_NO_REFERENCED_ROW_2: [400, 'El registro relacionado no existe', 'INVALID_REFERENCE'],
  ER_ROW_IS_REFERENCED_2: [409, 'No se puede eliminar: hay registros que dependen de este', 'IN_USE'],
  WARN_DATA_TRUNCATED: [400, 'Uno de los valores enviados no es válido', 'INVALID_VALUE'],
  ER_TRUNCATED_WRONG_VALUE: [400, 'Uno de los valores enviados no es válido', 'INVALID_VALUE'],
  ER_TRUNCATED_WRONG_VALUE_FOR_FIELD: [400, 'Uno de los valores enviados no es válido', 'INVALID_VALUE'],
  ER_BAD_NULL_ERROR: [400, 'Falta un dato obligatorio', 'MISSING_VALUE'],
  ER_DATA_TOO_LONG: [400, 'Uno de los valores es demasiado largo', 'VALUE_TOO_LONG']
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err)

  // JSON mal formado o cuerpo demasiado grande (body-parser)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, code: 'INVALID_JSON', message: 'El cuerpo de la petición no es JSON válido' })
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, code: 'PAYLOAD_TOO_LARGE', message: 'La petición es demasiado grande' })
  }

  const mapped = MYSQL_CLIENT_ERRORS[err.code]
  let statusCode = err.statusCode || (mapped ? mapped[0] : 500)
  let message = err.message
  let code = err.code

  if (mapped && !err.statusCode) {
    message = mapped[1]
    code = mapped[2]
  }

  // Compatibilidad: el bloqueo de periodo pagado es un conflicto, no un error del servidor.
  if (!err.statusCode && typeof err.message === 'string' && err.message.startsWith('PERIODO_BLOQUEADO')) {
    statusCode = 409
    code = 'PERIOD_LOCKED'
  }

  const isServerError = statusCode >= 500
  if (isServerError) {
    console.error(`[Error ${req.method} ${req.originalUrl}]`, err)
  }

  // En errores internos no se devuelven mensajes de MySQL ni trazas: pueden revelar
  // estructura de la base o datos personales. El detalle queda en el log del servidor.
  // Los Error "planos" lanzados por los servicios llevan mensajes de negocio
  // redactados a propósito (p. ej. "Trabajador no encontrado"); se muestran.
  const isBusinessMessage = err.constructor === Error && !err.sqlMessage && !err.errno
  const exposeDetails = getConfig().nodeEnv === 'development'
  if (isServerError && !err.expose && !isBusinessMessage) {
    message = 'Error interno del servidor'
    code = 'INTERNAL_ERROR'
  }

  res.status(statusCode).json({
    success: false,
    code: typeof code === 'string' ? code : undefined,
    message: message || 'Error interno del servidor',
    details: err.expose ? err.details : undefined,
    stack: exposeDetails && isServerError ? err.stack : undefined
  })
}
