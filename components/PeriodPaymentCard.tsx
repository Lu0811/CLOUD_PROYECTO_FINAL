'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, LockKeyhole, Printer } from 'lucide-react'
import { payrollService, formatDmy, formatMoney, type PayrollPreview } from '@/services/payrollService'
import { ApiError } from '@/services/api'
import { LoadingState, ErrorState } from './FeedbackStates'
import { printTicketHtml } from '@/utils/printTicket'
import { companyTicketHeaderHtml } from '@/services/companyService'
import { numberToWordsEs } from '@/utils/numberToWords'

interface PeriodPaymentCardProps {
  workerId: string
  periodStart: string
  /** Se llama después de confirmar un pago (para refrescar listas). */
  onPaid?: () => void
}

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

/** Una línea de la boleta: concepto a la izquierda, monto a la derecha. */
function Line({ label, hint, amount, negative }: { label: string; hint?: string; amount: number; negative?: boolean }) {
  return (
    <div className="pay-line">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <span className="num">{negative && amount > 0 ? '− ' : ''}{formatMoney(amount)}</span>
    </div>
  )
}

/**
 * Pago de un período en formato de boleta: lo esencial a la vista y el detalle
 * a un clic. Todo el cálculo viene del backend; al confirmar se vuelve a calcular.
 */
