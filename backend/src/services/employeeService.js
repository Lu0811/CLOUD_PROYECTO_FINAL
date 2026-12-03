import { query, withTransaction } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { isIsoDate, WEEKDAYS, todayLocalIso } from '../utils/payPeriods.js'
import { frequencyOn, getFrequencySegments, insertInitialFrequency, validateFrequency } from './payFrequencyService.js'
import { getRateSchedule, insertGroups, normalizeGroups } from './rateScheduleService.js'
import { simpleCatalog } from '../utils/simpleCatalog.js'
import { insertSchedule, normalizeSchedule } from './workScheduleService.js'
import { cleanConceptName } from '../utils/conceptKey.js'

// Cargos: se eligen de la lista o se escribe uno nuevo (queda para la próxima vez).
const cargoCatalog = simpleCatalog('catalogo_cargos', 'cargo')
export const getCargoCatalog = () => cargoCatalog.list()
export const createCargo = data => cargoCatalog.create(data)

export async function getAllEmployees(filters = {}) {
  let sql = `
    SELECT 
      t.id,
      t.dni,
      t.nombres,
      t.apellidos,
      CONCAT(t.nombres, ' ', t.apellidos) AS name,
      t.telefono AS phone,
      t.direccion AS address,
      t.correo AS email,
      t.cargo AS role,
      t.fecha_ingreso AS joinDate,
      t.fecha_salida AS leaveDate,
      CASE 
        WHEN t.tipo_pago = 'SUELDO_FIJO' THEN 'Sueldo fijo'
        ELSE 'Pago por horas'
      END AS modality,
      t.tipo_pago AS paymentType,
      t.estado AS status,
      -- Sueldo vigente si es sueldo fijo
      (SELECT hs.sueldo FROM historial_sueldos hs 
       WHERE hs.trabajador_id = t.id AND hs.fecha_fin IS NULL 
       ORDER BY hs.fecha_inicio DESC LIMIT 1) AS salary,
      -- Tarifa vigente si es por horas
      (SELECT tf.tarifa_por_hora FROM tarifas tf
       WHERE tf.trabajador_id = t.id AND tf.fecha_fin IS NULL
       ORDER BY tf.fecha_inicio DESC LIMIT 1) AS rate,
      -- Rango de tarifas vigentes (pueden variar según el día de la semana)
      (SELECT MIN(tf.tarifa_por_hora) FROM tarifas tf WHERE tf.trabajador_id = t.id AND tf.fecha_fin IS NULL) AS rateMin,
      (SELECT MAX(tf.tarifa_por_hora) FROM tarifas tf WHERE tf.trabajador_id = t.id AND tf.fecha_fin IS NULL) AS rateMax,
      -- Frecuencia de pago vigente hoy
      (SELECT fp.frecuencia FROM frecuencias_pago fp
       WHERE fp.trabajador_id = t.id AND fp.fecha_inicio <= CURDATE()
         AND (fp.fecha_fin IS NULL OR fp.fecha_fin >= CURDATE())
       ORDER BY fp.fecha_inicio DESC LIMIT 1) AS payFrequency
    FROM trabajadores t
    WHERE 1=1
  `
  const params = []

  if (filters.status) {
    sql += ` AND t.estado = ?`
    params.push(filters.status)
  }

  if (filters.search) {
    sql += ` AND (t.dni LIKE ? OR t.nombres LIKE ? OR t.apellidos LIKE ? OR t.cargo LIKE ?)`
    const term = `%${filters.search}%`
    params.push(term, term, term, term)
  }

  sql += ` ORDER BY t.id ASC`

  const rows = await query(sql, params)

  return rows.map(r => {
    const initials = (r.nombres[0] || '') + (r.apellidos[0] || '')
    return {
      ...r,
      id: String(r.id),
      initials: initials.toUpperCase(),
      salary: r.salary ? Number(r.salary) : undefined,
      rate: r.rate ? Number(r.rate) : undefined,
      rateMin: r.rateMin ? Number(r.rateMin) : undefined,
      rateMax: r.rateMax ? Number(r.rateMax) : undefined,
      payFrequency: r.payFrequency || null
    }
  })
}

