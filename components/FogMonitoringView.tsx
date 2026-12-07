'use client'
import { useEffect, useState } from 'react'
import { request } from '@/services/api'
type Metrics = Record<'events' | 'pending' | 'accepted' | 'blocked' | 'rejected', number>
type NodeReport = { nodeId: string; branchId: string; deviceIds: string[]; status: string; stale: boolean; metricsAgeMs: number | null; ageMs: number | null; report: null | { agentVersion: string | null; lastSuccessfulSync: string | null; observedAt: string; receivedAt: string; metrics: Metrics } }
type Summary = { freshnessMs: number; registered: number; online: number; staleOrUnavailable: number; staleMetricsNodes: number; reportedNodes: number; reported: Metrics; cloud: { syntheticProcessed?: number; physicalReceived?: number; physicalPendingReview?: number; physicalPending?: number; physicalFailed?: number; events: number; simulated: number; processingPending: number; processed: number; failed: number; deadLetter: number }; automation?: { available: boolean; businessRejected?: number | null; dlqRecorded: number | null; latest: null | { completedAt: string; status: string }; queueMetricsAt?: string | null; queueDepth: number | null; dlqDepth: number | null; queueAccepted: number | null } }
type Activity = { eventId: string; nodeId: string; acceptedAt: string; simulated: boolean; processingStatus: string }
const date = (value: string) => new Date(value).toLocaleString('es-PE')
export function FogMonitoringView() {
  const [data, setData] = useState<{ nodes: NodeReport[]; summary: Summary; activity: Activity[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    let controller = new AbortController()
    async function refresh() {
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 10000)
      try {
        const options = { signal: controller.signal }
        const [nodes, summary, activity] = await Promise.all([
          request<NodeReport[]>('/fog/v1/monitoring/nodes', options), request<Summary>('/fog/v1/monitoring/summary', options), request<Activity[]>('/fog/v1/monitoring/activity', options)
        ])
        if (!stopped) { setData({ nodes, summary, activity }); setError('') }
      } catch { if (!stopped) { setData(null); setError('No se pudo consultar el monitoreo Fog. Comprueba que esté habilitado y vuelve a intentar.') } }
      finally { clearTimeout(timeout); controller.abort(); if (!stopped) timer = setTimeout(refresh, 15000) }
    }
    void refresh()
    return () => { stopped = true; controller.abort(); clearTimeout(timer) }
  }, [])
  if (error) return <div className="ui-alert warn" role="alert">{error} Se reintentará automáticamente.</div>
  if (!data) return <p role="status">Cargando monitoreo Fog…</p>
  const { summary } = data
  return <section className="space-y-6">
    <p>Actualización cada 15 segundos. Los resultados sintéticos y las recepciones físicas se muestran por separado. Aceptación durable no significa asistencia ni nómina procesada.</p>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {[['Nodos registrados', summary.registered], ['Con heartbeat reciente', summary.online], ['Sin conexión confirmada / desconocidos', summary.staleOrUnavailable], ['Eventos únicos centrales', summary.cloud.events], ['Procesados (regla sintética)', summary.cloud.syntheticProcessed ?? 'No disponible'], ['Recepciones físicas confirmadas', summary.cloud.physicalReceived ?? 'No disponible'], ['Físicas pendientes de revisión laboral', summary.cloud.physicalPendingReview ?? 'No disponible'], ['Físicas pendientes de recepción central', summary.cloud.physicalPending ?? 'No disponible'], ['Físicas en estado failed', summary.cloud.physicalFailed ?? 'No disponible'], ['Eventos en estado failed', summary.cloud.failed], ['Eventos con DLQ confirmada', summary.cloud.deadLetter], ['Eventos simulados centrales', summary.cloud.simulated], ['Eventos locales reportados', summary.reported.events], ['Pendientes reportados', summary.reported.pending], ['Retenidos / rechazados reportados', summary.reported.blocked + summary.reported.rejected]].map(([label, value]) => <div key={label} className="rounded-lg border p-4"><p className="text-sm">{label}</p><strong className="text-2xl">{value}</strong></div>)}
    </div>
    <p className="ui-alert warn">Las sumas locales incluyen el último reporte de {summary.reportedNodes} nodos; {summary.staleMetricsNodes} nodos tienen métricas desactualizadas o no disponibles. Sin conexión confirmada no implica que el agente haya dejado de procesar.</p>
    {!data.nodes.length ? <p>No hay nodos Fog registrados.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><caption className="text-left">Últimos reportes por nodo · vigencia del heartbeat: {summary.freshnessMs / 1000} segundos</caption><thead><tr>{['Sede / nodo', 'Estado', 'Último heartbeat / antigüedad', 'Locales', 'Aceptados durables', 'Pendientes', 'Retenidos / rechazados'].map(label => <th className="p-3 text-left" key={label}>{label}</th>)}</tr></thead><tbody>{data.nodes.map(node => <tr key={node.nodeId} className="border-t"><td className="p-3">{node.branchId}<br/>{node.nodeId}<br/>{node.deviceIds.join(', ')}<br/>Agente: {node.report?.agentVersion ?? '—'}</td><td>{node.status === 'online' ? 'En línea' : node.status === 'unknown' ? 'Desconocido' : 'Sin conexión confirmada'}<br/>{node.stale ? 'Datos desactualizados o no disponibles' : 'Reporte reciente'}</td><td>{node.report ? <>{date(node.report.receivedAt)}<br/>{Math.floor((node.ageMs || 0) / 1000)} s al consultar<br/>Observado: {date(node.report.observedAt)} ({Math.floor((node.metricsAgeMs || 0) / 1000)} s)<br/>Última sincronización: {node.report.lastSuccessfulSync ? date(node.report.lastSuccessfulSync) : 'No registrada'}</> : 'Nunca recibido'}</td>{(['events', 'accepted', 'pending'] as const).map(key => <td key={key}>{node.report?.metrics[key] ?? '—'}</td>)}<td>{node.report ? `${node.report.metrics.blocked} / ${node.report.metrics.rejected}` : '—'}</td></tr>)}</tbody></table></div>}
    <div className="rounded-lg border p-4 space-y-2">
      <h3 className="font-semibold">Automatización serverless</h3>
      <p>Rechazos finales de la regla sintética: {summary.automation?.businessRejected ?? 'No disponible'}</p>
      <p>Fallos históricos archivados desde DLQ: {summary.automation?.dlqRecorded ?? 'No disponible'}</p>
      <p>Mensajes visibles aproximados en SQS / DLQ: {summary.automation?.queueDepth ?? 'No disponible'} / {summary.automation?.dlqDepth ?? 'No disponible'}</p>
      <p>Consulta de colas: {summary.automation?.queueMetricsAt ? date(summary.automation.queueMetricsAt) : 'No disponible / modo local'} (caché de hasta 60 s)</p>
      <p>Eventos locales con ACK durable de cola (últimos reportes): {summary.automation?.queueAccepted ?? 'No disponible en todos los nodos'}</p>
      <p>Última reconciliación: {summary.automation?.latest ? `${date(summary.automation.latest.completedAt)} · ${summary.automation.latest.status}` : 'No registrada o modo local'}</p>
      <p>Los ACK de cola son eventos locales confirmados, no un contador de publicaciones SQS. Las sumas reportadas pueden estar desactualizadas. Los mensajes de SQS no representan eventos únicos. Los fallos archivados son históricos; la profundidad de la DLQ es actual y aproximada. Los errores técnicos se reintentan y pueden no tener fila central.</p>
    </div>
    <h3 className="font-semibold">Aceptaciones centrales recientes</h3>
    <p>Procesamiento técnico central pendiente: {summary.cloud.processingPending}</p>
    {!data.activity.length ? <p>No hay actividad central registrada.</p> : <ul className="space-y-2">{data.activity.map(item => <li key={item.eventId} className="rounded border p-3 break-all">{date(item.acceptedAt)} · {item.nodeId} · {item.eventId} · {item.simulated ? 'Simulado' : 'Físico (sin cálculo laboral)'} · Procesamiento: {item.processingStatus}</li>)}</ul>}
  </section>
}
