'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Users, UserPlus, Search, Filter, Phone, Mail, Calendar,
  WalletCards, Clock3, CheckCircle2, XCircle, ArrowRight, RefreshCw, AlertCircle,
  Trash2, UserX, UserCheck, Pencil
} from 'lucide-react'
import { employeeService, EmployeeData } from '@/services/employeeService'
import { NewEmployeeModal, EditEmployeeModal } from './ActionModals'
import { LoadingState, EmptyState } from './FeedbackStates'
import { useToast } from '@/hooks/useToast'
import { useConfirm } from './ConfirmDialog'
import { describeHourlyRate, describeSalary } from '@/services/payrollService'

interface EmployeesManagementViewProps {
  onSelectWorkerForPayroll?: (workerId: string) => void
  onSelectWorkerForAttendance?: (workerId: string) => void
  onRefreshGlobalEmployees?: () => void
}

export function EmployeesManagementView({
  onSelectWorkerForPayroll,
  onSelectWorkerForAttendance,
  onRefreshGlobalEmployees
}: EmployeesManagementViewProps) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const [employees, setEmployees] = useState<EmployeeData[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<string>('TODOS')
  const [typeFilter, setTypeFilter] = useState<string>('TODOS')
  const [isNewModalOpen, setIsNewModalOpen] = useState<boolean>(false)
  const [editingEmployee, setEditingEmployee] = useState<EmployeeData | null>(null)
  const [processingId, setProcessingId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const data = await employeeService.getAll()
      setEmployees(data)
    } catch (err) {
      console.error('Error al cargar trabajadores:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleCreatedSuccess = () => {
    loadData()
    onRefreshGlobalEmployees?.()
  }

  const handleStatusChange = async (employee: EmployeeData) => {
    const nextStatus = employee.status === 'Activo' ? 'Inactivo' : 'Activo'
    const verb = nextStatus === 'Inactivo' ? 'dar de baja' : 'reactivar'
    const ok = await confirm(nextStatus === 'Inactivo'
      ? {
          title: 'Dar de baja',
          message: <>¿Dar de baja a <strong>{employee.name}</strong>?</>,
          warning: 'Ya no podrá marcar asistencia ni entrar al sistema. Su historial se conserva y se puede reactivar después.',
          confirmText: 'Dar de baja',
          tone: 'danger'
        }
      : { title: 'Reactivar trabajador', message: <>¿Reactivar a <strong>{employee.name}</strong>?</>, confirmText: 'Reactivar' })
    if (!ok) return

    setProcessingId(String(employee.id))
    try {
      await employeeService.setStatus(String(employee.id), nextStatus)
      toast.success(nextStatus === 'Inactivo'
        ? 'Trabajador dado de baja. Ya no podrá marcar asistencia.'
        : 'Trabajador reactivado correctamente.')
      await loadData()
      onRefreshGlobalEmployees?.()
    } catch (err: any) {
      toast.error(err.message || `No fue posible ${verb} al trabajador`)
    } finally {
      setProcessingId(null)
    }
  }

  const handleDelete = async (employee: EmployeeData) => {
    const ok = await confirm({
      title: 'Eliminar trabajador',
      message: <>¿Eliminar definitivamente a <strong>{employee.name}</strong>?</>,
      warning: 'No se puede deshacer. Solo se permite si no tiene asistencias, pagos ni otro historial.',
      confirmText: 'Eliminar',
      tone: 'danger'
    })
    if (!ok) return

    setProcessingId(String(employee.id))
    try {
      await employeeService.delete(String(employee.id))
      toast.success('Trabajador eliminado definitivamente')
      await loadData()
      onRefreshGlobalEmployees?.()
    } catch (err: any) {
      toast.warning(err.message || 'No se puede eliminar. Dé de baja al trabajador para conservar su historial.')
    } finally {
      setProcessingId(null)
    }
  }

  // Filtrado reactivo en memoria
  const filteredEmployees = useMemo(() => {
    return employees.filter(emp => {
      const name = (emp.name || `${emp.nombres || ''} ${emp.apellidos || ''}`).toLowerCase()
      const dni = (emp.dni || '').toLowerCase()
      const role = (emp.role || (emp as any).cargo || '').toLowerCase()
      const q = searchQuery.toLowerCase().trim()

      const matchesSearch = !q || name.includes(q) || dni.includes(q) || role.includes(q)

      const matchesStatus =
        statusFilter === 'TODOS' ||
        (statusFilter === 'ACTIVOS' && emp.status === 'Activo') ||
        (statusFilter === 'INACTIVOS' && emp.status !== 'Activo')

      const isFijo = emp.paymentType === 'SUELDO_FIJO' || emp.modality === 'Sueldo fijo'
      const matchesType =
        typeFilter === 'TODOS' ||
        (typeFilter === 'FIJO' && isFijo) ||
        (typeFilter === 'HORAS' && !isFijo)

      return matchesSearch && matchesStatus && matchesType
    })
  }, [employees, searchQuery, statusFilter, typeFilter])

  const stats = useMemo(() => {
    const total = employees.length
    const activos = employees.filter(e => e.status === 'Activo').length
    const fijos = employees.filter(e => e.paymentType === 'SUELDO_FIJO' || e.modality === 'Sueldo fijo').length
    const porHoras = total - fijos
    return { total, activos, fijos, porHoras }
  }, [employees])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {confirmDialog}
      {/* CABECERA PRINCIPAL DE LA SECCIÓN MAESTROS */}
      <div style={{
        background: '#ffffff',
        padding: '18px 24px',
        borderRadius: 12,
        border: '1px solid #e2e8f0',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 16
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 46,
            height: 46,
            borderRadius: 12,
            background: 'linear-gradient(135deg, #102f50 0%, #1e4976 100%)',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 10px rgba(16, 47, 80, 0.25)'
          }}>
            <Users style={{ width: 24, height: 24 }} />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              SECCIÓN MAESTROS &bull; CATÁLOGO GENERAL
            </div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#0f172a' }}>
              Maestro de Personal / Trabajadores
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b' }}>
              Administre la nómina, registre nuevos ingresos y defina sueldos fijos o tarifas por hora.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={loadData}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 14px',
              borderRadius: 8,
              border: '1.5px solid #cbd5e1',
              background: '#f8fafc',
              color: '#102f50',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer'
            }}
            title="Recargar listado"
          >
            <RefreshCw style={{ width: 14, height: 14 }} />
            Actualizar
          </button>

          <button
            type="button"
            onClick={() => setIsNewModalOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 18px',
              borderRadius: 8,
              border: 'none',
              background: '#102f50',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: 13.5,
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(16, 47, 80, 0.3)'
            }}
          >
            <UserPlus style={{ width: 16, height: 16 }} />
            + Nuevo Trabajador
          </button>
        </div>
      </div>

      {/* TARJETAS RESUMEN DE LA NÓMINA */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: 14
      }}>
        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 4px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>TOTAL TRABAJADORES</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#102f50', marginTop: 4 }}>{stats.total}</div>
          <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 600, marginTop: 2 }}>{stats.activos} activos en sistema</div>
        </div>

        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 4px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>SUELDO FIJO MENSUAL</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#0369a1', marginTop: 4 }}>{stats.fijos}</div>
          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, marginTop: 2 }}>Remuneración mensual fija</div>
        </div>

        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 4px rgba(0,0,0,0.03)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>PAGO POR HORAS</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#b45309', marginTop: 4 }}>{stats.porHoras}</div>
          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, marginTop: 2 }}>Liquidación por horas efectivas</div>
        </div>
      </div>

      {/* BARRA DE FILTROS Y BÚSQUEDA */}
      <div style={{
        background: '#ffffff',
        padding: '14px 18px',
        borderRadius: 10,
        border: '1px solid #e2e8f0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12
      }}>
        {/* BUSCADOR */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: '#f8fafc',
          border: '1.5px solid #cbd5e1',
          borderRadius: 8,
          padding: '6px 12px',
          flex: '1 1 260px',
          maxWidth: 400
        }}>
          <Search style={{ width: 16, height: 16, color: '#64748b' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, DNI o cargo..."
            style={{
              width: '100%',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 13,
              fontWeight: 600,
              color: '#0f172a'
            }}
          />
        </div>

        {/* FILTROS POR CONDICIÓN Y ESTADO */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>Modalidad:</span>
            <select
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 12.5,
                fontWeight: 700,
                color: '#102f50',
                background: '#f8fafc',
                cursor: 'pointer'
              }}
            >
              <option value="TODOS">Todas las modalidades</option>
              <option value="FIJO">Sueldo Fijo</option>
              <option value="HORAS">Pago por Horas</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>Estado:</span>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 12.5,
                fontWeight: 700,
                color: '#102f50',
                background: '#f8fafc',
                cursor: 'pointer'
              }}
            >
              <option value="TODOS">Todos los estados</option>
              <option value="ACTIVOS">Solo Activos</option>
              <option value="INACTIVOS">Inactivos</option>
            </select>
          </div>
        </div>
      </div>

      {/* TABLA MAESTRA DE TRABAJADORES */}
      <div style={{
        background: '#ffffff',
        borderRadius: 12,
        border: '1px solid #e2e8f0',
        overflow: 'hidden',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)'
      }}>
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center' }}>
            <LoadingState message="Cargando catálogo maestro de trabajadores..." />
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center' }}>
            <EmptyState
              title="No se encontraron trabajadores"
              description="No hay registros que coincidan con los criterios de búsqueda seleccionados."
            />
          </div>
        ) : (
          <div className="table-wrap" style={{ margin: 0 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: '#102f50', color: '#ffffff' }}>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>TRABAJADOR</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>DNI</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>CARGO / PUESTO</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>MODALIDAD DE PAGO</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>SUELDO / TARIFA</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>TELÉFONO</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase' }}>ESTADO</th>
                  <th style={{ padding: '12px 16px', fontSize: 12, fontWeight: 800, textTransform: 'uppercase', textAlign: 'center' }}>ACCIONES DIRECTAS</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((emp, index) => {
                  const fullName = emp.name || `${emp.nombres || ''} ${emp.apellidos || ''}`.trim()
                  const isFijo = emp.paymentType === 'SUELDO_FIJO' || emp.modality === 'Sueldo fijo'
                  const rateOrSalary = isFijo
                    ? describeSalary(emp.salary, ' / mes')
                    : describeHourlyRate(emp, '/ hora')

                  return (
                    <tr
                      key={emp.id}
                      style={{
                        background: index % 2 === 0 ? '#ffffff' : '#f8fafc',
                        borderBottom: '1px solid #e2e8f0',
                        transition: 'background 0.15s ease'
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f1f5f9'}
                      onMouseLeave={e => e.currentTarget.style.background = index % 2 === 0 ? '#ffffff' : '#f8fafc'}
                    >
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{
                            width: 34,
                            height: 34,
                            borderRadius: 8,
                            background: isFijo ? '#e0f2fe' : '#fef3c7',
                            color: isFijo ? '#0369a1' : '#b45309',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: 13,
                            flexShrink: 0
                          }}>
                            {emp.initials || fullName.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>
                              {fullName}
                            </div>
                            <div style={{ fontSize: 11, color: '#64748b' }}>
                              Ingreso: {emp.joinDate || '01/01/2026'}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: '#334155' }}>
                        {emp.dni}
                      </td>

                      <td style={{ padding: '12px 16px', fontSize: 13, fontWeight: 600, color: '#1e293b' }}>
                        {emp.role || (emp as any).cargo || 'Personal'}
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '3px 9px',
                          borderRadius: 6,
                          fontSize: 11.5,
                          fontWeight: 700,
                          background: isFijo ? '#e0f2fe' : '#fef3c7',
                          color: isFijo ? '#0369a1' : '#b45309',
                          border: `1px solid ${isFijo ? '#bae6fd' : '#fde68a'}`
                        }}>
                          {isFijo ? 'Sueldo Fijo' : 'Pago por Horas'}
                        </span>
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <strong style={{ fontSize: 13, color: isFijo ? '#0284c7' : '#d97706', fontFamily: 'monospace' }}>
                          {rateOrSalary}
                        </strong>
                      </td>

                      <td style={{ padding: '12px 16px', fontSize: 12, color: '#64748b' }}>
                        {emp.phone || '—'}
                      </td>

                      <td style={{ padding: '12px 16px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 8px',
                          borderRadius: 12,
                          fontSize: 11,
                          fontWeight: 700,
                          background: emp.status === 'Activo' ? '#dcfce7' : '#f1f5f9',
                          color: emp.status === 'Activo' ? '#15803d' : '#64748b'
                        }}>
                          {emp.status === 'Activo' ? <CheckCircle2 style={{ width: 12, height: 12 }} /> : <XCircle style={{ width: 12, height: 12 }} />}
                          {emp.status || 'Activo'}
                        </span>
                      </td>

                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => setEditingEmployee(emp)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '5px 10px',
                              borderRadius: 6,
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1.5px solid #bfdbfe',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                            title="Editar datos personales del trabajador"
                          >
                            <Pencil style={{ width: 13, height: 13 }} />
                            Editar
                          </button>

                          <button
                            type="button"
                            onClick={() => onSelectWorkerForPayroll?.(String(emp.id))}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '5px 10px',
                              borderRadius: 6,
                              background: '#102f50',
                              color: '#ffffff',
                              border: 'none',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                            title="Ir directamente a la Planilla de Pagos de este trabajador"
                          >
                            <WalletCards style={{ width: 13, height: 13 }} />
                            Planilla
                          </button>

                          <button
                            type="button"
                            onClick={() => onSelectWorkerForAttendance?.(String(emp.id))}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '5px 10px',
                              borderRadius: 6,
                              background: '#f8fafc',
                              color: '#102f50',
                              border: '1.5px solid #cbd5e1',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                            title="Ver Asistencia de este trabajador"
                          >
                            <Calendar style={{ width: 13, height: 13 }} />
                            Asistencia
                          </button>

                          <button
                            type="button"
                            disabled={processingId === String(emp.id)}
                            onClick={() => handleStatusChange(emp)}
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: 4,
                              padding: '5px 10px', borderRadius: 6,
                              background: emp.status === 'Activo' ? '#fff7ed' : '#f0fdf4',
                              color: emp.status === 'Activo' ? '#c2410c' : '#15803d',
                              border: `1.5px solid ${emp.status === 'Activo' ? '#fed7aa' : '#bbf7d0'}`,
                              fontSize: 11.5, fontWeight: 700,
                              cursor: processingId === String(emp.id) ? 'wait' : 'pointer'
                            }}
                            title={emp.status === 'Activo' ? 'Dar de baja y bloquear nuevas marcaciones' : 'Reactivar trabajador'}
                          >
                            {emp.status === 'Activo' ? <UserX style={{ width: 13, height: 13 }} /> : <UserCheck style={{ width: 13, height: 13 }} />}
                            {emp.status === 'Activo' ? 'Dar de baja' : 'Reactivar'}
                          </button>

                          <button
                            type="button"
                            disabled={processingId === String(emp.id)}
                            onClick={() => handleDelete(emp)}
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: 4,
                              padding: '5px 8px', borderRadius: 6,
                              background: '#fff1f2', color: '#be123c',
                              border: '1.5px solid #fecdd3', fontSize: 11.5, fontWeight: 700,
                              cursor: processingId === String(emp.id) ? 'wait' : 'pointer'
                            }}
                            title="Eliminar solo si no tiene historial laboral"
                          >
                            <Trash2 style={{ width: 13, height: 13 }} />
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL PARA AGREGAR NUEVO TRABAJADOR */}
      <NewEmployeeModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        onSuccess={handleCreatedSuccess}
      />

      {/* MODAL PARA EDITAR TRABAJADOR (se monta de nuevo por cada trabajador) */}
      {editingEmployee && (
        <EditEmployeeModal
          key={editingEmployee.id}
          employee={editingEmployee}
          onClose={() => setEditingEmployee(null)}
          onSuccess={handleCreatedSuccess}
        />
      )}
    </div>
  )
}