export async function getEmployeeById(id) {
  const workers = await query(
    `SELECT 
      t.id,
      t.dni,
      t.nombres,
      t.apellidos,
      CONCAT(t.nombres, ' ', t.apellidos) AS name,
      t.telefono AS phone,
      t.direccion AS address,
      t.correo AS email,
      t.cargo AS role,
      t.fecha_ingreso AS joinDate,
      t.fecha_salida AS leaveDate,
      CASE 
        WHEN t.tipo_pago = 'SUELDO_FIJO' THEN 'Sueldo fijo'
        ELSE 'Pago por horas'
      END AS modality,
      t.tipo_pago AS paymentType,
      t.estado AS status,
      (SELECT hs.sueldo FROM historial_sueldos hs WHERE hs.trabajador_id = t.id AND hs.fecha_fin IS NULL ORDER BY hs.fecha_inicio DESC LIMIT 1) AS currentSalary,
      (SELECT tf.tarifa_por_hora FROM tarifas tf WHERE tf.trabajador_id = t.id AND tf.fecha_fin IS NULL ORDER BY tf.fecha_inicio DESC LIMIT 1) AS currentRate
    FROM trabajadores t
    WHERE t.id = ?`,
    [id]
  )

  if (!workers || workers.length === 0) {
    throw new Error('Trabajador no encontrado')
  }

  const worker = workers[0]
  const initials = (worker.nombres[0] || '') + (worker.apellidos[0] || '')

  // Historial de sueldos
  const salaryHistory = await query(
    `SELECT id, sueldo, fecha_inicio, fecha_fin, motivo, created_at 
     FROM historial_sueldos WHERE trabajador_id = ? ORDER BY fecha_inicio DESC`,
    [id]
  )

  // Historial de tarifas
  const rateHistory = await query(
    `SELECT id, dias_aplicables, tarifa_por_hora, fecha_inicio, fecha_fin, estado, created_at 
     FROM tarifas WHERE trabajador_id = ? ORDER BY fecha_inicio DESC`,
    [id]
  )

  // Horarios contractuales
  const schedules = await query(
    `SELECT id, dia_semana, hora_entrada_esperada, hora_salida_esperada, minutos_esperados, fecha_inicio_vigencia, fecha_fin_vigencia, estado 
     FROM horarios WHERE trabajador_id = ? AND fecha_fin_vigencia IS NULL ORDER BY id ASC`,
    [id]
  )

  // Asistencias recientes
  const recentAttendance = await query(
    `SELECT id, fecha, hora_entrada, hora_salida, minutos_trabajados, observacion, estado 
     FROM asistencias WHERE trabajador_id = ? ORDER BY fecha DESC LIMIT 10`,
    [id]
  )

  // Horas extras
  const overtimeList = await query(
    `SELECT id, fecha, minutos, tarifa_aplicada, monto, estado, observacion 
     FROM horas_extras WHERE trabajador_id = ? ORDER BY fecha DESC LIMIT 10`,
    [id]
  )

  // Trabajos extras realizados
  const extraWorksList = await query(
    `SELECT r.id, r.fecha, c.nombre AS work, r.precio_aplicado, r.estado, r.observacion 
     FROM registro_trabajos_extras r
     JOIN catalogo_trabajos_extras c ON r.trabajo_id = c.id
     WHERE r.trabajador_id = ? ORDER BY r.fecha DESC LIMIT 10`,
    [id]
  )

  // Descuentos
  const discountsList = await query(
    `SELECT id, concepto, monto, fecha, observacion, estado 
     FROM descuentos WHERE trabajador_id = ? ORDER BY fecha DESC LIMIT 10`,
    [id]
  )

  // Pagos
  const paymentsList = await query(
    `SELECT id, mes, anio, horas_trabajadas_minutos, pago_base, horas_extras, trabajos_extras, descuentos, total, estado, fecha_pago 
     FROM pagos WHERE trabajador_id = ? ORDER BY anio DESC, mes DESC LIMIT 12`,
    [id]
  )

  // Movimientos de control de tiempo y balance
  const timeMovements = await query(
    `SELECT id, fecha, tipo_movimiento, minutos, saldo_resultante, descripcion, created_at 
     FROM control_tiempo WHERE trabajador_id = ? ORDER BY fecha DESC LIMIT 15`,
    [id]
  )

  // Cálculos de resumen de tiempo para el perfil
  const totalWorkedMinutes = recentAttendance.reduce((acc, a) => acc + (a.minutos_trabajados || 0), 0)
  const hoursWorked = `${Math.floor(totalWorkedMinutes / 60).toString().padStart(2, '0')}:${(totalWorkedMinutes % 60).toString().padStart(2, '0')}`

  const totalOvertimeMinutes = overtimeList.reduce((acc, o) => acc + (o.minutos || 0), 0)
  const hoursOvertime = `${Math.floor(totalOvertimeMinutes / 60).toString().padStart(2, '0')}:${(totalOvertimeMinutes % 60).toString().padStart(2, '0')}`

  const latestBalance = timeMovements.length > 0 ? timeMovements[0].saldo_resultante : 0
  const pendingFormatted = `${latestBalance >= 0 ? '+' : '-'}${Math.abs(Math.floor(latestBalance / 60)).toString().padStart(2, '0')}:${Math.abs(latestBalance % 60).toString().padStart(2, '0')}`

  // Auditoría / Historial de cambios
  const auditLogs = await query(
    `SELECT id, tipo_accion, valor_anterior, nuevo_valor, usuario, fecha 
     FROM historial_auditoria 
     WHERE (tabla_afectada = 'trabajadores' AND registro_id = ?)
        OR (tabla_afectada = 'historial_sueldos' AND registro_id IN (SELECT id FROM historial_sueldos WHERE trabajador_id = ?))
        OR (tabla_afectada = 'tarifas' AND registro_id IN (SELECT id FROM tarifas WHERE trabajador_id = ?))
     ORDER BY fecha DESC LIMIT 10`,
    [id, id, id]
  )

  const today = todayLocalIso()
  const frequencySegments = await getFrequencySegments(id)
  const rateSchedule = worker.paymentType === 'POR_HORAS' ? await getRateSchedule(id, today) : null

  return {
    ...worker,
    id: String(worker.id),
    initials: initials.toUpperCase(),
    salary: worker.currentSalary ? Number(worker.currentSalary) : undefined,
    rate: worker.currentRate ? Number(worker.currentRate) : undefined,
    payFrequency: frequencyOn(frequencySegments, today),
    payFrequencyHistory: [...frequencySegments].reverse(),
    rateSchedule,
    timeSummary: {
      expected: '176:00',
      worked: hoursWorked,
      pending: pendingFormatted,
      overtime: hoursOvertime
    },
    salaryHistory,
    rateHistory,
    schedules,
    recentAttendance,
    overtimeList,
    extraWorksList,
    discountsList,
    paymentsList,
    timeMovements,
    auditLogs
  }
}