export function PeriodPaymentCard({ workerId, periodStart, onPaid }: PeriodPaymentCardProps) {
  const [preview, setPreview] = useState<PayrollPreview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [discountInput, setDiscountInput] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [justPaid, setJustPaid] = useState(false)
  const [showDetail, setShowDetail] = useState(false)
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestRef.current
    setPreview(null)
    setError(null)
    setConfirmError(null)
    if (!workerId || !periodStart) return
    setLoading(true)
    try {
      const data = await payrollService.preview(workerId, periodStart)
      if (requestId !== requestRef.current) return
      setPreview(data)
      setDiscountInput((data.estado === 'PAGADO' ? data.descuentos.aplicado : data.descuentos.maximoAplicable).toFixed(2))
    } catch (err: any) {
      if (requestId === requestRef.current) setError(err.message || 'No se pudo calcular el período')
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [workerId, periodStart])

  useEffect(() => { setJustPaid(false); setShowDetail(false); load() }, [load])

  if (error) return <ErrorState message={error} onRetry={load} />
  // Nunca se muestra un cálculo de otro trabajador o período.
  if (loading || !preview || preview.trabajador.id !== String(workerId) || preview.periodo.inicio !== periodStart) {
    return workerId && periodStart ? <LoadingState message="Calculando…" /> : null
  }

  const p = preview.periodo
  const isPaid = preview.estado === 'PAGADO'
  const isHourly = preview.base.tipo === 'POR_HORAS'
  const hasDebt = preview.descuentos.totalPendiente > 0
  const maxDiscount = preview.descuentos.maximoAplicable

  const discountValue = Number(discountInput)
  const discountError = !isPaid && hasDebt && (
    !/^\d+(\.\d{1,2})?$/.test(discountInput.trim()) ? 'Monto no válido'
      : discountValue > maxDiscount ? `Máximo ${formatMoney(maxDiscount)}`
        : null
  )
  const discount = isPaid ? preview.descuentos.aplicado : (hasDebt && !discountError ? discountValue : 0)
  const neto = isPaid ? preview.neto : Math.round((preview.bruto - discount) * 100) / 100
  const canConfirm = !isPaid && preview.puedeConfirmar && !discountError && !confirming

  // Texto corto del pago base: "39:18 h × S/ 6.00" o "39:18 h · varias tarifas".
  const singleRate = preview.base.grupos.length === 1 ? preview.base.grupos[0].tarifa : null
  const baseHint = isHourly
    ? `${preview.base.horas} h${singleRate != null ? ` × ${formatMoney(singleRate)}` : preview.base.grupos.length > 1 ? ' · varias tarifas' : ''}`
    : 'sueldo del mes'

  const confirm = async () => {
    if (!canConfirm) return
    if (!window.confirm(`¿Confirmar el pago de ${formatMoney(neto)} a ${preview.trabajador.nombre} por el período ${formatDmy(p.inicio)} – ${formatDmy(p.fin)}?\n\nDespués no se podrá modificar.`)) return
    setConfirming(true)
    setConfirmError(null)
    try {
      const paid = await payrollService.confirm(workerId, p.inicio, discount, neto)
      setPreview(paid)
      setJustPaid(true)
      onPaid?.()
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'No se pudo confirmar el pago')
      if (err instanceof ApiError && err.code === 'TOTAL_CHANGED') await load()
    } finally {
      setConfirming(false)
    }
  }

  const print = () => {
    const t = preview.trabajador
    const row = (label: string, value: string) => `<tr><td>${label}</td><td style="text-align:right;">${value}</td></tr>`
    const rows = [
      row(`Pago base (${escapeHtml(baseHint)})`, formatMoney(preview.base.importe)),
      preview.horasExtra.total > 0 ? row('Horas extra', formatMoney(preview.horasExtra.total)) : '',
      preview.trabajosExtra.total > 0 ? row('Trabajos extra', formatMoney(preview.trabajosExtra.total)) : '',
      discount > 0 ? row('Descuentos', `- ${formatMoney(discount)}`) : ''
    ].join('')
    printTicketHtml(`
      <div class="ticket-header">
        ${companyTicketHeaderHtml()}
        <div class="ticket-divider"></div>
        <div class="ticket-title">${isPaid ? 'CONSTANCIA DE PAGO' : 'BORRADOR (NO PAGADO)'}</div>
        <div class="ticket-sub">DEL ${formatDmy(p.inicio)} AL ${formatDmy(p.fin)}</div>
      </div>
      <div class="ticket-divider"></div>
      <div class="ticket-info-row"><span>TRABAJADOR:</span><strong>${escapeHtml(t.nombre.toUpperCase())}</strong></div>
      <div class="ticket-info-row"><span>DNI:</span><strong>${escapeHtml(t.dni)}</strong></div>
      <div class="ticket-divider"></div>
      <table class="ticket-table"><tbody>${rows}</tbody></table>
      <div class="ticket-total-row"><span>A PAGAR:</span><span>${formatMoney(neto)}</span></div>
      <div class="ticket-words">SON: ${escapeHtml(numberToWordsEs(neto).toUpperCase())}</div>
      <div class="ticket-signature-zone"><div class="ticket-signature-line"></div><div style="font-size:9px;font-weight:bold;">RECIBÍ CONFORME</div></div>
      ${isPaid && preview.pago ? `<div class="ticket-footer">Pagado el ${escapeHtml(preview.pago.fechaPago)} por ${escapeHtml(preview.pago.pagadoPor)}</div>` : ''}
    `, `Pago_${t.nombre.replace(/\s+/g, '_')}_${p.inicio}`)
  }

  return (
    <div className="ui-card pay-card">
      {/* ¿Quién y qué período? */}
      <div className="pay-head">
        <div>
          <h2>{preview.trabajador.nombre}</h2>
          <p>
            {isHourly ? 'Por horas' : 'Sueldo fijo'} · pago {p.frecuencia === 'SEMANAL' ? 'semanal' : 'mensual'} · {formatDmy(p.inicio)} al {formatDmy(p.fin)}
          </p>
        </div>
        {isPaid
          ? <span className="ui-chip ok"><LockKeyhole /> Pagado</span>
          : <span className="ui-chip">Por pagar</span>}
      </div>

      {/* Avisos: solo si hay algo que atender */}
      {preview.errores.length > 0 && (
        <div className="ui-alert bad pay-note" role="alert">
          <AlertTriangle />
          <div>{preview.errores.map((e, i) => <div key={i}>{e}</div>)}</div>
        </div>
      )}
      {!isPaid && preview.advertencias.length > 0 && (
        <div className="ui-alert warn pay-note">
          <AlertTriangle />
          <div>{preview.advertencias.map((a, i) => <div key={i}>{a}</div>)}</div>
        </div>
      )}

      {/* La boleta */}
      <div className="pay-lines">
        <Line label="Pago base" hint={baseHint} amount={preview.base.importe} />
        {preview.horasExtra.total > 0 && <Line label="Horas extra" amount={preview.horasExtra.total} />}
        {preview.trabajosExtra.total > 0 && <Line label="Trabajos extra" amount={preview.trabajosExtra.total} />}
        {(discount > 0 || (!isPaid && hasDebt)) && (
          <Line label="Descuentos" hint={!isPaid && hasDebt ? `debe ${formatMoney(preview.descuentos.totalPendiente)}` : undefined} amount={discount} negative />
        )}

        {!isPaid && hasDebt && (
          <div className="pay-discount">
            <label htmlFor="pay-discount">Descontar ahora</label>
            <div className="rate-input">
              <span>S/</span>
              <input id="pay-discount" className="ui-input" inputMode="decimal" value={discountInput}
                onChange={e => setDiscountInput(e.target.value.replace(',', '.'))} aria-invalid={Boolean(discountError)} />
            </div>
            <button type="button" className="ui-btn ghost" onClick={() => setDiscountInput(maxDiscount.toFixed(2))}>Todo</button>
            <button type="button" className="ui-btn ghost" onClick={() => setDiscountInput('0.00')}>Nada</button>
            {discountError && <small className="pay-error">{discountError}</small>}
          </div>
        )}

        <div className="pay-total">
          <span>A pagar</span>
          <strong className="num">{formatMoney(neto)}</strong>
        </div>
      </div>

      {/* Acción */}
      <div className="pay-actions">
        {isPaid ? (
          <span className="ui-subtle">
            {justPaid ? 'Pago registrado. ' : ''}Pagado el {preview.pago?.fechaPago} por {preview.pago?.pagadoPor}.
          </span>
        ) : (
          <button type="button" className="ui-btn primary pay-confirm" onClick={confirm} disabled={!canConfirm}>
            <CheckCircle2 /> {confirming ? 'Confirmando…' : 'Confirmar pago'}
          </button>
        )}
        <button type="button" className="ui-btn ghost" onClick={print} title={isPaid ? 'Imprimir constancia' : 'Imprimir borrador'}>
          <Printer /> Imprimir
        </button>
      </div>
      {confirmError && <div className="ui-alert bad pay-note" role="alert">{confirmError}</div>}

      {/* Detalle, solo si se pide */}
      {isHourly && preview.base.detalleDias.length > 0 && (
        <div className="pay-detail">
          <button type="button" className="ui-btn ghost" onClick={() => setShowDetail(v => !v)} aria-expanded={showDetail}>
            {showDetail ? <ChevronDown /> : <ChevronRight />} Ver días trabajados ({preview.base.dias})
          </button>
          {showDetail && (
            <table className="ui-table">
              <thead><tr><th>Día</th><th className="num">Horas</th><th className="num">Tarifa</th><th className="num">Importe</th></tr></thead>
              <tbody>
                {preview.base.detalleDias.map(d => (
                  <tr key={d.id}>
                    <td>{d.dia.slice(0, 3)} {formatDmy(d.fecha).slice(0, 5)}</td>
                    <td className="num">{d.horas}</td>
                    <td className="num">{formatMoney(d.tarifa)}</td>
                    <td className="num">{formatMoney(d.importe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}
