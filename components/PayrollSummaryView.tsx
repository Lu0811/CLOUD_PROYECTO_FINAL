'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Ban, CheckCircle2, ChevronDown, ChevronRight, Lightbulb, LockKeyhole, Printer, RefreshCw } from 'lucide-react'
import {
  payrollService, formatDmy, formatMoney, FREQUENCY_LABEL,
  type PayPeriod, type PayrollPreview, type WorkerPayment
} from '@/services/payrollService'
import { ApiError } from '@/services/api'
import { LoadingState, ErrorState } from './FeedbackStates'
import { UnifiedViewHeader } from './UnifiedViewHeader'
import { PeriodPicker } from './PeriodPicker'
import { useConfirm } from './ConfirmDialog'
import type { FormPrefill } from '@/utils/formPrefill'
import { useToast } from '@/hooks/useToast'
import { printTicketHtml } from '@/utils/printTicket'
import { companyTicketHeaderHtml } from '@/services/companyService'
import { numberToWordsEs } from '@/utils/numberToWords'

interface PayrollSummaryViewProps {
  workerId: string
  employees?: any[]
  onSelectWorker?: (id: string) => void
  /** Ir a otra sección; con prefill, su formulario se llena con datos sugeridos. */
  onNavigateToSection?: (section: string, prefill?: FormPrefill) => void
}

const STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  PAGADO: { text: 'Pagado', tone: 'ok' },
  PENDIENTE: { text: 'Pendiente de pago', tone: '' },
  FUTURO: { text: 'Período futuro', tone: '' },
  BLOQUEADO: { text: 'Fechas ya pagadas', tone: 'bad' }
}

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

/** Elige el período a mostrar: el actual, o el último pendiente ya iniciado, o el último. */
function defaultPeriod(periods: PayPeriod[]): PayPeriod | undefined {
  return periods.find(p => p.actual)
    || [...periods].reverse().find(p => p.estado === 'PENDIENTE')
    || [...periods].reverse().find(p => p.estado !== 'FUTURO')
    || periods[0]
}

/** tone: base (azul), plus (suma, verde), minus (resta, rojo suave). */
function Section({ title, count, amount, open, onToggle, children, tone = 'base' }: {
  title: string; count?: string; amount: string; open: boolean; onToggle: () => void; children: React.ReactNode
  tone?: 'base' | 'plus' | 'minus'
}) {
  return (
    <div className={`ui-section pay-tone-${tone}`}>
      <button type="button" className="ui-section-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDown /> : <ChevronRight />}
        <span className="pay-dot" aria-hidden="true" />
        <span>{title}</span>
        {count && <span className="count">{count}</span>}
        <span className="amount">{amount}</span>
      </button>
      {open && <div className="ui-section-body">{children}</div>}
    </div>
  )
}