// Datos personales editables desde "Editar trabajador". El sueldo y las tarifas
// no se editan aquí: tienen su propio flujo que conserva el historial.
const EDITABLE_FIELDS = {
  dni: 'DNI',
  nombres: 'Nombres',
  apellidos: 'Apellidos',
  cargo: 'Cargo',
  telefono: 'Teléfono',
  correo: 'Correo',
  direccion: 'Dirección'
}
const REQUIRED_FIELDS = new Set(['dni', 'nombres', 'apellidos', 'cargo'])

/**
 * Actualiza los datos personales. Solo cambia los campos enviados (null/undefined
 * = no tocar; '' borra los opcionales) y deja constancia en historial_auditoria.
 */
export async function updateEmployee(id, data = {}, currentUser = 'Admin RRHH') {
  const rows = await query(
    'SELECT id, dni, nombres, apellidos, cargo, telefono, correo, direccion FROM trabajadores WHERE id = ?',
    [id]
  )
  if (rows.length === 0) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
  const current = rows[0]

  const changes = {}
  for (const [field, label] of Object.entries(EDITABLE_FIELDS)) {
    if (data[field] === undefined || data[field] === null) continue
    const value = field === 'cargo' ? cleanConceptName(data[field]) : String(data[field]).trim()
    if (REQUIRED_FIELDS.has(field) && !value) {
      throw httpError(400, `${label} no puede quedar vacío`, 'MISSING_FIELDS')
    }
    if (String(current[field] ?? '') !== value) changes[field] = value
  }

  if (changes.dni !== undefined) {
    if (!/^\d{8}$/.test(changes.dni)) throw httpError(400, 'El DNI debe tener 8 dígitos', 'INVALID_DNI')
    const duplicate = await query('SELECT id FROM trabajadores WHERE dni = ? AND id <> ? LIMIT 1', [changes.dni, id])
    if (duplicate.length) throw httpError(409, 'Ya existe otro trabajador registrado con ese DNI', 'DNI_DUPLICATE')
  }
  if (changes.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(changes.correo)) {
    throw httpError(400, 'El correo no es válido', 'INVALID_EMAIL')
  }

  const fields = Object.keys(changes)
  if (fields.length > 0) {
    const previous = Object.fromEntries(fields.map(f => [f, current[f] ?? '']))
    await withTransaction(async q => {
      // Los nombres de columna vienen de EDITABLE_FIELDS, nunca del cliente.
      await q(
        `UPDATE trabajadores SET ${fields.map(f => `${f} = ?`).join(', ')} WHERE id = ?`,
        [...fields.map(f => changes[f]), id]
      )
      await q(
        `INSERT INTO historial_auditoria
          (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
         VALUES ('trabajadores', ?, 'Edición de datos del trabajador', ?, ?, ?)`,
        [id, JSON.stringify(previous), JSON.stringify(changes), currentUser]
      )
      if (changes.cargo) await cargoCatalog.remember(changes.cargo, q)
    })
  }

  // Compatibilidad: el estado se cambia con su propio flujo (fecha de salida, cuenta vinculada).
  if (data.estado !== undefined && data.estado !== null) {
    return await setEmployeeStatus(id, data.estado, currentUser)
  }
  return await getEmployeeById(id)
}

