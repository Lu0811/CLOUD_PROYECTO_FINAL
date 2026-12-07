import { createFogMonitoringRouter } from './fogMonitoringRoutes.js'
import { FogMonitoring } from '../fog/monitoring.js'
import pool from '../config/db.js'
import { Router } from 'express'
import * as ctrl from '../controllers/apiControllers.js'
import { authMiddleware, requireAdmin, requireStaff } from '../middleware/auth.js'

const router = Router()

// ─────────────────────────────────────────────────────────────────────
// Única ruta pública (sin credenciales). Mantener esta lista al mínimo.
// ─────────────────────────────────────────────────────────────────────
router.post('/auth/login', ctrl.login)

// ─────────────────────────────────────────────────────────────────────
// Todo lo demás exige sesión de personal (Administrador o RRHH).
// La marcación de asistencia la realiza el reloj biométrico ZKTeco
// (integración pendiente); el sistema no ofrece marcación web.
// ─────────────────────────────────────────────────────────────────────
router.use(authMiddleware, requireStaff)

// Monitoring uses existing staff authentication, including temporary-password gating.
router.use('/fog/v1/monitoring', createFogMonitoringRouter({ authorize: requireAdmin, getMonitoring: () => {
  if (process.env.FOG_INGESTION_ENABLED !== 'true') throw new Error('Monitoring disabled')
  const freshnessMs = Number(process.env.FOG_HEARTBEAT_FRESHNESS_MS || 90000)
  if (!Number.isSafeInteger(freshnessMs) || freshnessMs < 1000 || freshnessMs > 3600000) throw new Error('Invalid freshness')
  return new FogMonitoring({ pool, registry: JSON.parse(process.env.FOG_INGESTION_NODE_AUTH_JSON), freshnessMs })
} }))

// Usuarios y sesión
router.get('/auth/me', ctrl.getMe)
router.put('/auth/profile', ctrl.updateProfile)

// Datos de la empresa (encabezado de boletas): todos los leen, solo el administrador los cambia
router.get('/empresa', ctrl.getCompany)
router.put('/empresa', requireAdmin, ctrl.updateCompany)
router.get('/auth/users', requireAdmin, ctrl.listUsers)
router.post('/auth/users', requireAdmin, ctrl.createUser)
router.put('/auth/users/:id', requireAdmin, ctrl.updateUser)
router.delete('/auth/users/:id', requireAdmin, ctrl.deleteUser)
router.patch('/auth/users/:id/status', requireAdmin, ctrl.setUserStatus)
router.patch('/auth/users/:id/role', requireAdmin, ctrl.setUserRole)
router.post('/auth/users/:id/reset-password', requireAdmin, ctrl.resetUserPassword)

// Dashboard y reportes
router.get('/dashboard', ctrl.getDashboard)
router.get('/resumen/:seccion', ctrl.getSectionSummary)
router.get('/reports/general', ctrl.getReports)

// Trabajadores
router.get('/dni/:dni', ctrl.lookupDni) // autocompletar con RENIEC (apiperu.dev)
router.get('/cargos', ctrl.getCargoCatalog)
router.post('/cargos', ctrl.createCargo)
router.get('/employees', ctrl.getEmployees)
router.get('/employees/:id', ctrl.getEmployeeById)
router.post('/employees', ctrl.createEmployee)
router.put('/employees/:id', ctrl.updateEmployee)
router.patch('/employees/:id/status', ctrl.updateEmployeeStatus)
router.delete('/employees/:id', requireAdmin, ctrl.deleteEmployee)
router.post('/employees/:id/salary', ctrl.updateEmployeeSalary)
router.get('/employees/:id/work-schedule', ctrl.getWorkSchedule)
router.put('/employees/:id/work-schedule', ctrl.saveWorkSchedule)
router.get('/employees/:id/rate-schedule', ctrl.getRateSchedule)
router.put('/employees/:id/rate-schedule', ctrl.saveRateSchedule)
router.get('/employees/:id/pay-frequency', ctrl.getPayFrequency)
router.post('/employees/:id/pay-frequency', ctrl.changePayFrequency)

