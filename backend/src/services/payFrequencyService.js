import { query, withTransaction } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { addDays, FREQUENCIES, formatDmy, isIsoDate, toIso } from '../utils/payPeriods.js'

/** Vigencias de frecuencia de un trabajador, en orden cronológico. */
export async function getFrequencySegments(trabajadorId, q = query) {
  const rows = await q(
    `SELECT id, frecuencia, fecha_inicio, fecha_fin, motivo, creado_por, created_at
     FROM frecuencias_pago WHERE trabajador_id = ? ORDER BY fecha_inicio ASC, id ASC`,
    [trabajadorId]
  )
  return rows
    .map(r => ({ ...r, fecha_inicio: toIso(r.fecha_inicio), fecha_fin: toIso(r.fecha_fin) }))
    // Una vigencia reemplazada antes de empezar queda con fin < inicio: no aplica.
    .filter(r => !r.fecha_fin || r.fecha_fin >= r.fecha_inicio)
}

export function frequencyOn(segments, iso) {
  const seg = segments.find(s => s.fecha_inicio <= iso && (!s.fecha_fin || s.fecha_fin >= iso))
  return seg ? seg.frecuencia : null
}

/** Fin del último período pagado del trabajador (o null si nunca se le pagó). */
export async function lastPaidDate(trabajadorId, q = query) {
  const rows = await q(
    `SELECT MAX(periodo_fin) AS fin FROM pagos WHERE trabajador_id = ? AND estado = 'PAGADO'`,
    [trabajadorId]
  )
  return toIso(rows[0]?.fin)
}

export function validateFrequency(frecuencia, tipoPago) {
  if (!FREQUENCIES.includes(frecuencia)) {
    throw httpError(400, 'La frecuencia de pago debe ser Semanal o Mensual', 'INVALID_FREQUENCY')
  }
  if (frecuencia === 'SEMANAL' && tipoPago === 'SUELDO_FIJO') {
    throw httpError(400, 'Los trabajadores con sueldo fijo se pagan mensualmente', 'FIXED_SALARY_MONTHLY_ONLY')
  }
}

/** Registra la frecuencia inicial de un trabajador nuevo (dentro de su transacción de alta). */
export async function insertInitialFrequency(q, trabajadorId, frecuencia, fechaIngreso, usuario) {
  await q(
    `INSERT INTO frecuencias_pago (trabajador_id, frecuencia, fecha_inicio, fecha_fin, motivo, creado_por)
     VALUES (?, ?, ?, NULL, 'Frecuencia inicial', ?)`,
    [trabajadorId, frecuencia, fechaIngreso, usuario]
  )
}

/**
 * Cambia la frecuencia de pago a partir de una fecha.
 *  - La fecha debe ser posterior al último período pagado: nunca se reabren pagos.
 *  - La vigencia anterior se cierra el día previo, así no quedan días sin
 *    considerar ni períodos superpuestos.
 *  - Un cambio programado a futuro que aún no empezó se reemplaza (queda en la auditoría).
 */
export async function changeFrequency(trabajadorId, { frecuencia, fecha_inicio, motivo }, user) {
  if (!isIsoDate(fecha_inicio)) {
    throw httpError(400, 'Indica una fecha de inicio válida', 'INVALID_DATE')
  }

  return withTransaction(async q => {
    const workers = await q(
      'SELECT id, tipo_pago, fecha_ingreso, fecha_salida, estado FROM trabajadores WHERE id = ? FOR UPDATE',
      [trabajadorId]
    )
    const worker = workers[0]
    if (!worker) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
    validateFrequency(frecuencia, worker.tipo_pago)

    const ingreso = toIso(worker.fecha_ingreso)
    if (fecha_inicio < ingreso) {
      throw httpError(400, `La fecha no puede ser anterior al ingreso del trabajador (${formatDmy(ingreso)})`, 'BEFORE_HIRE_DATE')
    }
    const paidUntil = await lastPaidDate(trabajadorId, q)
    if (paidUntil && fecha_inicio <= paidUntil) {
      throw httpError(
        409,
        `Ya hay pagos confirmados hasta el ${formatDmy(paidUntil)}. El cambio debe empezar el ${formatDmy(addDays(paidUntil, 1))} o después.`,
        'PERIOD_ALREADY_PAID'
      )
    }

    const segments = await getFrequencySegments(trabajadorId, q)
    const previousDay = addDays(fecha_inicio, -1)
    const current = segments.find(s => s.fecha_inicio <= previousDay && (!s.fecha_fin || s.fecha_fin >= fecha_inicio))
    const future = segments.filter(s => s.fecha_inicio >= fecha_inicio)

    if (current?.frecuencia === frecuencia && future.length === 0) {
      throw httpError(400, `El trabajador ya tiene frecuencia ${frecuencia.toLowerCase()} en esa fecha`, 'SAME_FREQUENCY')
    }

    for (const seg of future) {
      // Se conserva la fila como historial, pero con un rango vacío para que no aplique.
      await q('UPDATE frecuencias_pago SET fecha_fin = DATE_SUB(fecha_inicio, INTERVAL 1 DAY) WHERE id = ?', [seg.id])
      await q(
        `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
         VALUES ('frecuencias_pago', ?, 'Cambio de frecuencia reemplazado', ?, 'Reemplazado antes de entrar en vigencia', ?)`,
        [seg.id, `${seg.frecuencia} desde ${formatDmy(seg.fecha_inicio)}`, user.nombre]
      )
    }
    if (current) {
      await q('UPDATE frecuencias_pago SET fecha_fin = ? WHERE id = ?', [previousDay, current.id])
    }

    // Si se reemplaza un cambio que empezaba el mismo día, se reutiliza el hueco de la clave única.
    await q('DELETE FROM frecuencias_pago WHERE trabajador_id = ? AND fecha_inicio = ? AND fecha_fin < fecha_inicio', [trabajadorId, fecha_inicio])
    const result = await q(
      `INSERT INTO frecuencias_pago (trabajador_id, frecuencia, fecha_inicio, fecha_fin, motivo, creado_por)
       VALUES (?, ?, ?, NULL, ?, ?)`,
      [trabajadorId, frecuencia, fecha_inicio, String(motivo || 'Cambio de frecuencia de pago').slice(0, 255), user.nombre]
    )
    await q(
      `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
       VALUES ('frecuencias_pago', ?, 'Cambio de frecuencia de pago', ?, ?, ?)`,
      [result.insertId, current ? current.frecuencia : '—', `${frecuencia} desde ${formatDmy(fecha_inicio)}`, user.nombre]
    )
    return getFrequencySegments(trabajadorId, q)
  })
}