export async function setEmployeeStatus(id, estado, currentUser = 'Admin RRHH') {
  if (!['Activo', 'Inactivo'].includes(estado)) {
    const error = new Error('Estado de trabajador inválido')
    error.statusCode = 400
    throw error
  }

  const workers = await query('SELECT id, nombres, apellidos, estado FROM trabajadores WHERE id = ?', [id])
  if (workers.length === 0) {
    const error = new Error('Trabajador no encontrado')
    error.statusCode = 404
    throw error
  }

  const previousStatus = workers[0].estado
  await query(
    `UPDATE trabajadores
     SET estado = ?, fecha_salida = CASE WHEN ? = 'Inactivo' THEN CURDATE() ELSE NULL END
     WHERE id = ?`,
    [estado, estado, id]
  )

  // Una cuenta vinculada tampoco debe poder entrar al sistema mientras esté de baja.
  await query('UPDATE usuarios SET estado = ? WHERE trabajador_id = ?', [estado, id])
  await query(
    `INSERT INTO historial_auditoria
      (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('trabajadores', ?, ?, ?, ?, ?)`,
    [id, estado === 'Inactivo' ? 'Baja de trabajador' : 'Reactivación de trabajador', previousStatus, estado, currentUser]
  )

  return await getEmployeeById(id)
}

