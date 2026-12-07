import * as authService from '../services/authService.js'
import * as employeeService from '../services/employeeService.js'
import * as attendanceService from '../services/attendanceService.js'
import * as rateService from '../services/rateService.js'
import * as scheduleService from '../services/scheduleService.js'
import * as overtimeService from '../services/overtimeService.js'
import * as extraWorkService from '../services/extraWorkService.js'
import * as discountService from '../services/discountService.js'
import * as workScheduleService from '../services/workScheduleService.js'
import * as userAdminService from '../services/userAdminService.js'
import * as paymentService from '../services/paymentService.js'
import * as gratificationService from '../services/gratificationService.js'
import * as calendarService from '../services/calendarService.js'
import * as timeControlService from '../services/timeControlService.js'
import * as reportService from '../services/reportService.js'
import * as dashboardService from '../services/dashboardService.js'
import * as payFrequencyService from '../services/payFrequencyService.js'
import * as rateScheduleService from '../services/rateScheduleService.js'
import * as payrollPeriodService from '../services/payrollPeriodService.js'
import * as dniService from '../services/dniService.js'
import * as biometricService from '../services/biometricService.js'
import * as admsService from '../services/admsService.js'
import * as sectionSummaryService from '../services/sectionSummaryService.js'
import * as companyService from '../services/companyService.js'
import { loginLimiter } from '../middleware/rateLimit.js'
import { httpError } from '../utils/httpError.js'

// ================= AUTH CONTROLLER =================
function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'desconocida'
}

/**
 * Ejecuta una verificación de credenciales con límite de intentos fallidos
 * por IP y por identificador (5 fallos en 15 minutos).
 */
async function withLoginLimit(req, res, identifier, action) {
  const keys = [`ip:${clientIp(req)}`, `id:${String(identifier || '').trim().toLowerCase()}`]
  const blockedKey = keys.find(key => loginLimiter.isBlocked(key))
  if (blockedKey) {
    res.set('Retry-After', String(loginLimiter.retryAfterSeconds(blockedKey)))
    throw httpError(429, 'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.', 'TOO_MANY_ATTEMPTS')
  }
  try {
    const result = await action()
    loginLimiter.reset(keys[1])
    return result
  } catch (err) {
    if (err.statusCode === 401 || err.statusCode === 403) keys.forEach(key => loginLimiter.registerFailure(key))
    throw err
  }
}

export async function login(req, res, next) {
  try {
    const { email, password, username } = req.body || {}
    const identifier = username || email
    const result = await withLoginLimit(req, res, identifier, () => authService.loginUser(identifier, password))
    res.json({ success: true, ...result })
  } catch (err) {
    next(err)
  }
}

export async function getMe(req, res, next) {
  try {
    const user = await authService.getUserById(req.user.id)
    res.json({ success: true, user })
  } catch (err) {
    next(err)
  }
}

export async function updateProfile(req, res, next) {
  try {
    const updated = await authService.updateUserProfile(req.user.id, req.body)
    res.json({ success: true, user: updated, message: 'Perfil actualizado con éxito' })
  } catch (err) {
    next(err)
  }
}


export async function listUsers(req, res, next) {
  try {
    res.json({ success: true, data: await userAdminService.listUsers() })
  } catch (err) {
    next(err)
  }
}

export async function createUser(req, res, next) {
  try {
    const newUser = await userAdminService.createUser(req.body || {})
    res.status(201).json({ success: true, message: 'Usuario creado', data: newUser })
  } catch (err) {
    next(err)
  }
}

export async function updateUser(req, res, next) {
  try {
    res.json({ success: true, message: 'Usuario actualizado', data: await userAdminService.updateUser(req.params.id, req.body || {}, req.user) })
  } catch (err) { next(err) }
}

export async function deleteUser(req, res, next) {
  try {
    res.json({ success: true, message: 'Usuario eliminado', data: await userAdminService.deleteUser(req.params.id, req.user) })
  } catch (err) { next(err) }
}

export async function setUserStatus(req, res, next) {
  try {
    res.json({ success: true, data: await userAdminService.setUserStatus(req.params.id, req.body?.estado, req.user) })
  } catch (err) { next(err) }
}

