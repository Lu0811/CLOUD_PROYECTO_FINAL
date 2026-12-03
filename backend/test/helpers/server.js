/** Levanta la app en un puerto efímero y ofrece un cliente HTTP mínimo. */
export async function startServer(createApp) {
  const app = createApp()
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const base = `http://127.0.0.1:${server.address().port}/api`

  async function call(method, path, { token, body, headers = {} } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const text = await res.text()
    let json
    try { json = text ? JSON.parse(text) : {} } catch { json = { raw: text } }
    return { status: res.status, body: json, headers: res.headers }
  }

  return { app, server, call, close: () => new Promise(resolve => server.close(resolve)) }
}

/** Enumera las rutas declaradas en el router principal de Express 4. */
export function listRoutes(router) {
  const routes = []
  for (const layer of router.stack) {
    if (!layer.route) continue
    for (const method of Object.keys(layer.route.methods)) {
      routes.push({ method: method.toUpperCase(), path: layer.route.path })
    }
  }
  return routes
}

export function concretePath(routePath) {
  return routePath.replace(':workerId', '1').replace(/:id\b/g, '1')
}