export async function deleteEmployee(id) {
  const workers = await query('SELECT id, nombres, apellidos FROM trabajadores WHERE id = ?', [id])
  if (workers.length === 0) {
    const error = new Error('Trabajador no encontrado')
    error.statusCode = 404
    throw error
  }

  const history = await query(
    `SELECT
      (SELECT COUNT(*) FROM asistencias WHERE trabajador_id = ?) AS asistencias,
      (SELECT COUNT(*) FROM horas_extras WHERE trabajador_id = ?) AS horas_extras,
      (SELECT COUNT(*) FROM control_tiempo WHERE trabajador_id = ?) AS control_tiempo,
      (SELECT COUNT(*) FROM registro_trabajos_extras WHERE trabajador_id = ?) AS trabajos_extras,
      (SELECT COUNT(*) FROM descuentos WHERE trabajador_id = ?) AS descuentos,
      (SELECT COUNT(*) FROM pagos WHERE trabajador_id = ?) AS pagos,
      (SELECT COUNT(*) FROM gratificaciones WHERE trabajador_id = ?) AS gratificaciones`,
    [id, id, id, id, id, id, id]
  )
  const counts = history[0]
  const totalHistory = Object.values(counts).reduce((total, value) => total + Number(value || 0), 0)

  if (totalHistory > 0) {
    const error = new Error('No se puede eliminar porque el trabajador tiene historial laboral. Debe darle de baja para conservar sus asistencias y pagos.')
    error.statusCode = 409
    error.details = counts
    throw error
  }

  // Los usuarios del sistema son independientes de los trabajadores: solo se desvinculan,
  // nunca pierden el acceso (podría ser la cuenta de la dueña o de RRHH).
  await query('UPDATE usuarios SET trabajador_id = NULL WHERE trabajador_id = ?', [id])
  await query("DELETE FROM historial_auditoria WHERE tabla_afectada = 'trabajadores' AND registro_id = ?", [id])
  await query('DELETE FROM frecuencias_pago WHERE trabajador_id = ?', [id])
  await query('DELETE FROM trabajadores WHERE id = ?', [id])
  return { id: String(id), deleted: true }
}

