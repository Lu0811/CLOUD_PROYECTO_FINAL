import { readQueueMetrics } from './queue-metrics.js'
const metricKeys = ['events', 'pending', 'accepted', 'blocked', 'rejected']
export function validateHeartbeat(body, actor) {
  if (body?.contractVersion !== 1 || body.nodeId !== actor.nodeId || body.branchId !== actor.branchId ||
      !Array.isArray(body.deviceIds) || !body.deviceIds.length || body.deviceIds.some(id => !actor.deviceIds.includes(id))) throw new Error('INVALID_TELEMETRY')
  if (!Number.isFinite(Date.parse(body.observedAt)) || new Date(body.observedAt).toISOString() !== body.observedAt || Date.parse(body.observedAt) > Date.now() + 60000) throw new Error('INVALID_TELEMETRY')
  for (const key of metricKeys) if (!Number.isSafeInteger(body.metrics?.[key]) || body.metrics[key] < 0) throw new Error('INVALID_TELEMETRY')
  const m = body.metrics
  if (m.queueAccepted !== undefined && (!Number.isSafeInteger(m.queueAccepted) || m.queueAccepted < 0 || m.queueAccepted > m.accepted)) throw new Error('INVALID_TELEMETRY')
  if (m.pending + m.accepted !== m.events || m.blocked + m.rejected > m.pending) throw new Error('INVALID_TELEMETRY')
  if (body.agentVersion !== null && (typeof body.agentVersion !== 'string' || body.agentVersion.length > 64)) throw new Error('INVALID_TELEMETRY')
  if (body.lastSuccessfulSync !== null && (typeof body.lastSuccessfulSync !== 'string' || !Number.isFinite(Date.parse(body.lastSuccessfulSync)))) throw new Error('INVALID_TELEMETRY')
  return { lastSuccessfulSync: body.lastSuccessfulSync, contractVersion: 1, nodeId: actor.nodeId, branchId: actor.branchId, deviceIds: [...new Set(body.deviceIds)], observedAt: body.observedAt,
    agentVersion: body.agentVersion, metrics: { ...Object.fromEntries(metricKeys.map(key => [key, m[key]])), ...(m.queueAccepted === undefined ? {} : { queueAccepted:m.queueAccepted }) } }
}
export function classifyHeartbeat(snapshot, now, freshnessMs) {
  if (!snapshot) return { status: 'unknown', stale: true, ageMs: null }
  const ageMs = Math.max(0, now - Date.parse(snapshot.receivedAt))
  return { status: ageMs <= freshnessMs ? 'online' : 'unreachable', stale: ageMs > freshnessMs, ageMs }
}
export class FogMonitoring {
  constructor({ pool, registry, freshnessMs = 90000 }) { this.pool = pool; this.registry = registry; this.freshnessMs = freshnessMs }
  async heartbeat(body, actor) {
    const value = validateHeartbeat(body, actor)
    const observed = value.observedAt.slice(0, -1).replace('T', ' ')
    await this.pool.execute(`INSERT INTO fog_node_snapshots (node_id, observed_at, received_at, snapshot_json) VALUES (?, ?, UTC_TIMESTAMP(3), ?)
      ON DUPLICATE KEY UPDATE received_at=IF(VALUES(observed_at)>observed_at,VALUES(received_at),received_at),
      snapshot_json=IF(VALUES(observed_at)>observed_at,VALUES(snapshot_json),snapshot_json), observed_at=GREATEST(observed_at,VALUES(observed_at))`,
    [actor.nodeId, observed, JSON.stringify(value)])
    return { accepted: true }
  }
  async read() {
    const [rows] = await this.pool.query("SELECT node_id, DATE_FORMAT(received_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS received_at, snapshot_json FROM fog_node_snapshots")
    const now = Date.now()
    const nodes = [...new Map(this.registry.map(entry => [entry.nodeId, entry])).values()].map(entry => {
      const row = rows.find(row => row.node_id === entry.nodeId)
      const snapshot = row ? (typeof row.snapshot_json === 'string' ? JSON.parse(row.snapshot_json) : row.snapshot_json) : null
      const valid = snapshot?.branchId === entry.branchId && snapshot.deviceIds.every(id => entry.deviceIds.includes(id))
      const report = valid ? { ...snapshot, receivedAt: row.received_at } : null
      const connectivity = classifyHeartbeat(report, now, this.freshnessMs)
      const metricsAgeMs = report ? Math.max(0, now - Date.parse(report.observedAt)) : null
      return { nodeId: entry.nodeId, branchId: entry.branchId, deviceIds: entry.deviceIds, report, ...connectivity, metricsAgeMs, stale: connectivity.stale || metricsAgeMs > this.freshnessMs }
    })
    const [counts] = await this.pool.query(`SELECT COUNT(*) AS events,
      COALESCE(SUM(simulated),0) AS simulated,
      COALESCE(SUM(processing_status='pending'),0) AS processingPending,
      COALESCE(SUM(processing_status='processed'),0) AS processed,
      COALESCE(SUM(processing_status='failed'),0) AS failed,
      COALESCE(SUM(processing_status='dead_letter'),0) AS deadLetter,
      COALESCE(SUM(simulated=1 AND processing_status='processed'),0) AS syntheticProcessed,
      COALESCE(SUM(simulated=0 AND processing_status='pending'),0) AS physicalPending,
      COALESCE(SUM(simulated=0 AND processing_status='failed'),0) AS physicalFailed
      FROM fog_ingested_events`)
    try {
      const [physical] = await this.pool.query(`SELECT
        COALESCE(SUM(f.processing_status='processed'),0) AS physicalReceived,
        COALESCE(SUM(f.processing_status='processed' AND
          JSON_UNQUOTE(JSON_EXTRACT(r.result_json,'$.workerResolution'))='pending_review'),0) AS physicalPendingReview
        FROM fog_ingested_events f JOIN fog_processing_results r ON r.event_id=f.event_id
        WHERE f.simulated=0 AND r.rule_version='physical-receipt-v1'`)
      Object.assign(counts[0], physical[0])
    } catch (error) {
      // Stage 4's isolated inbox has no processing-results table yet. Keep its
      // existing counters available; do not report unavailable physical data as 0.
      if (error.code !== 'ER_NO_SUCH_TABLE') throw error
    }
    const [activity] = await this.pool.query('SELECT event_id AS eventId,node_id AS nodeId,ingested_at AS acceptedAt,simulated,processing_status AS processingStatus FROM fog_ingested_events ORDER BY ingested_at DESC LIMIT 20')
    let automation = { available:false, dlqRecorded:null, latest:null, queueDepth:null, dlqDepth:null, queueAccepted:null, businessRejected:null }
    try {
      const [rejections] = await this.pool.query("SELECT COUNT(*) AS n FROM fog_processing_results WHERE outcome='failed' AND rule_version='synthetic-cloud-v1'")
      const [failures] = await this.pool.query('SELECT COUNT(*) AS n FROM fog_dlq_failures')
      const [runs] = await this.pool.query("SELECT run_id AS runId,DATE_FORMAT(completed_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS completedAt,status,summary_json AS summary FROM fog_reconciliation_snapshot WHERE id=1")
      automation = { ...automation,available:true,businessRejected:rejections[0].n,dlqRecorded:failures[0].n,latest:runs[0]||null }
    } catch {}
    automation = { ...automation, ...await readQueueMetrics() }
    const queueReports = nodes.map(node => node.report?.metrics.queueAccepted)
    automation.queueAccepted = nodes.length > 0 && queueReports.every(Number.isSafeInteger) ? queueReports.reduce((sum,value)=>sum+value,0) : null
    const reported = Object.fromEntries(metricKeys.map(key => [key, nodes.reduce((sum, node) => sum + (node.report?.metrics[key] || 0), 0)]))
    return { nodes, summary: { freshnessMs: this.freshnessMs, registered: nodes.length, online: nodes.filter(n => n.status === 'online').length, staleOrUnavailable: nodes.filter(n => n.status !== 'online').length, staleMetricsNodes: nodes.filter(n => n.stale).length, reportedNodes: nodes.filter(n => n.report).length, reported, cloud: Object.fromEntries(Object.entries(counts[0]).map(([key,value])=>[key,Number(value)])), automation }, activity }
  }
}
