/**
 * Error con código HTTP y código de negocio estable para que el frontend
 * pueda reaccionar sin depender del texto del mensaje.
 */
export function httpError(statusCode, message, code, details) {
  const error = new Error(message)
  error.statusCode = statusCode
  if (code) error.code = code
  if (details !== undefined) error.details = details
  error.expose = true
  return error
}