// Actualizar sueldo preservando historial (REQUISITO FUNDAMENTAL: NO sobreescribir)
export async function updateEmployeeSalary(id, { sueldo, fecha_inicio, motivo }, currentUser = 'Admin RRHH') {
  const startDate = fecha_inicio || todayLocalIso()

  // 1. Obtener sueldo actual activo
  const current = await query(
    'SELECT id, sueldo FROM historial_sueldos WHERE trabajador_id = ? AND fecha_fin IS NULL ORDER BY fecha_inicio DESC LIMIT 1',
    [id]
  )

  const oldSalary = current.length > 0 ? current[0].sueldo : '0.00'

  // 2. Cerrar el sueldo vigente anterior colocando fecha_fin (1 día antes de la nueva fecha)
  if (current.length > 0) {
    await query(
      'UPDATE historial_sueldos SET fecha_fin = DATE_SUB(?, INTERVAL 1 DAY) WHERE id = ?',
      [startDate, current[0].id]
    )
  }

  // 3. Insertar nuevo sueldo con fecha_fin = NULL
  const insertRes = await query(
    'INSERT INTO historial_sueldos (trabajador_id, sueldo, fecha_inicio, fecha_fin, motivo) VALUES (?, ?, ?, NULL, ?)',
    [id, Number(sueldo), startDate, motivo || 'Actualización de remuneración']
  )

  // 4. Registrar auditoría
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario) 
     VALUES ('historial_sueldos', ?, 'Aumento / Cambio de sueldo', ?, ?, ?)`,
    [insertRes.insertId, `S/ ${oldSalary}`, `S/ ${Number(sueldo).toFixed(2)}`, currentUser]
  )

  return await getEmployeeById(id)
}

// Actualizar tarifa por hora preservando historial (REQUISITO FUNDAMENTAL)
/**
 * Alta de trabajador con su remuneración inicial y frecuencia de pago, en una sola
 * transacción: si algo falla no queda un trabajador a medias.
 *
 * Por horas: `grupos_tarifa` = [{ dias: ['LUN', ...], tarifa }], cubriendo los 7 días.
 * Por compatibilidad, `tarifa_inicial` aplica una misma tarifa a todos los días.
 */
export async function createEmployee(data, currentUser = 'Admin RRHH') {
  const { dni, nombres, apellidos, telefono, direccion, correo, cargo, tipo_pago, sueldo_inicial, tarifa_inicial, grupos_tarifa } = data
  const fechaIngreso = data.fecha_ingreso || todayLocalIso()

  const missing = [['dni', dni], ['nombres', nombres], ['apellidos', apellidos], ['cargo', cargo]]
    .filter(([, v]) => !String(v ?? '').trim()).map(([k]) => k)
  if (missing.length) throw httpError(400, `Faltan datos obligatorios: ${missing.join(', ')}`, 'MISSING_FIELDS')
  if (!isIsoDate(fechaIngreso)) throw httpError(400, 'La fecha de ingreso no es válida', 'INVALID_DATE')

  const tipoPago = tipo_pago === 'Sueldo fijo' || tipo_pago === 'SUELDO_FIJO' ? 'SUELDO_FIJO' : 'POR_HORAS'
  const frecuencia = data.frecuencia_pago || 'MENSUAL'
  validateFrequency(frecuencia, tipoPago)

  let sueldo = null
  let grupos = null
  // Sueldo fijo: horario fijo opcional (referencia para el saldo de tiempo del Tareo).
  const horario = tipoPago === 'SUELDO_FIJO' && Array.isArray(data.horario) ? normalizeSchedule(data.horario) : []
  if (tipoPago === 'SUELDO_FIJO') {
    sueldo = Number(sueldo_inicial)
    if (!Number.isFinite(sueldo) || sueldo <= 0) throw httpError(400, 'Indica el sueldo mensual del trabajador', 'SALARY_REQUIRED')
  } else if (Array.isArray(grupos_tarifa) && grupos_tarifa.length) {
    grupos = normalizeGroups(grupos_tarifa)
  } else {
    grupos = normalizeGroups([{ dias: [...WEEKDAYS], tarifa: Number(tarifa_inicial) }])
  }

  const workerId = await withTransaction(async q => {
    const result = await q(
      `INSERT INTO trabajadores
        (dni, nombres, apellidos, telefono, direccion, correo, cargo, fecha_ingreso, tipo_pago, estado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Activo')`,
      [String(dni).trim(), String(nombres).trim(), String(apellidos).trim(), telefono || '', direccion || '', correo || '', cleanConceptName(cargo), fechaIngreso, tipoPago]
    )
    const id = result.insertId
    await cargoCatalog.remember(cargo, q)
    if (horario.length) await insertSchedule(q, id, horario, fechaIngreso)
    if (sueldo !== null) {
      await q(
        `INSERT INTO historial_sueldos (trabajador_id, sueldo, fecha_inicio, fecha_fin, motivo)
         VALUES (?, ?, ?, NULL, 'Sueldo de contratación inicial')`,
        [id, sueldo, fechaIngreso]
      )
    } else {
      await insertGroups(q, id, grupos, fechaIngreso)
    }
    await insertInitialFrequency(q, id, frecuencia, fechaIngreso, currentUser)
    await q(
      `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
       VALUES ('trabajadores', ?, 'Alta de trabajador', '—', ?, ?)`,
      [id, `Contrato ${tipoPago}, pago ${frecuencia.toLowerCase()}, para ${nombres} ${apellidos}`, currentUser]
    )
    return id
  })

  return await getEmployeeById(workerId)
}
