'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { AlertTriangle, Plus, User, CalendarDays, RefreshCw, CheckCircle, ArrowRight, DollarSign, X } from 'lucide-react'
import { discountService, DiscountItem } from '@/services/discountService'
import { UnifiedViewHeader } from './UnifiedViewHeader'
import { ConceptCombobox, conceptKey, type CatalogItem } from './ConceptCombobox'
import { PrefillBanner } from './PrefillBanner'
import type { FormPrefill } from '@/utils/formPrefill'
import { LoadingState, EmptyState, ErrorState } from './FeedbackStates'
import { useToast } from './Toast'

interface DiscountsViewProps {
  workerId: string
  employees?: any[]
  onSelectWorker?: (id: string) => void
  onSuccess?: () => void
  /** Datos sugeridos para llenar el formulario (no se guardan solos). */
  prefill?: FormPrefill | null
  onPrefillUsed?: () => void
  onBack?: () => void
}


export function DiscountsView({
  workerId,
  employees = [],
  onSelectWorker,
  onSuccess,
  prefill,
  onPrefillUsed,
  onBack
}: DiscountsViewProps) {
  const toast = useToast()
  const [selectedWorkerId, setSelectedWorkerId] = useState(workerId)
  const [discounts, setDiscounts] = useState<DiscountItem[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  // Estado del formulario para registrar nuevo descuento
  // Concepto: se elige del catálogo o se escribe uno nuevo (queda para la próxima vez).
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [conceptId, setConceptId] = useState<string>('')
  const concept = catalog.find(c => String(c.id) === conceptId)?.nombre || ''
  const [amount, setAmount] = useState<number>(100)
  // Por defecto la fecha de hoy (según esta PC); la persona puede cambiarla.
  const [discountDate, setDiscountDate] = useState<string>(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  const [observation, setObservation] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [formMsg, setFormMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Estado de amortización parcial
  const [amortizeModal, setAmortizeModal] = useState<{ id: string; concept: string; balance: number } | null>(null)
  const [amortizeAmount, setAmortizeAmount] = useState<number>(0)
  const [amortizing, setAmortizing] = useState<boolean>(false)

  useEffect(() => {
    if (workerId) {
      setSelectedWorkerId(workerId)
    }
  }, [workerId])

  const loadDiscounts = useCallback(async () => {
    if (!selectedWorkerId) return
    setLoading(true)
    setError(null)
    try {
      const data = await discountService.getAll({
        trabajador_id: selectedWorkerId
      })
      setDiscounts(data)
    } catch (err: any) {
      setError(err.message || 'Error al cargar descuentos')
    } finally {
      setLoading(false)
    }
  }, [selectedWorkerId])

  useEffect(() => {
    loadDiscounts()
  }, [loadDiscounts])

  const handleWorkerChange = (newId: string) => {
    setSelectedWorkerId(newId)
    onSelectWorker?.(newId)
  }

  useEffect(() => {
    discountService.getCatalog()
      .then(items => {
        setCatalog(items)
        const first = items.find(c => c.nombre === 'Adelanto de sueldo') || items[0]
        if (first) setConceptId(prev => prev || String(first.id))
      })
      .catch(err => console.warn('No se pudo cargar los conceptos de descuento:', err))
  }, [])

  // Datos sugeridos desde otra pantalla (p. ej. Liquidación de Pago): llenan el formulario, no guardan.
  const [prefillNote, setPrefillNote] = useState<string | null>(null)
  useEffect(() => {
    if (!prefill || !catalog.length) return
    let cancelled = false
    ;(async () => {
      let item = catalog.find(c => conceptKey(c.nombre) === conceptKey(prefill.concepto))
      if (!item) {
        try {
          item = await discountService.createCatalogItem(prefill.concepto)
          setCatalog(prev => [...prev, item!].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
        } catch (err: any) {
          item = err?.details?.id ? { id: err.details.id, nombre: err.details.nombre } : undefined
        }
      }
      if (cancelled) return
      if (item) setConceptId(String(item.id))
      setAmount(prefill.monto)
      setDiscountDate(prefill.fecha)
      setObservation(prefill.observacion)
      setPrefillNote(prefill.motivo)
      onPrefillUsed?.()
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, catalog.length])

  const handleConceptCreate = async (nombre: string): Promise<CatalogItem> => {
    const item = await discountService.createCatalogItem(nombre)
    setCatalog(prev => [...prev, item].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
    return item
  }

  const handleRegisterDiscount = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!concept) {
      setFormMsg({ type: 'error', text: 'Elige o escribe el concepto del descuento.' })
      return
    }
    setSubmitting(true)
    setFormMsg(null)
    try {
      await discountService.register({
        trabajador_id: selectedWorkerId,
        concepto: concept,
        monto: amount,
        fecha: discountDate,
        observacion: observation
      })
      setFormMsg({ type: 'success', text: '¡Descuento registrado correctamente!' })
      setPrefillNote(null)
      setObservation('')
      await loadDiscounts()
      onSuccess?.()
    } catch (err: any) {
      setFormMsg({ type: 'error', text: err.message || 'Error al registrar descuento' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleAmortizeSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!amortizeModal) return
    setAmortizing(true)
    try {
      await discountService.amortize(amortizeModal.id, amortizeAmount)
      setAmortizeModal(null)
      await loadDiscounts()
      onSuccess?.()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo registrar el pago del descuento')
    } finally {
      setAmortizing(false)
    }
  }

  const selectedEmployee = useMemo(() => {
    return employees.find(e => String(e.id) === String(selectedWorkerId))
  }, [employees, selectedWorkerId])

  // Cómputo de totales: Monto total, Amortizado, Saldo pendiente arrastrado
  const summary = useMemo(() => {
    let totalMonto = 0
    let totalAmortizado = 0
    let totalSaldo = 0

    discounts.forEach(d => {
      totalMonto += d.rawAmount || 0
      totalAmortizado += d.rawAmortized || 0
      totalSaldo += d.rawPendingBalance !== undefined ? d.rawPendingBalance : (d.rawAmount || 0)
    })

    return { totalMonto, totalAmortizado, totalSaldo }
  }, [discounts])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* BARRA SUPERIOR UNIFICADA DE SELECTOR DE TRABAJADOR */}
      <UnifiedViewHeader
        employees={employees}
        selectedWorkerId={selectedWorkerId}
        onSelectWorker={handleWorkerChange}
      >
        <button
          onClick={loadDiscounts}
          className="outline-btn btn-sm"
          title="Recargar descuentos"
          style={{ padding: '8px 12px', borderRadius: 8 }}
        >
          <RefreshCw style={{ width: 14, height: 14 }} />
        </button>
      </UnifiedViewHeader>

      {/* SECCIÓN 1: FORMULARIO DIRECTO PARA REGISTRAR DESCUENTO O ADELANTO */}
      <div style={{
        background: '#ffffff',
        padding: '18px 22px',
        borderRadius: 10,
        boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
        border: '1.5px solid #cbd5e1'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <AlertTriangle style={{ width: 18, height: 18, color: '#c0392b' }} />
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--navy)' }}>
            Registrar Descuento o Adelanto para {selectedEmployee ? `${selectedEmployee.nombres} ${selectedEmployee.apellidos}` : 'Trabajador'}
          </h3>
        </div>

        {prefillNote && <PrefillBanner motivo={prefillNote} onBack={onBack} />}

        {formMsg && (
          <div style={{
            padding: '8px 12px',
            borderRadius: 6,
            marginBottom: 12,
            fontSize: 12.5,
            fontWeight: 700,
            background: formMsg.type === 'success' ? '#dcfce7' : '#fee2e2',
            color: formMsg.type === 'success' ? '#166534' : '#991b1b'
          }}>
            {formMsg.text}
          </div>
        )}

        <form onSubmit={handleRegisterDiscount} style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          alignItems: 'flex-end'
        }}>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Concepto / Motivo:
            </label>
            <ConceptCombobox
              catalog={catalog}
              selectedId={conceptId}
              onSelect={item => setConceptId(String(item.id))}
              onCreate={handleConceptCreate}
              placeholder="Elige o escribe el motivo…"
            />
          </div>

          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Monto a Descontar (S/.):
            </label>
            <input
              type="number"
              step="0.01"
              value={amount}
              onChange={e => setAmount(Number(e.target.value))}
              required
              min="1"
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 13,
                fontWeight: 700,
                color: '#c0392b'
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Fecha:
            </label>
            <input
              type="date"
              value={discountDate}
              onChange={e => setDiscountDate(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 13,
                fontWeight: 600
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Observación / Detalle:
            </label>
            <input
              type="text"
              placeholder="Ej: Autorizado por administración"
              value={observation}
              onChange={e => setObservation(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 13
              }}
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={submitting}
              className="primary-btn"
              style={{
                width: '100%',
                background: '#c0392b',
                padding: '8px 14px',
                fontSize: 13,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6
              }}
            >
              <Plus style={{ width: 15, height: 15 }} />
              {submitting ? 'Registrando...' : 'Registrar Descuento'}
            </button>
          </div>
        </form>
      </div>

      {/* KPIS RESUMEN DEUDA Y ARRASTRE */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 12
      }}>
        <div className="timesheet-kpi-card accent-navy">
          <span>Deuda Total Acumulada</span>
          <strong style={{ fontSize: 22 }}>
            S/ {summary.totalMonto.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
          <small>{discounts.length} descuentos / adelantos registrados</small>
        </div>
        <div className="timesheet-kpi-card accent-mint">
          <span>Total Ya Pagado / Amortizado</span>
          <strong style={{ fontSize: 22, color: '#166534' }}>
            S/ {summary.totalAmortizado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
          <small>Saldado en planillas anteriores</small>
        </div>
        <div className="timesheet-kpi-card accent-red">
          <span>Saldo Pendiente (Arrastre al Mes)</span>
          <strong style={{ fontSize: 24, color: '#c0392b' }}>
            S/ {summary.totalSaldo.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
          <small>Monto que se arrastra y puede saldarse en cuotas</small>
        </div>
      </div>

      {/* LISTA / TABLA DE DESCUENTOS Y ARRASTRE DE SALDO */}
      <div style={{
        background: '#ffffff',
        borderRadius: 10,
        boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
        border: '1px solid #e2e8f0',
        overflow: 'hidden'
      }}>
        <div style={{
          padding: '12px 18px',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <strong style={{ color: 'var(--navy)', fontSize: 13 }}>
            Historial de Descuentos y Saldo Arrastrado
          </strong>
          <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
            {discounts.length} {discounts.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {loading ? (
          <LoadingState message="Cargando historial de descuentos..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadDiscounts} />
        ) : discounts.length === 0 ? (
          <EmptyState
            title="Sin descuentos registrados"
            description="El trabajador no cuenta con deudas, adelantos ni descuentos registrados."
          />
        ) : (
          <div className="table-wrap" style={{ margin: 0 }}>
            <table>
              <thead>
                <tr style={{ background: '#102f50', color: '#ffffff' }}>
                  <th style={{ padding: '10px 14px', width: '120px' }}>FECHA</th>
                  <th style={{ padding: '10px 14px' }}>CONCEPTO / MOTIVO</th>
                  <th style={{ padding: '10px 14px', width: '120px', textAlign: 'right' }}>MONTO TOTAL</th>
                  <th style={{ padding: '10px 14px', width: '120px', textAlign: 'right' }}>AMORTIZADO</th>
                  <th style={{ padding: '10px 14px', width: '130px', textAlign: 'right' }}>SALDO RESTANTE</th>
                  <th style={{ padding: '10px 14px', width: '110px', textAlign: 'center' }}>ESTADO</th>
                  <th style={{ padding: '10px 14px', width: '120px', textAlign: 'center' }}>ACCIONES</th>
                </tr>
              </thead>
              <tbody>
                {discounts.map((d, idx) => {
                  const saldo = d.rawPendingBalance !== undefined ? d.rawPendingBalance : (d.rawAmount || 0)
                  const isPagado = saldo <= 0.01

                  return (
                    <tr key={d.id || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ fontWeight: 700, color: 'var(--navy)' }}>{d.date}</td>
                      <td>
                        <strong>{d.concept}</strong>
                        {d.observation && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{d.observation}</div>}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>
                        {d.amount}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#166534', fontWeight: 700 }}>
                        {d.amortized || 'S/ 0.00'}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: isPagado ? '#166534' : '#c0392b', fontSize: 14 }}>
                        {d.pendingBalance || d.amount}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span style={{
                          padding: '3px 8px',
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 700,
                          background: isPagado ? '#dcfce7' : '#fee2e2',
                          color: isPagado ? '#166534' : '#991b1b'
                        }}>
                          {isPagado ? 'PAGADO' : 'PENDIENTE'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {!isPagado && (
                          <button
                            onClick={() => {
                              setAmortizeModal({ id: d.id, concept: d.concept, balance: saldo })
                              setAmortizeAmount(saldo)
                            }}
                            className="outline-btn btn-sm"
                            style={{
                              padding: '4px 10px',
                              fontSize: 11,
                              fontWeight: 700,
                              borderColor: '#0284c7',
                              color: '#0284c7'
                            }}
                            title="Amortizar o cobrar cuota parcial"
                          >
                            Amortizar
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL PARA AMORTIZAR DEUDA DIRECTAMENTE */}
      {amortizeModal && (
        <div className="modal-overlay" style={{ zIndex: 9999 }}>
          <div className="modal-dialog" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--navy)' }}>
                Amortizar / Saldar Parte de Descuento
              </h3>
              <button onClick={() => setAmortizeModal(null)} className="modal-close"><X /></button>
            </div>
            <form onSubmit={handleAmortizeSubmit}>
              <div className="modal-body" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', display: 'block' }}>CONCEPTO:</span>
                  <strong style={{ fontSize: 14, color: 'var(--navy)' }}>{amortizeModal.concept}</strong>
                  <div style={{ marginTop: 6, fontSize: 12 }}>
                    Saldo Pendiente Actual: <strong style={{ color: '#c0392b' }}>S/ {amortizeModal.balance.toFixed(2)}</strong>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)', display: 'block', marginBottom: 6 }}>
                    Monto a Descontar / Pagar Ahora (S/.):
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    max={amortizeModal.balance}
                    min="0.01"
                    value={amortizeAmount}
                    onChange={e => setAmortizeAmount(Number(e.target.value))}
                    required
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1.5px solid #0284c7',
                      fontSize: 16,
                      fontWeight: 800,
                      color: 'var(--navy)'
                    }}
                  />
                  <small style={{ color: 'var(--muted)', marginTop: 4, display: 'block' }}>
                    Si amortizas menos del total, el saldo restante se arrastra automáticamente al siguiente mes.
                  </small>
                </div>
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '12px 20px', borderTop: '1px solid #e2e8f0' }}>
                <button type="button" onClick={() => setAmortizeModal(null)} className="outline-btn">
                  Cancelar
                </button>
                <button type="submit" disabled={amortizing} className="primary-btn" style={{ background: '#102f50', fontWeight: 700 }}>
                  {amortizing ? 'Aplicando...' : 'Confirmar Amortización'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