export async function setUserRole(req, res, next) {
  try {
    res.json({ success: true, data: await userAdminService.setUserRole(req.params.id, req.body?.rol, req.user) })
  } catch (err) { next(err) }
}

export async function resetUserPassword(req, res, next) {
  try {
    res.json({ success: true, message: 'Contraseña temporal generada', data: await userAdminService.resetUserPassword(req.params.id) })
  } catch (err) { next(err) }
}

// ================= EMPLOYEE CONTROLLER =================
export async function getEmployees(req, res, next) {
  try {
    const employees = await employeeService.getAllEmployees(req.query)
    res.json({ success: true, data: employees })
  } catch (err) {
    next(err)
  }
}

export async function getEmployeeById(req, res, next) {
  try {
    const employee = await employeeService.getEmployeeById(req.params.id)
    res.json({ success: true, data: employee })
  } catch (err) {
    next(err)
  }
}

export async function createEmployee(req, res, next) {
  try {
    const employee = await employeeService.createEmployee(req.body, req.user?.nombre || 'Admin RRHH')
    res.status(201).json({ success: true, message: 'Trabajador registrado correctamente', data: employee })
  } catch (err) {
    next(err)
  }
}

// ================= RESUMEN POR SECCIÓN =================
export async function getSectionSummary(req, res, next) {
  try {
    res.json({ success: true, data: await sectionSummaryService.getSectionSummary(req.params.seccion) })
  } catch (err) {
    next(err)
  }
}

// ================= RELOJ BIOMÉTRICO (ZKTeco) =================
export async function getBiometricStatus(req, res, next) {
  try {
    res.json({ success: true, data: await biometricService.getBiometricStatus() })
  } catch (err) {
    next(err)
  }
}

export async function syncBiometric(req, res, next) {
  try {
    const data = await biometricService.syncBiometric(req.user?.nombre || 'Admin RRHH')
    res.json({ success: true, message: 'Sincronización completada', data })
  } catch (err) {
    next(err)
  }
}

export async function adjustBiometricTime(req, res, next) {
  try {
    const data = await biometricService.adjustDeviceTime(req.user?.nombre || 'Admin RRHH')
    res.json({ success: true, message: 'Hora del reloj ajustada', data })
  } catch (err) {
    next(err)
  }
}

export async function getBiometricUnknownCodes(req, res, next) {
  try {
    res.json({ success: true, data: await biometricService.getUnknownCodes() })
  } catch (err) {
    next(err)
  }
}

export async function getBiometricObserved(req, res, next) {
  try {
    res.json({ success: true, data: await biometricService.getObservedPunches(req.query.limit) })
  } catch (err) {
    next(err)
  }
}