// Reloj biométrico ZKTeco
router.get('/biometrico/estado', ctrl.getBiometricStatus)
router.post('/biometrico/sincronizar', ctrl.syncBiometric)
router.post('/biometrico/ajustar-hora', requireAdmin, ctrl.adjustBiometricTime)
router.get('/biometrico/dispositivo', requireAdmin, ctrl.getBiometricDevice)
router.post('/biometrico/buscar', requireAdmin, ctrl.findBiometricDevices)
router.post('/biometrico/vincular', requireAdmin, ctrl.linkBiometricDevice)
router.delete('/biometrico/vincular', requireAdmin, ctrl.unlinkBiometricDevice)
router.get('/biometrico/codigos-desconocidos', ctrl.getBiometricUnknownCodes)
router.get('/biometrico/observadas', ctrl.getBiometricObserved)

// Dispositivos ADMS (push cloud): relojes que se conectan solos por HTTP
router.get('/biometrico/adms/dispositivos', requireAdmin, ctrl.listAdmsDevices)
router.patch('/biometrico/adms/dispositivos/:id', requireAdmin, ctrl.toggleAdmsDevice)
router.delete('/biometrico/adms/dispositivos/:id', requireAdmin, ctrl.deleteAdmsDevice)

// Asistencia (gestión)
router.get('/attendance', ctrl.getAttendance)
router.post('/attendance', ctrl.registerAttendance)
router.get('/attendance/summary', ctrl.getAttendanceSummary)
router.get('/attendance/timesheet', ctrl.getAttendanceTimesheet)
router.get('/attendance/timesheet/:workerId', ctrl.getAttendanceTimesheet)
router.post('/attendance/bulk-import', ctrl.bulkImportAttendance)
router.patch('/attendance/:id/rate', ctrl.updateDayRate)
router.put('/attendance/:id', ctrl.updateAttendance)
router.delete('/attendance/:id', ctrl.deleteAttendance)

// Tarifas y perfiles
router.get('/rates', ctrl.getRates)
router.get('/rates/profiles', ctrl.getRateProfiles)
router.post('/rates', ctrl.createRate)

// Horarios contractuales
router.get('/schedules', ctrl.getSchedules)
router.post('/schedules', ctrl.saveSchedule)

// Horas extras
router.get('/overtime', ctrl.getOvertime)
router.post('/overtime', ctrl.registerOvertime)
router.patch('/overtime/:id/status', ctrl.updateOvertimeStatus)

// Trabajos extras
router.get('/extra-works/catalog', ctrl.getExtraWorksCatalog)
router.post('/extra-works/catalog', ctrl.createExtraWorkCatalogItem)
router.get('/extra-works', ctrl.getExtraWorks)
router.post('/extra-works', ctrl.registerExtraWork)
router.patch('/extra-works/:id/status', ctrl.updateExtraWorkStatus)

// Descuentos
router.get('/discounts/catalog', ctrl.getDiscountCatalog)
router.post('/discounts/catalog', ctrl.createDiscountCatalogItem)
router.get('/discounts', ctrl.getDiscounts)
router.post('/discounts', ctrl.registerDiscount)
router.patch('/discounts/:id/status', ctrl.updateDiscountStatus)
router.patch('/discounts/:id/amortize', ctrl.amortizeDiscount)

// Liquidación por período (semanal o mensual)
router.get('/payroll/periods', ctrl.listPayrollPeriods)
router.get('/payroll/preview', ctrl.previewPayrollPeriod)
router.post('/payroll/confirm', ctrl.confirmPayrollPeriod)
router.get('/payroll/payments', ctrl.listWorkerPayments)
router.post('/payroll/payments/:id/annul', ctrl.annulPayment)

// Pagos registrados (solo lectura) e historial
router.get('/payments', ctrl.getPayments)
router.get('/payments/history', ctrl.getPaymentHistory)
router.patch('/payments/:id/status', ctrl.updatePaymentStatus)

// Gratificaciones
router.get('/gratifications', ctrl.getGratifications)
router.get('/gratifications/worker/:workerId', ctrl.getWorkerGratification)
router.post('/gratifications/calculate', ctrl.calculateGratification)

// Calendario laboral
router.get('/calendar', ctrl.getCalendar)
router.post('/calendar', ctrl.createCalendarEvent)

// Control de tiempo
router.get('/time-control', ctrl.getTimeControl)
router.post('/time-control', ctrl.registerTimeMovement)

export default router