export function PayrollSummaryView({ workerId, employees = [], onSelectWorker, onNavigateToSection }: PayrollSummaryViewProps) {
  const currentYear = new Date().getFullYear()
  const [selectedWorkerId, setSelectedWorkerId] = useState(workerId)
  const [year, setYear] = useState(currentYear)
  const [periods, setPeriods] = useState<PayPeriod[]>([])
  const [periodStart, setPeriodStart] = useState<string>('')
  const [preview, setPreview] = useState<PayrollPreview | null>(null)
  const [history, setHistory] = useState<WorkerPayment[]>([])
  const [discountInput, setDiscountInput] = useState('')
  const [loadingPeriods, setLoadingPeriods] = useState(false)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [justPaid, setJustPaid] = useState(false)
  const [confirm, confirmDialog, askReason] = useConfirm()
  const toast = useToast()
  const [open, setOpen] = useState({ base: true, dias: false, overtime: false, extras: false, discounts: true })

  useEffect(() => { if (workerId) setSelectedWorkerId(workerId) }, [workerId])


  // Cada carga recibe un número; solo se aplica la respuesta de la última solicitud.
  // Así una respuesta lenta de otro trabajador nunca reemplaza a la vigente.
  const periodsRequest = useRef(0)
  const previewRequest = useRef(0)

  const loadPeriods = useCallback(async () => {
    if (!selectedWorkerId) return
    const requestId = ++periodsRequest.current
    setLoadingPeriods(true)
    setError(null)
    try {
      const [list, hist] = await Promise.all([
        payrollService.listPeriods(selectedWorkerId, year),
        payrollService.listPayments(selectedWorkerId)
      ])
      if (requestId !== periodsRequest.current) return
      setPeriods(list)
      setHistory(hist)
      setPeriodStart(prev => (list.some(p => p.inicio === prev) ? prev : defaultPeriod(list)?.inicio || ''))
      if (list.length === 0) setPreview(null)
    } catch (err: any) {
      if (requestId !== periodsRequest.current) return
      setError(err.message || 'No se pudieron cargar los períodos de pago')
    } finally {
      if (requestId === periodsRequest.current) setLoadingPeriods(false)
    }
  }, [selectedWorkerId, year])

  const loadPreview = useCallback(async () => {
    const requestId = ++previewRequest.current
    if (!selectedWorkerId || !periodStart) {
      setPreview(null)
      return
    }
    setLoadingPreview(true)
    setError(null)
    setConfirmError(null)
    try {
      const data = await payrollService.preview(selectedWorkerId, periodStart)
      if (requestId !== previewRequest.current) return
      setPreview(data)
      setDiscountInput(data.estado === 'PAGADO' ? data.descuentos.aplicado.toFixed(2) : data.descuentos.maximoAplicable.toFixed(2))
    } catch (err: any) {
      if (requestId !== previewRequest.current) return
      setPreview(null)
      setError(err.message || 'No se pudo calcular el período')
    } finally {
      if (requestId === previewRequest.current) setLoadingPreview(false)
    }
  }, [selectedWorkerId, periodStart])

  useEffect(() => { loadPeriods() }, [loadPeriods])
  useEffect(() => { setJustPaid(false); loadPreview() }, [loadPreview])

  const handleWorkerChange = useCallback((id: string) => {
    setSelectedWorkerId(id)
    setPeriodStart('')
    setPeriods([])
    setPreview(null)
    setHistory([])
    onSelectWorker?.(id)
  }, [onSelectWorker])

  // Solo se muestra un cálculo si corresponde exactamente al trabajador y período elegidos.
  const previewMatchesSelection = Boolean(
    preview && preview.trabajador.id === String(selectedWorkerId) && preview.periodo.inicio === periodStart
  )

  // Descuento elegido: validado aquí y de nuevo en el servidor al confirmar.
  const isPaid = preview?.estado === 'PAGADO'
  const maxDiscount = preview?.descuentos.maximoAplicable ?? 0
  const discountValue = Number(discountInput)
  const discountError = !isPaid && preview && (
    discountInput.trim() === '' || !Number.isFinite(discountValue) || discountValue < 0
      ? 'Ingresa un monto válido (0 o más).'
      : !/^\d+(\.\d{1,2})?$/.test(discountInput.trim())
        ? 'Usa como máximo 2 decimales.'
        : discountValue > maxDiscount
          ? `El máximo que se puede descontar en este pago es ${formatMoney(maxDiscount)}.`
          : null
  )
  const appliedDiscount = isPaid ? (preview?.descuentos.aplicado ?? 0) : (discountError ? 0 : discountValue)
  const neto = preview ? (isPaid ? preview.neto : Math.round((preview.bruto - appliedDiscount) * 100) / 100) : 0
  const saldoRestante = preview ? Math.max(0, Math.round((preview.descuentos.totalPendiente - appliedDiscount) * 100) / 100) : 0
  const canConfirm = Boolean(preview && !isPaid && preview.puedeConfirmar && !discountError && !confirming)

  const handleConfirm = async () => {
    if (!preview || !canConfirm) return
    const p = preview.periodo
    const ok = await confirm({
      title: 'Confirmar pago',
      message: <>Se registrará el pago de <strong>{preview.trabajador.nombre}</strong>.</>,
      details: [
        { label: `Período ${FREQUENCY_LABEL[p.frecuencia].toLowerCase()}`, value: `${formatDmy(p.inicio)} al ${formatDmy(p.fin)}` },
        { label: 'Total bruto', value: formatMoney(preview.bruto) },
        { label: 'Descuento', value: appliedDiscount > 0 ? `− ${formatMoney(appliedDiscount)}` : formatMoney(0) },
        { label: 'Neto a pagar', value: formatMoney(neto), strong: true }
      ],
      warning: 'Después de confirmar, este período queda bloqueado: sus asistencias, extras y descuentos ya no se podrán modificar.',
      confirmText: 'Confirmar pago'
    })
    if (!ok) return
    setConfirming(true)
    setConfirmError(null)
    try {
      const paid = await payrollService.confirm(selectedWorkerId, p.inicio, appliedDiscount, neto)
      setPreview(paid)
      setJustPaid(true)
      await loadPeriods()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo confirmar el pago'
      setConfirmError(message)
      // Si los datos cambiaron, se recalcula para mostrar el importe vigente.
      if (err instanceof ApiError && err.code === 'TOTAL_CHANGED') await loadPreview()
    } finally {
      setConfirming(false)
    }
  }

  // Anular un pago confirmado: pide motivo y queda registrado quién lo hizo.
  const handleAnnul = async (pago: { id: string; periodoInicio: string; periodoFin: string; total: number }) => {
    const motivo = await askReason({
      title: 'Anular pago',
      message: <>Se anulará el pago de <strong>{preview?.trabajador.nombre || 'este trabajador'}</strong>.</>,
      details: [
        { label: 'Período', value: `${formatDmy(pago.periodoInicio)} al ${formatDmy(pago.periodoFin)}` },
        { label: 'Monto pagado', value: formatMoney(pago.total), strong: true }
      ],
      warning: 'El pago queda registrado como ANULADO y no se puede reactivar. Las deudas que se cobraron en él vuelven a quedar pendientes, y el período se podrá pagar de nuevo.',
      reason: { label: 'Motivo de la anulación', placeholder: 'Ej.: se pagó con un monto equivocado', minLength: 5 },
      confirmText: 'Anular pago',
      tone: 'danger'
    })
    if (motivo == null) return
    try {
      await payrollService.annul(pago.id, motivo)
      toast.success('Pago anulado. El período quedó libre para volver a pagarse.')
      setJustPaid(false)
      await loadPeriods()
      await loadPreview()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo anular el pago')
    }
  }

  const handlePrint = () => {
    if (!preview) return
    const p = preview.periodo
    const t = preview.trabajador
    const rows: string[] = [
      `<tr><td>(+) Pago base (${preview.base.dias} d / ${preview.base.horas} h)</td><td style="text-align:right;">${formatMoney(preview.base.importe)}</td></tr>`
    ]
    if (preview.horasExtra.total > 0) rows.push(`<tr><td>(+) Horas extra</td><td style="text-align:right;">${formatMoney(preview.horasExtra.total)}</td></tr>`)
    if (preview.trabajosExtra.total > 0) rows.push(`<tr><td>(+) Trabajos extra</td><td style="text-align:right;">${formatMoney(preview.trabajosExtra.total)}</td></tr>`)
    rows.push(`<tr style="font-weight:bold;"><td>(=) Total bruto</td><td style="text-align:right;">${formatMoney(preview.bruto)}</td></tr>`)
    if (appliedDiscount > 0) rows.push(`<tr><td>(-) Descuentos</td><td style="text-align:right;">- ${formatMoney(appliedDiscount)}</td></tr>`)

    const html = `
      <div class="ticket-header">
        ${companyTicketHeaderHtml()}
        <div class="ticket-divider"></div>
        <div class="ticket-title">${isPaid ? 'CONSTANCIA DE PAGO' : 'PRE-LIQUIDACIÓN (NO PAGADA)'}</div>
        <div class="ticket-sub">PAGO ${escapeHtml(FREQUENCY_LABEL[p.frecuencia].toUpperCase())}</div>
        <div class="ticket-sub">DEL <strong>${formatDmy(p.inicio)}</strong> AL <strong>${formatDmy(p.fin)}</strong></div>
      </div>
      <div class="ticket-divider"></div>
      <div class="ticket-info-row"><span>TRABAJADOR:</span><strong>${escapeHtml(t.nombre.toUpperCase())}</strong></div>
      <div class="ticket-info-row"><span>DNI:</span><strong>${escapeHtml(t.dni)}</strong></div>
      <div class="ticket-info-row"><span>CARGO:</span><span>${escapeHtml((t.cargo || 'PERSONAL').toUpperCase())}</span></div>
      <div class="ticket-info-row"><span>MODALIDAD:</span><strong>${t.tipoPago === 'SUELDO_FIJO' ? 'SUELDO FIJO' : 'POR HORAS'}</strong></div>
      <div class="ticket-divider"></div>
      <table class="ticket-table"><thead><tr><th>CONCEPTO</th><th style="text-align:right;">MONTO</th></tr></thead><tbody>${rows.join('')}</tbody></table>
      <div class="ticket-total-row"><span>NETO A PAGAR:</span><span>${formatMoney(neto)}</span></div>
      <div class="ticket-words">SON: ${escapeHtml(numberToWordsEs(neto).toUpperCase())}</div>
      ${saldoRestante > 0 ? `<div class="ticket-sub" style="font-style:italic;">Saldo de deuda pendiente: ${formatMoney(saldoRestante)}</div>` : ''}
      <div class="ticket-signature-zone">
        <div class="ticket-signature-line"></div>
        <div style="font-size: 9px; font-weight: bold;">RECIBÍ CONFORME (FIRMA)</div>
        <div style="font-size: 8px; color: #555;">DNI: ${escapeHtml(t.dni)}</div>
      </div>
      <div class="ticket-footer">
        <div class="ticket-divider"></div>
        ${isPaid && preview.pago ? `Pagado el ${escapeHtml(preview.pago.fechaPago)} por ${escapeHtml(preview.pago.pagadoPor)}` : `Impreso el ${new Date().toLocaleDateString('es-PE')}`}
      </div>`
    printTicketHtml(html, `Pago_${t.nombre.replace(/\s+/g, '_')}_${p.inicio}`)
  }

  const selectedPeriod = periods.find(p => p.inicio === periodStart)
  const status = preview ? (preview.estado === 'PAGADO' ? 'PAGADO' : selectedPeriod?.estado || 'PENDIENTE') : null
  const adicionales = preview ? preview.horasExtra.total + preview.trabajosExtra.total : 0

  return (
    <div className="ui-stack">
      {confirmDialog}
      {/* BUSCADOR DE TRABAJADOR + AÑO Y PERÍODO (igual que en las demás secciones) */}
      <UnifiedViewHeader employees={employees} selectedWorkerId={selectedWorkerId} onSelectWorker={handleWorkerChange}>
        <PeriodPicker
          year={year}
          periods={periods}
          value={periodStart}
          loading={loadingPeriods && periods.length === 0}
          onYearChange={y => { setYear(y); setPeriodStart('') }}
          onChange={setPeriodStart}
        />
        <button type="button" className="outline-btn btn-sm" onClick={() => { loadPeriods(); loadPreview() }} title="Volver a calcular" aria-label="Actualizar" style={{ padding: '8px 12px', borderRadius: 8 }}>
          <RefreshCw style={{ width: 14, height: 14 }} />
        </button>
      </UnifiedViewHeader>

      {error && <ErrorState message={error} onRetry={() => { loadPeriods(); loadPreview() }} />}

      {!error && (loadingPeriods || loadingPreview) && !preview && <LoadingState message="Calculando el período…" />}

      {!error && preview && (
        <div className="ui-card" style={{ opacity: loadingPreview ? 0.6 : 1 }}>
          {/* ENCABEZADO DEL PERÍODO */}
          <div className="ui-card-head">
            <div>
              <div className="ui-subtle">Período de pago</div>
              <h2 style={{ marginTop: 4 }}>
                Del {formatDmy(preview.periodo.inicio)} al {formatDmy(preview.periodo.fin)}
              </h2>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginBottom: 6, flexWrap: 'wrap' }}>
                <span className="ui-chip" title="Cómo se calcula su remuneración">
                  Modalidad: {preview.trabajador.tipoPago === 'SUELDO_FIJO' ? 'sueldo fijo' : 'por horas'}
                </span>
                <span className="ui-chip" title="Cada cuánto se le paga">
                  Frecuencia: {preview.periodo.frecuencia === 'SEMANAL' ? 'semanal' : 'mensual'}
                </span>
                {preview.periodo.parcial && <span className="ui-chip warn">Período parcial</span>}
                {status && <span className={`ui-chip ${STATUS_LABEL[status]?.tone || ''}`}>{status === 'PAGADO' && <LockKeyhole />}{STATUS_LABEL[status]?.text}</span>}
              </div>
            </div>
          </div>

          <div className="ui-kpis">
            <div className="ui-kpi pay-tone-base"><span>Pago base</span><strong>{formatMoney(preview.base.importe)}</strong></div>
            <div className="ui-kpi pay-tone-plus"><span>{preview.horasExtra.total > 0 ? 'Trabajos y horas extra' : 'Trabajos extra'}</span><strong>{adicionales > 0 ? `+ ${formatMoney(adicionales)}` : formatMoney(0)}</strong></div>
            <div className="ui-kpi pay-tone-minus"><span>Descuentos</span><strong>{appliedDiscount > 0 ? `− ${formatMoney(appliedDiscount)}` : formatMoney(0)}</strong></div>
            <div className="ui-kpi total"><span>Neto a pagar</span><strong>{formatMoney(neto)}</strong></div>
          </div>

          {/* MENSAJES */}
          {(justPaid || isPaid || preview.errores.length > 0 || preview.advertencias.length > 0) && (
            <div className="ui-card-body ui-stack" style={{ gap: 8, borderTop: '1px solid var(--line)' }}>
              {isPaid && preview.pago && (
                <div className="ui-alert ok">
                  <CheckCircle2 />
                  <span>
                    {justPaid ? 'Pago registrado. ' : ''}Pagado el {preview.pago.fechaPago} por {preview.pago.pagadoPor}. El período está bloqueado: sus asistencias, tarifas, extras y descuentos ya no pueden modificarse.
                  </span>
                </div>
              )}
              {preview.errores.length > 0 && (
                <div className="ui-alert bad" role="alert">
                  <AlertTriangle />
                  <div>
                    <strong>No se puede confirmar este pago:</strong>
                    <ul>{preview.errores.map((e, i) => <li key={i}>{e}</li>)}</ul>
                  </div>
                </div>
              )}
              {preview.advertencias.length > 0 && (
                <div className="ui-alert warn">
                  <AlertTriangle />
                  <ul style={{ margin: 0 }}>{preview.advertencias.map((a, i) => <li key={i}>{a}</li>)}</ul>
                </div>
              )}
            </div>
          )}

          {/* SUGERENCIAS (sueldo fijo): solo referencia, no cambian el pago */}
          {!isPaid && preview.base.sugerencias && (() => {
            const s = preview.base.sugerencias
            const hm = (m: number) => `${Math.floor(Math.abs(m) / 60)}:${String(Math.abs(m) % 60).padStart(2, '0')}`
            // Fecha dentro de este período (para que se aplique en este mismo pago): hoy, o el último día del período.
            const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
            const fecha = today < preview.periodo.inicio ? preview.periodo.inicio : today > preview.periodo.fin ? preview.periodo.fin : today
            const rango = `${formatDmy(preview.periodo.inicio)} al ${formatDmy(preview.periodo.fin)}`
            const go = (section: string, prefill: FormPrefill) => onNavigateToSection?.(section, prefill)
            const tiempoDetalle = s.tiempo ? [s.tiempo.faltas ? `${s.tiempo.faltas} ${s.tiempo.faltas === 1 ? 'falta' : 'faltas'}` : '', s.tiempo.tardanzas ? `${s.tiempo.tardanzas} ${s.tiempo.tardanzas === 1 ? 'tardanza' : 'tardanzas'}` : ''].filter(Boolean).join(', ') : ''
            return (
              <div className="pay-suggest">
                <div className="pay-suggest-head">
                  <Lightbulb />
                  <strong>Sugerencias</strong>
                  <span>No se aplican solas: si corresponde, regístralo en Descuentos o en Trabajos extras.</span>
                </div>
                <div className="pay-suggest-grid">
                  {s.prorrateo && (
                    <div className="pay-suggest-item">
                      <span className="label">Mes incompleto</span>
                      <strong className="minus">Descontar {formatMoney(s.prorrateo.sugerido)}</strong>
                      <small>
                        Estuvo contratado {s.prorrateo.dias} de 30 días: le corresponden {formatMoney(s.prorrateo.proporcional)}
                        {' '}(sueldo ÷ 30 × {s.prorrateo.dias}).
                      </small>
                      {onNavigateToSection && (
                        <button type="button" className="ui-btn" style={{ alignSelf: 'flex-start', height: 30, marginTop: 4 }}
                          onClick={() => go('descuentos', {
                            concepto: 'Días no laborados (mes incompleto)',
                            monto: s.prorrateo!.sugerido,
                            fecha,
                            observacion: `Sugerido en Liquidación de Pago: contratado ${s.prorrateo!.dias} de 30 días (${rango}).`,
                            motivo: `descontar ${formatMoney(s.prorrateo!.sugerido)} porque estuvo contratado ${s.prorrateo!.dias} de 30 días.`
                          })}>
                          Registrar este descuento →
                        </button>
                      )}
                    </div>
                  )}
                  {s.tiempo && (
                    <div className="pay-suggest-item">
                      <span className="label">Tiempo según su horario</span>
                      {s.tiempo.saldoMinutos < 0
                        ? <strong className="minus">Debe {hm(s.tiempo.saldoMinutos)} h ≈ {formatMoney(s.tiempo.monto)}</strong>
                        : <strong className="plus">{hm(s.tiempo.saldoMinutos)} h de más ≈ {formatMoney(s.tiempo.monto)}</strong>}
                      <small>
                        {[s.tiempo.faltas ? `${s.tiempo.faltas} ${s.tiempo.faltas === 1 ? 'falta' : 'faltas'}` : '', s.tiempo.tardanzas ? `${s.tiempo.tardanzas} ${s.tiempo.tardanzas === 1 ? 'tardanza' : 'tardanzas'}` : ''].filter(Boolean).join(' · ')}
                        {s.tiempo.faltas || s.tiempo.tardanzas ? ' · ' : ''}hora a {formatMoney(s.tiempo.valorHora)} (sueldo ÷ 30 ÷ 8).
                        {s.tiempo.saldoMinutos < 0 ? ' Puede hacérselas recuperar o descontarlas.' : ' Si corresponde, págalo como trabajo extra.'}
                      </small>
                      {onNavigateToSection && (s.tiempo.saldoMinutos < 0 ? (
                        <button type="button" className="ui-btn" style={{ alignSelf: 'flex-start', height: 30, marginTop: 4 }}
                          onClick={() => go('descuentos', {
                            concepto: 'Inasistencia o tardanzas',
                            monto: s.tiempo!.monto,
                            fecha,
                            observacion: `Sugerido en Liquidación de Pago: debe ${hm(s.tiempo!.saldoMinutos)} h del ${rango}${tiempoDetalle ? ` (${tiempoDetalle})` : ''}.`,
                            motivo: `descontar ${formatMoney(s.tiempo!.monto)} por ${hm(s.tiempo!.saldoMinutos)} h que debe según su horario.`
                          })}>
                          Registrar este descuento →
                        </button>
                      ) : (
                        <button type="button" className="ui-btn" style={{ alignSelf: 'flex-start', height: 30, marginTop: 4 }}
                          onClick={() => go('trabajos-extras', {
                            concepto: 'Tiempo adicional trabajado',
                            monto: s.tiempo!.monto,
                            fecha,
                            observacion: `Sugerido en Liquidación de Pago: ${hm(s.tiempo!.saldoMinutos)} h de más del ${rango}.`,
                            motivo: `pagar ${formatMoney(s.tiempo!.monto)} por ${hm(s.tiempo!.saldoMinutos)} h trabajadas de más.`
                          })}>
                          Registrar como trabajo extra →
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })()}

          {/* PAGO BASE */}
          <Section
            title="Pago base"
            count={preview.base.tipo === 'POR_HORAS' ? `${preview.base.dias} días · ${preview.base.horas} h` : 'Sueldo mensual'}
            amount={formatMoney(preview.base.importe)}
            open={open.base}
            onToggle={() => setOpen(o => ({ ...o, base: !o.base }))}
          >
            {preview.base.tipo === 'SUELDO_FIJO' ? (
              <table className="ui-table">
                <tbody>
                  <tr><td>Sueldo fijo mensual</td><td className="num">{formatMoney(preview.base.importe)}</td></tr>
                  <tr><td className="muted">Asistencia registrada (informativa)</td><td className="num muted">{preview.base.dias} días · {preview.base.horas} h</td></tr>
                </tbody>
              </table>
            ) : preview.base.grupos.length === 0 ? (
              <div className="ui-empty">No hay asistencias con entrada y salida en este período.</div>
            ) : (
              <>
                <table className="ui-table">
                  <thead><tr><th>Tarifa aplicada</th><th className="num">Días</th><th className="num">Horas</th><th className="num">Tarifa/h</th><th className="num">Importe</th></tr></thead>
                  <tbody>
                    {preview.base.grupos.map((g, i) => (
                      <tr key={i}>
                        <td>{g.descripcion}</td>
                        <td className="num">{g.dias}</td>
                        <td className="num">{g.horas}</td>
                        <td className="num">{formatMoney(g.tarifa)}</td>
                        <td className="num">{formatMoney(g.importe)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td>Total</td><td className="num">{preview.base.dias}</td><td className="num">{preview.base.horas}</td><td /><td className="num">{formatMoney(preview.base.importe)}</td></tr></tfoot>
                </table>
                {preview.base.detalleDias.length > 0 && (
                  <>
                    <button type="button" className="ui-btn ghost" style={{ marginTop: 6, paddingLeft: 0 }} onClick={() => setOpen(o => ({ ...o, dias: !o.dias }))}>
                      {open.dias ? <ChevronDown /> : <ChevronRight />} {open.dias ? 'Ocultar' : 'Ver'} detalle por día
                    </button>
                    {open.dias && (
                      <table className="ui-table">
                        <thead><tr><th>Fecha</th><th>Día</th><th>Entrada</th><th>Salida</th><th className="num">Horas</th><th className="num">Tarifa/h</th><th className="num">Importe</th></tr></thead>
                        <tbody>
                          {preview.base.detalleDias.map(d => (
                            <tr key={d.id}>
                              <td>{formatDmy(d.fecha)}</td>
                              <td>{d.dia}</td>
                              <td>{d.entrada}</td>
                              <td>{d.salida}</td>
                              <td className="num">{d.horas}</td>
                              <td className="num" title={d.origenTarifa}>{formatMoney(d.tarifa)}</td>
                              <td className="num">{formatMoney(d.importe)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </>
            )}
          </Section>

          {/* HORAS EXTRA: ya no se usan (lo adicional va en Trabajos extra). Solo aparece si hay
              registros antiguos con monto, para que no quede dinero sin explicar. */}
          {preview.horasExtra.total > 0 && <Section
            title="Horas extra (registros antiguos)"
            tone="plus"
            count={isPaid ? undefined : `${preview.horasExtra.items.length} ${preview.horasExtra.items.length === 1 ? 'registro' : 'registros'}`}
            amount={formatMoney(preview.horasExtra.total)}
            open={open.overtime}
            onToggle={() => setOpen(o => ({ ...o, overtime: !o.overtime }))}
          >
            {preview.horasExtra.items.length === 0 ? (
              <div className="ui-empty">{isPaid ? 'Incluidas en el importe pagado.' : 'Sin horas extra aprobadas en este período.'}</div>
            ) : (
              <table className="ui-table">
                <thead><tr><th>Fecha</th><th className="num">Horas</th><th className="num">Tarifa/h</th><th>Observación</th><th className="num">Monto</th></tr></thead>
                <tbody>
                  {preview.horasExtra.items.map(o => (
                    <tr key={o.id}><td>{formatDmy(o.fecha)}</td><td className="num">{o.horas}</td><td className="num">{formatMoney(o.tarifa)}</td><td className="muted">{o.observacion || '—'}</td><td className="num">{formatMoney(o.monto)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>}

          {/* TRABAJOS EXTRA */}
          <Section
            title="Trabajos extra"
            tone="plus"
            count={isPaid ? undefined : `${preview.trabajosExtra.items.length} ${preview.trabajosExtra.items.length === 1 ? 'registro' : 'registros'}`}
            amount={formatMoney(preview.trabajosExtra.total)}
            open={open.extras}
            onToggle={() => setOpen(o => ({ ...o, extras: !o.extras }))}
          >
            {preview.trabajosExtra.items.length === 0 ? (
              <div className="ui-empty">{isPaid ? 'Incluidos en el importe pagado.' : 'Sin trabajos extra en este período.'}</div>
            ) : (
              <table className="ui-table">
                <thead><tr><th>Fecha</th><th>Trabajo</th><th>Observación</th><th className="num">Monto</th></tr></thead>
                <tbody>
                  {preview.trabajosExtra.items.map(w => (
                    <tr key={w.id}><td>{formatDmy(w.fecha)}</td><td>{w.trabajo}</td><td className="muted">{w.observacion || '—'}</td><td className="num">{formatMoney(w.monto)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          {/* DESCUENTOS */}
          <Section
            title="Descuentos y adelantos"
            tone="minus"
            count={isPaid ? undefined : `Deuda pendiente ${formatMoney(preview.descuentos.totalPendiente)}`}
            amount={appliedDiscount > 0 ? `− ${formatMoney(appliedDiscount)}` : formatMoney(0)}
            open={open.discounts}
            onToggle={() => setOpen(o => ({ ...o, discounts: !o.discounts }))}
          >
            {isPaid ? (
              preview.descuentos.detalle.length === 0 ? (
                <div className="ui-empty">No se descontó deuda en este pago.</div>
              ) : (
                <table className="ui-table">
                  <thead><tr><th>Fecha</th><th>Concepto</th><th className="num">Cobrado en este pago</th></tr></thead>
                  <tbody>{preview.descuentos.detalle.map(d => <tr key={d.id}><td>{formatDmy(d.fecha)}</td><td>{d.concepto}</td><td className="num">{formatMoney(d.monto)}</td></tr>)}</tbody>
                </table>
              )
            ) : preview.descuentos.pendientes.length === 0 ? (
              <div className="ui-empty">El trabajador no tiene deudas pendientes.</div>
            ) : (
              <>
                <table className="ui-table">
                  <thead><tr><th>Fecha</th><th>Concepto</th><th className="num">Monto</th><th className="num">Ya cobrado</th><th className="num">Saldo</th></tr></thead>
                  <tbody>
                    {preview.descuentos.pendientes.map(d => (
                      <tr key={d.id}><td>{formatDmy(d.fecha)}</td><td>{d.concepto}</td><td className="num">{formatMoney(d.monto)}</td><td className="num muted">{formatMoney(d.amortizado)}</td><td className="num">{formatMoney(d.saldo)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 12 }}>
                  <div className="ui-field" style={{ minWidth: 200 }}>
                    <label className="ui-label" htmlFor="pay-discount">Monto a descontar en este pago</label>
                    <div className="rate-input">
                      <span>S/</span>
                      <input id="pay-discount" className="ui-input" inputMode="decimal" value={discountInput} onChange={e => setDiscountInput(e.target.value.replace(',', '.'))} aria-invalid={Boolean(discountError)} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="ui-btn" onClick={() => setDiscountInput(maxDiscount.toFixed(2))}>Máximo</button>
                    <button type="button" className="ui-btn" onClick={() => setDiscountInput((Math.floor(maxDiscount * 50) / 100).toFixed(2))}>50 %</button>
                    <button type="button" className="ui-btn" onClick={() => setDiscountInput('0.00')}>Nada</button>
                  </div>
                  <span className="ui-subtle">
                    {discountError
                      ? <span style={{ color: 'var(--bad)' }}>{discountError}</span>
                      : saldoRestante > 0 ? `Quedará un saldo pendiente de ${formatMoney(saldoRestante)} para los próximos pagos.` : 'La deuda queda cancelada.'}
                  </span>
                </div>
                {preview.descuentos.totalPendiente > preview.bruto && (
                  <p className="ui-subtle" style={{ margin: '8px 0 0' }}>El descuento no puede superar el total bruto del período ({formatMoney(preview.bruto)}).</p>
                )}
              </>
            )}
          </Section>

          {/* ACCIONES */}
          <div className="ui-footer">
            <div>
              <span className="ui-subtle">Neto a pagar</span>
              <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--navy)' }} className="num">{formatMoney(neto)}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {confirmError && <span role="alert" style={{ color: 'var(--bad)', fontSize: 12.5, maxWidth: 420 }}>{confirmError}</span>}
              {onNavigateToSection && !isPaid && (
                <button type="button" className="ui-btn ghost" onClick={() => onNavigateToSection('descuentos')}>Registrar descuento</button>
              )}
              {isPaid && preview.pago && (
                <button type="button" className="ui-btn ghost" style={{ color: 'var(--bad)' }}
                  onClick={() => preview.pago && handleAnnul({ id: preview.pago.id, periodoInicio: preview.periodo.inicio, periodoFin: preview.periodo.fin, total: preview.neto })}>
                  <Ban /> Anular pago
                </button>
              )}
              <button type="button" className="ui-btn" onClick={handlePrint}><Printer /> {isPaid ? 'Imprimir constancia' : 'Imprimir borrador'}</button>
              {!isPaid && (
                <button type="button" className="ui-btn primary" onClick={handleConfirm} disabled={!canConfirm}>
                  <CheckCircle2 /> {confirming ? 'Confirmando…' : 'Confirmar pago'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PAGOS DEL TRABAJADOR: confirmados y anulados */}
      {!error && selectedWorkerId && (
        <div className="ui-card">
          <div className="ui-card-head">
            <h3>Pagos registrados</h3>
            <span className="ui-subtle">Los pagos anulados quedan en gris oscuro y no se pueden reactivar.</span>
          </div>
          <div className="ui-card-body" style={{ overflowX: 'auto' }}>
            {history.length === 0 ? (
              <div className="ui-empty">Todavía no hay pagos registrados para este trabajador.</div>
            ) : (
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Período</th><th>Frecuencia</th><th className="num">Neto pagado</th><th>Pagado por</th>
                    <th style={{ textAlign: 'center' }}>Anulado</th><th>Usuario</th><th>Fecha anulación</th><th>Motivo</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {history.map(h => (
                    <tr key={h.id} className={h.anulado ? 'pay-row-annulled' : undefined}>
                        <td>{formatDmy(h.periodoInicio)} – {formatDmy(h.periodoFin)}</td>
                        <td>{FREQUENCY_LABEL[h.frecuencia]}</td>
                        <td className="num" style={h.anulado ? { textDecoration: 'line-through' } : undefined}>{formatMoney(h.total)}</td>
                        <td>{h.pagadoPor || '—'}<div className="muted" style={{ fontSize: 11 }}>{h.fechaPago}</div></td>
                        <td style={{ textAlign: 'center' }}>
                          {h.anulado
                            ? <span className="ui-chip" style={{ background: '#0f172a', color: '#f8fafc', borderColor: '#475569' }}><Ban /> SÍ</span>
                            : <span className="ui-chip ok">NO</span>}
                        </td>
                        <td>{h.anulado ? h.anuladoPor : <span className="muted">—</span>}</td>
                        <td>{h.anulado ? h.anuladoAt : <span className="muted">—</span>}</td>
                        <td style={{ maxWidth: 260, whiteSpace: 'normal' }}>{h.anulado ? h.motivoAnulacion : <span className="muted">—</span>}</td>
                        <td style={{ textAlign: 'right' }}>
                          {!h.anulado && (
                            <button type="button" className="ui-btn ghost" style={{ color: 'var(--bad)', height: 30, padding: '0 10px' }} onClick={() => handleAnnul(h)}>
                              <Ban /> Anular
                            </button>
                          )}
                        </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