export async function lookupDni(req, res, next) {
  try {
    const data = await dniService.lookupDni(req.params.dni)
    res.json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

export async function updateEmployee(req, res, next) {
  try {
    const employee = await employeeService.updateEmployee(req.params.id, req.body, req.user?.nombre || 'Admin RRHH')
    res.json({ success: true, message: 'Información actualizada correctamente', data: employee })
  } catch (err) {
    next(err)
  }
}

export async function updateEmployeeStatus(req, res, next) {
  try {
    const employee = await employeeService.setEmployeeStatus(
      req.params.id,
      req.body.estado,
      req.user?.nombre || 'Admin RRHH'
    )
    res.json({
      success: true,
      message: req.body.estado === 'Inactivo' ? 'Trabajador dado de baja correctamente' : 'Trabajador reactivado correctamente',
      data: employee
    })
  } catch (err) {
    next(err)
  }
}

export async function deleteEmployee(req, res, next) {
  try {
    const result = await employeeService.deleteEmployee(req.params.id)
    res.json({ success: true, message: 'Trabajador eliminado definitivamente', data: result })
  } catch (err) {
    next(err)
  }
}

export async function updateEmployeeSalary(req, res, next) {
  try {
    const employee = await employeeService.updateEmployeeSalary(req.params.id, req.body, req.user?.nombre || 'Admin RRHH')
    res.json({ success: true, message: 'Sueldo actualizado sin perder historial', data: employee })
  } catch (err) {
    next(err)
  }
}

// ================= ATTENDANCE CONTROLLER =================
export async function getAttendance(req, res, next) {
  try {
    const records = await attendanceService.getAllAttendance(req.query)
    res.json({ success: true, data: records })
  } catch (err) {
    next(err)
  }
}

export async function registerAttendance(req, res, next) {
  try {
    const result = await attendanceService.registerAttendance(req.body)
    res.status(201).json({ success: true, message: 'Asistencia registrada correctamente', data: result })
  } catch (err) {
    next(err)
  }
}

export async function updateAttendance(req, res, next) {
  try {
    const data = await attendanceService.updateAttendance(req.params.id, req.body || {}, req.user)
    res.json({ success: true, message: 'Asistencia corregida', data })
  } catch (err) { next(err) }
}

export async function deleteAttendance(req, res, next) {
  try {
    const data = await attendanceService.deleteAttendance(req.params.id, req.body || {}, req.user)
    res.json({ success: true, message: 'Asistencia eliminada', data })
  } catch (err) { next(err) }
}

export async function getAttendanceSummary(req, res, next) {
  try {
    const mes = req.query.mes ? parseInt(req.query.mes, 10) : 1
    const anio = req.query.anio ? parseInt(req.query.anio, 10) : 2026
    const summary = await attendanceService.getAttendanceMonthSummary(mes, anio, req.query.trabajador_id)
    res.json({ success: true, data: summary })
  } catch (err) {
    next(err)
  }
}

export async function getAttendanceTimesheet(req, res, next) {
  try {
    const trabajador_id = req.query.trabajador_id || req.params.workerId || 3
    const mes = req.query.mes || null
    const anio = req.query.anio ? parseInt(req.query.anio, 10) : 2026
    const timesheet = await attendanceService.getAttendanceTimesheet({ trabajador_id, mes, anio })
    res.json({ success: true, data: timesheet })
  } catch (err) {
    next(err)
  }
}

export async function bulkImportAttendance(req, res, next) {
  try {
    const { records } = req.body
    const result = await attendanceService.bulkImportAttendance(records)
    res.json(result)
  } catch (err) {
    next(err)
  }
}

export async function updateDayRate(req, res, next) {
  try {
    const { id } = req.params
    const { tarifa } = req.body
    const result = await attendanceService.updateDayRate(id, tarifa)
    res.json({ success: true, message: 'Tarifa del día actualizada con éxito', data: result })
  } catch (err) {
    next(err)
  }
}


// ================= RATE CONTROLLER =================
export async function getRates(req, res, next) {
  try {
    const rates = await rateService.getAllRates()
    res.json({ success: true, data: rates })
  } catch (err) {
    next(err)
  }
}

export async function getRateProfiles(req, res, next) {
  try {
    const profiles = await rateService.getProfiles()
    res.json({ success: true, data: profiles })
  } catch (err) {
    next(err)
  }
}

export async function createRate(req, res, next) {
  try {
    const rate = await rateService.createRate(req.body)
    res.status(201).json({ success: true, message: 'Tarifa configurada exitosamente', data: rate })
  } catch (err) {
    next(err)
  }
}

// ================= SCHEDULE CONTROLLER =================
export async function getSchedules(req, res, next) {
  try {
    const schedules = await scheduleService.getAllSchedules(req.query)
    res.json({ success: true, data: schedules })
  } catch (err) {
    next(err)
  }
}

export async function saveSchedule(req, res, next) {
  try {
    const result = await scheduleService.saveSchedule(req.body)
    res.status(201).json({ success: true, message: 'Horario guardado correctamente', data: result })
  } catch (err) {
    next(err)
  }
}

// ================= OVERTIME CONTROLLER =================
export async function getOvertime(req, res, next) {
  try {
    const overtime = await overtimeService.getAllOvertime(req.query)
    res.json({ success: true, data: overtime })
  } catch (err) {
    next(err)
  }
}

export async function registerOvertime(req, res, next) {
  try {
    const result = await overtimeService.registerOvertime(req.body)
    res.status(201).json({ success: true, message: 'Hora extra calculada y registrada', data: result })
  } catch (err) {
    next(err)
  }
}

export async function updateOvertimeStatus(req, res, next) {
  try {
    const { estado } = req.body
    const result = await overtimeService.updateOvertimeStatus(req.params.id, estado)
    res.json({ success: true, message: `Hora extra actualizada a ${estado}`, data: result })
  } catch (err) {
    next(err)
  }
}

// ================= EXTRA WORK CONTROLLER =================
export async function getExtraWorksCatalog(req, res, next) {
  try {
    const catalog = await extraWorkService.getExtraWorksCatalog()
    res.json({ success: true, data: catalog })
  } catch (err) {
    next(err)
  }
}

export async function createExtraWorkCatalogItem(req, res, next) {
  try {
    const item = await extraWorkService.createCatalogItem(req.body || {})
    res.status(201).json({ success: true, message: 'Concepto agregado al catálogo', data: item })
  } catch (err) {
    next(err)
  }
}

export async function getDiscountCatalog(req, res, next) {
  try {
    res.json({ success: true, data: await discountService.getDiscountCatalog() })
  } catch (err) {
    next(err)
  }
}

export async function createDiscountCatalogItem(req, res, next) {
  try {
    const item = await discountService.createDiscountCatalogItem(req.body || {})
    res.status(201).json({ success: true, message: 'Concepto agregado al catálogo', data: item })
  } catch (err) {
    next(err)
  }
}

export async function getWorkSchedule(req, res, next) {
  try {
    res.json({ success: true, data: await workScheduleService.getWorkSchedule(req.params.id) })
  } catch (err) { next(err) }
}

export async function saveWorkSchedule(req, res, next) {
  try {
    const data = await workScheduleService.saveWorkSchedule(req.params.id, req.body || {}, req.user)
    res.json({ success: true, message: 'Horario guardado', data })
  } catch (err) { next(err) }
}

export async function getBiometricDevice(req, res, next) {
  try {
    res.json({ success: true, data: await biometricService.getDeviceInfo() })
  } catch (err) { next(err) }
}

export async function linkBiometricDevice(req, res, next) {
  try {
    res.json({ success: true, message: 'Reloj vinculado', data: await biometricService.linkDevice(req.body || {}, req.user) })
  } catch (err) { next(err) }
}

export async function unlinkBiometricDevice(req, res, next) {
  try {
    res.json({ success: true, message: 'Reloj desvinculado', data: await biometricService.unlinkDevice() })
  } catch (err) { next(err) }
}

export async function findBiometricDevices(req, res, next) {
  try {
    res.json({ success: true, data: await biometricService.findDevicesOnNetwork() })
  } catch (err) { next(err) }
}

export async function getCargoCatalog(req, res, next) {
  try {
    res.json({ success: true, data: await employeeService.getCargoCatalog() })
  } catch (err) { next(err) }
}

export async function createCargo(req, res, next) {
  try {
    const item = await employeeService.createCargo(req.body || {})
    res.status(201).json({ success: true, message: 'Cargo agregado a la lista', data: item })
  } catch (err) { next(err) }
}

export async function getExtraWorks(req, res, next) {
  try {
    const works = await extraWorkService.getAllExtraWorks(req.query)
    res.json({ success: true, data: works })
  } catch (err) {
    next(err)
  }
}

export async function registerExtraWork(req, res, next) {
  try {
    const result = await extraWorkService.registerExtraWork(req.body)
    res.status(201).json({ success: true, message: 'Trabajo extra registrado exitosamente', data: result })
  } catch (err) {
    next(err)
  }
}

export async function updateExtraWorkStatus(req, res, next) {
  try {
    const { estado } = req.body
    const result = await extraWorkService.updateExtraWorkStatus(req.params.id, estado)
    res.json({ success: true, message: 'Estado actualizado', data: result })
  } catch (err) {
    next(err)
  }
}

// ================= DISCOUNT CONTROLLER =================
export async function getDiscounts(req, res, next) {
  try {
    const discounts = await discountService.getAllDiscounts(req.query)
    res.json({ success: true, data: discounts })
  } catch (err) {
    next(err)
  }
}

export async function registerDiscount(req, res, next) {
  try {
    const result = await discountService.registerDiscount(req.body)
    res.status(201).json({ success: true, message: 'Descuento registrado correctamente', data: result })
  } catch (err) {
    next(err)
  }
}

export async function updateDiscountStatus(req, res, next) {
  try {
    const { estado } = req.body
    const result = await discountService.updateDiscountStatus(req.params.id, estado, req.user)
    res.json({ success: true, message: 'Estado del descuento actualizado', data: result })
  } catch (err) {
    next(err)
  }
}

export async function amortizeDiscount(req, res, next) {
  try {
    const { monto } = req.body
    const result = await discountService.amortizeDiscount(req.params.id, monto, req.user)
    res.json({ success: true, message: 'Amortización aplicada correctamente', data: result })
  } catch (err) {
    next(err)
  }
}

// ================= PAYMENT CONTROLLER =================
export async function getPayments(req, res, next) {
  try {
    const payments = await paymentService.getAllPayments(req.query)
    res.json({ success: true, data: payments })
  } catch (err) {
    next(err)
  }
}

export async function updatePaymentStatus(req, res, next) {
  try {
    const result = await paymentService.updatePaymentStatus(req.params.id, req.body, req.user)
    res.json({ success: true, message: 'Estado del pago actualizado', data: result })
  } catch (err) {
    next(err)
  }
}

export async function getPaymentHistory(req, res, next) {
  try {
    res.json({ success: true, data: await paymentService.getPaymentHistory(req.query) })
  } catch (err) { next(err) }
}

// ================= GRATIFICATION CONTROLLER =================
export async function getGratifications(req, res, next) {
  try {
    const gratifications = await gratificationService.getAllGratifications(req.query)
    res.json({ success: true, data: gratifications })
  } catch (err) {
    next(err)
  }
}

export async function getWorkerGratification(req, res, next) {
  try {
    const trabajador_id = req.params.workerId || req.query.trabajador_id
    const result = await gratificationService.getWorkerGratification(trabajador_id, req.query.anio, req.query.periodo)
    res.json({ success: true, data: result })
  } catch (err) {
    next(err)
  }
}

export async function calculateGratification(req, res, next) {
  try {
    const { trabajador_id, anio, periodo } = req.body
    const result = await gratificationService.calculateWorkerGratification(trabajador_id, anio, periodo)
    res.json({ success: true, message: 'Gratificación semestral calculada por el backend', data: result })
  } catch (err) {
    next(err)
  }
}


// ================= CALENDAR CONTROLLER =================
export async function getCalendar(req, res, next) {
  try {
    const events = await calendarService.getAllCalendarEvents()
    res.json({ success: true, data: events })
  } catch (err) {
    next(err)
  }
}

export async function createCalendarEvent(req, res, next) {
  try {
    const result = await calendarService.createCalendarEvent(req.body)
    res.status(201).json({ success: true, message: 'Evento guardado en calendario', data: result })
  } catch (err) {
    next(err)
  }
}

// ================= TIME CONTROL CONTROLLER =================
export async function getTimeControl(req, res, next) {
  try {
    const movements = await timeControlService.getTimeControlMovements(req.query)
    res.json({ success: true, data: movements })
  } catch (err) {
    next(err)
  }
}

export async function registerTimeMovement(req, res, next) {
  try {
    const result = await timeControlService.registerTimeMovement(req.body)
    res.status(201).json({ success: true, message: 'Movimiento de tiempo registrado', data: result })
  } catch (err) {
    next(err)
  }
}

// ================= REPORT CONTROLLER =================
export async function getReports(req, res, next) {
  try {
    const mes = req.query.mes ? parseInt(req.query.mes, 10) : 1
    const anio = req.query.anio ? parseInt(req.query.anio, 10) : 2026
    const report = await reportService.getGeneralReport(mes, anio)
    res.json({ success: true, data: report })
  } catch (err) {
    next(err)
  }
}

// ================= DASHBOARD CONTROLLER =================
export async function getDashboard(req, res, next) {
  try {
    const data = await dashboardService.getDashboardMetrics()
    res.json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

// ================= FRECUENCIA DE PAGO Y TARIFAS POR DÍA =================
export async function getPayFrequency(req, res, next) {
  try {
    res.json({ success: true, data: await payFrequencyService.getFrequencySegments(req.params.id) })
  } catch (err) { next(err) }
}

export async function changePayFrequency(req, res, next) {
  try {
    const data = await payFrequencyService.changeFrequency(req.params.id, req.body || {}, req.user)
    res.json({ success: true, message: 'Frecuencia de pago actualizada', data })
  } catch (err) { next(err) }
}

export async function getRateSchedule(req, res, next) {
  try {
    res.json({ success: true, data: await rateScheduleService.getRateSchedule(req.params.id, req.query.fecha) })
  } catch (err) { next(err) }
}

export async function saveRateSchedule(req, res, next) {
  try {
    const data = await rateScheduleService.saveRateSchedule(req.params.id, req.body || {}, req.user)
    res.json({ success: true, message: 'Tarifas por día actualizadas', data })
  } catch (err) { next(err) }
}

// ================= LIQUIDACIÓN POR PERÍODO =================
export async function listPayrollPeriods(req, res, next) {
  try {
    const { trabajador_id, anio, frecuencia } = req.query
    if (!trabajador_id) return next(httpError(400, 'Indica el trabajador', 'MISSING_WORKER'))
    res.json({ success: true, data: await payrollPeriodService.listPeriods(trabajador_id, { anio, frecuencia }) })
  } catch (err) { next(err) }
}

export async function previewPayrollPeriod(req, res, next) {
  try {
    const { trabajador_id, periodo_inicio, descuento } = req.query
    if (!trabajador_id) return next(httpError(400, 'Indica el trabajador', 'MISSING_WORKER'))
    const data = await payrollPeriodService.previewPeriod(trabajador_id, periodo_inicio, { descuentoSolicitado: descuento })
    res.json({ success: true, data })
  } catch (err) { next(err) }
}

export async function listWorkerPayments(req, res, next) {
  try {
    const trabajadorId = req.query.trabajador_id
    if (!trabajadorId) return next(httpError(400, 'Indica el trabajador', 'MISSING_WORKER'))
    res.json({ success: true, data: await payrollPeriodService.listWorkerPayments(trabajadorId) })
  } catch (err) { next(err) }
}

export async function annulPayment(req, res, next) {
  try {
    const data = await payrollPeriodService.annulPayment(req.params.id, req.body || {}, req.user)
    res.json({ success: true, message: 'Pago anulado. El período quedó libre para volver a pagarse.', data })
  } catch (err) { next(err) }
}

export async function confirmPayrollPeriod(req, res, next) {
  try {
    const { trabajador_id, periodo_inicio, ...rest } = req.body || {}
    if (!trabajador_id) return next(httpError(400, 'Indica el trabajador', 'MISSING_WORKER'))
    const data = await payrollPeriodService.confirmPeriod(trabajador_id, periodo_inicio, rest, req.user)
    res.json({ success: true, message: 'Pago confirmado y período bloqueado', data })
  } catch (err) { next(err) }
}

export async function getCompany(req, res, next) {
  try {
    res.json({ success: true, data: await companyService.getCompany() })
  } catch (err) { next(err) }
}

export async function updateCompany(req, res, next) {
  try {
    res.json({ success: true, message: 'Datos de la empresa guardados', data: await companyService.updateCompany(req.body || {}, req.user) })
  } catch (err) { next(err) }
}

// ================= ADMS (PUSH CLOUD) =================

export async function listAdmsDevices(req, res, next) {
  try {
    res.json({ success: true, data: await admsService.listAdmsDevices() })
  } catch (err) { next(err) }
}

export async function toggleAdmsDevice(req, res, next) {
  try {
    const activo = req.body?.activo
    if (typeof activo !== 'boolean') return res.status(400).json({ success: false, message: 'Se espera { activo: true/false }' })
    await admsService.toggleAdmsDevice(req.params.id, activo)
    res.json({ success: true, message: activo ? 'Dispositivo activado' : 'Dispositivo desactivado' })
  } catch (err) { next(err) }
}

export async function deleteAdmsDevice(req, res, next) {
  try {
    await admsService.deleteAdmsDevice(req.params.id)
    res.json({ success: true, message: 'Dispositivo eliminado' })
  } catch (err) { next(err) }
}
