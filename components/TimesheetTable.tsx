'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Clock3, WalletCards, RefreshCw, Download, ChevronDown, ChevronUp, User, Printer, Search, Edit2, Check, X, LockKeyhole } from 'lucide-react'
import { attendanceService, TimesheetData, TimesheetMonth } from '@/services/attendanceService'
import { employeeService } from '@/services/employeeService'
import { LoadingState, EmptyState, ErrorState } from './FeedbackStates'
import { printTicketHtml } from '@/utils/printTicket'
import { companyTicketHeaderHtml } from '@/services/companyService'
import { numberToWordsEs } from '@/utils/numberToWords'
import { UnifiedViewHeader } from './UnifiedViewHeader'
import { MonthPicker, MONTH_NAMES, currentYearMonth } from './MonthPicker'
import { AMBER, DayDiff, SumDiff, TimeBalanceChip, hm } from './TimeBalance'
import { downloadCsv, fileSafe } from '@/utils/csv'
import { useToast } from './Toast'

// Configuración de colores distintivos por día de la semana
const DAY_COLOR_CONFIG: Record<string, { label: string; badgeBg: string; text: string; border: string; bar: string }> = {
  lunes: { label: 'Lunes', badgeBg: '#e0f2fe', text: '#0369a1', border: '#bae6fd', bar: '#0284c7' },
  martes: { label: 'Martes', badgeBg: '#ede9fe', text: '#6d28d9', border: '#ddd6fe', bar: '#7c3aed' },
  miércoles: { label: 'Miércoles', badgeBg: '#ccfbf1', text: '#0f766e', border: '#99f6e4', bar: '#0d9488' },
  miercoles: { label: 'Miércoles', badgeBg: '#ccfbf1', text: '#0f766e', border: '#99f6e4', bar: '#0d9488' },
  jueves: { label: 'Jueves', badgeBg: '#fef3c7', text: '#b45309', border: '#fde68a', bar: '#d97706' },
  viernes: { label: 'Viernes', badgeBg: '#dcfce7', text: '#15803d', border: '#bbf7d0', bar: '#16a34a' },
  sábado: { label: 'Sábado', badgeBg: '#ffe4e6', text: '#be123c', border: '#fecdd3', bar: '#e11d48' },
  sabado: { label: 'Sábado', badgeBg: '#ffe4e6', text: '#be123c', border: '#fecdd3', bar: '#e11d48' },
  domingo: { label: 'Domingo', badgeBg: '#fee2e2', text: '#b91c1c', border: '#fecaca', bar: '#dc2626' }
}

const getDayStyle = (name: string) => {
  const key = (name || '').toLowerCase().trim()
  return DAY_COLOR_CONFIG[key] || { label: name, badgeBg: '#f1f5f9', text: '#334155', border: '#cbd5e1', bar: '#64748b' }
}

interface TimesheetTableProps {
  workerId: string
  workerName?: string
  initialMonth?: string
  showWorkerSelector?: boolean
  employees?: any[]
  onSelectWorker?: (id: string) => void
}


export function TimesheetTable({
  workerId,
  showWorkerSelector = true,
  employees = [],
  onSelectWorker
}: TimesheetTableProps) {
  const toast = useToast()
  const [selectedWorkerId, setSelectedWorkerId] = useState(workerId)
  // Por defecto se muestra el mes actual; se pueden agregar meses anteriores,
  // pero no meses futuros (todavía no tienen marcaciones que pagar).
  const [selectedYear, setSelectedYear] = useState<number>(() => currentYearMonth().year)
  const [selectedMonths, setSelectedMonths] = useState<number[]>(() => [currentYearMonth().month])
  // Estado para contraer/expandir meses y evitar listas excesivamente largas
  const [collapsedMonths, setCollapsedMonths] = useState<number[]>([])
  const [data, setData] = useState<TimesheetData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Estados para edición inline del pago por hora (para trabajadores por horas)
  const [editingRateDayId, setEditingRateDayId] = useState<string | number | null>(null)
  const [editRateValue, setEditRateValue] = useState<string>('')
  const [savingRate, setSavingRate] = useState<boolean>(false)
  const [rateFeedbackMsg, setRateFeedbackMsg] = useState<string | null>(null)

  const isHourlyWorker = data?.worker.tipo_pago === 'POR_HORAS'
  // Sueldo fijo con horario: columna "Diferencia" con el saldo de tiempo (solo informativo).
  const showDiff = !isHourlyWorker && Boolean(data?.worker.tieneHorario)

  // Columnas visibles. El ancho de cada una se puede ajustar arrastrando el borde
  // de su título (como en Excel) y se recuerda en esta PC.
  const columns = useMemo(() => [
    { key: 'fecha', label: 'FECHA / DÍA', width: 190, min: 140 },
    { key: 'entrada', label: 'HORA ENTRADA', width: 115, min: 80 },
    { key: 'salida', label: 'HORA SALIDA', width: 115, min: 80 },
    { key: 'totalDia', label: 'TOTAL HORA DÍA', width: 125, min: 80 },
    ...(showDiff ? [{ key: 'diff', label: 'DIFERENCIA', width: 115, min: 80, title: 'Diferencia con su horario. Solo informativo: no cambia el sueldo.' }] : []),
    ...(isHourlyWorker ? [
      { key: 'tarifa', label: 'PAGO POR HORA', width: 160, min: 110 },
      { key: 'pagoDia', label: 'PAGO DEL DÍA', width: 125, min: 90 }
    ] : []),
    { key: 'semana', label: 'TOTAL HORA SEMANA', width: 145, min: 100 },
    { key: 'mes', label: 'TOTAL MES / TICKET', width: 240, min: 160, className: 'col-month' }
  ] as Array<{ key: string; label: string; width: number; min: number; title?: string; className?: string }>, [showDiff, isHourlyWorker])
  const columnCount = columns.length

  // Saldo de tiempo de los meses elegidos en el selector: lo de más de un mes
  // compensa lo que debía en otro.
  const generalBalance = useMemo(() => {
    const months = (data?.months || []).filter(m => m.tiempo && selectedMonths.includes(m.mes))
    if (!months.length) return null
    const sum = (k: 'tardanzas' | 'salidas' | 'faltas' | 'extra') => ({
      dias: months.reduce((a, m) => a + m.tiempo![k].dias, 0),
      minutos: months.reduce((a, m) => a + m.tiempo![k].minutos, 0)
    })
    return {
      saldo: months.reduce((a, m) => a + m.tiempo!.saldo, 0),
      tardanzas: sum('tardanzas'), salidas: sum('salidas'), faltas: sum('faltas'), extra: sum('extra'),
      sinSalida: months.reduce((a, m) => a + m.tiempo!.sinSalida, 0)
    }
  }, [data, selectedMonths])
  const balanceTitle = selectedMonths.length === 1
    ? `Tiempo en ${MONTH_NAMES[selectedMonths[0] - 1].name.toLowerCase()} ${selectedYear}`
    : `Tiempo en ${selectedMonths.length} meses de ${selectedYear} (${selectedMonths.map(m => MONTH_NAMES[m - 1].short).join(', ')})`

  const [colWidths, setColWidths] = useState<Record<string, number>>({})
  useEffect(() => {
    try { setColWidths(JSON.parse(localStorage.getItem('tareo-col-widths') || '{}')) } catch { /* sin anchos guardados */ }
  }, [])
  const widthOf = (c: { key: string; width: number }) => colWidths[c.key] ?? c.width
  const tableWidth = columns.reduce((acc, c) => acc + widthOf(c), 0)

  const startResize = (e: React.MouseEvent, col: { key: string; width: number; min: number }) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = widthOf(col)
    let latest = startWidth
    const onMove = (ev: MouseEvent) => {
      latest = Math.max(col.min, Math.round(startWidth + ev.clientX - startX))
      setColWidths(prev => ({ ...prev, [col.key]: latest }))
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      setColWidths(prev => {
        const next = { ...prev, [col.key]: latest }
        localStorage.setItem('tareo-col-widths', JSON.stringify(next))
        return next
      })
    }
    document.body.style.cursor = 'col-resize'
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }
  const resetWidth = (key: string) => {
    setColWidths(prev => {
      const next = { ...prev }
      delete next[key]
      localStorage.setItem('tareo-col-widths', JSON.stringify(next))
      return next
    })
  }

  /** Fila de títulos de columna: va debajo del nombre de cada mes. */
  const renderColumnHeader = () => (
    <tr className="ts-col-head">
      {columns.map(c => (
        <th key={c.key} className={c.className} title={c.title}>
          {c.label}
          <span
            className="ts-resize"
            onMouseDown={e => startResize(e, c)}
            onDoubleClick={() => resetWidth(c.key)}
            title="Arrastra para cambiar el ancho · doble clic para volver al ancho normal"
          />
        </th>
      ))}
    </tr>
  )

  const handleStartEditRate = (dayId: string | number, currentRate: number) => {
    setEditingRateDayId(dayId)
    setEditRateValue(currentRate.toFixed(2))
    setRateFeedbackMsg(null)
  }

  const handleConfirmRate = async (dayId: string | number) => {
    const newRateNum = parseFloat(editRateValue)
    if (isNaN(newRateNum) || newRateNum <= 0) {
      toast.error('Ingresa un monto válido para el pago por hora.')
      return
    }

    setSavingRate(true)
    try {
      // 1. Guardar en base de datos para ESTE DÍA ESPECÍFICO
      await attendanceService.updateDayRate(dayId, newRateNum)

      // 2. Recalcular de inmediato en memoria ÚNICAMENTE ese día específico
      setData(prev => {
        if (!prev) return prev
        const updatedMonths = prev.months.map(m => {
          let monthTotalPago = 0
          const updatedWeeks = m.weeks.map(w => {
            const updatedDays = w.days.map(d => {
              if (d.id === dayId) {
                const newPagoDia = Number(((d.minutos_trabajados / 60) * newRateNum).toFixed(2))
                return {
                  ...d,
                  tarifa_por_hora: newRateNum,
                  pago_dia: newPagoDia
                }
              }
              return d
            })

            const weekPago = Number(updatedDays.reduce((acc, dy) => acc + (dy.pago_dia ?? 0), 0).toFixed(2))

            return {
              ...w,
              days: updatedDays,
              pago_semana: weekPago
            }
          })

          if (prev.worker.tipo_pago === 'SUELDO_FIJO') {
            monthTotalPago = m.sueldo_fijo ?? 0
          } else {
            monthTotalPago = Number(updatedWeeks.reduce((acc, w) => acc + (w.pago_semana || 0), 0).toFixed(2))
          }

          return {
            ...m,
            weeks: updatedWeeks,
            pago_total_mes: monthTotalPago
          }
        })

        const newGranTotalPago = updatedMonths.reduce((acc, m) => acc + m.pago_total_mes, 0)

        return {
          ...prev,
          months: updatedMonths,
          summary: {
            ...prev.summary,
            totalPago: newGranTotalPago
          }
        }
      })

      setRateFeedbackMsg(`✓ Tarifa de este día actualizada a S/ ${newRateNum.toFixed(2)} correctamente`)
      setTimeout(() => setRateFeedbackMsg(null), 4000)
      setEditingRateDayId(null)
    } catch (err: any) {
      toast.error(err.message || 'No se pudo actualizar el pago por hora de este día.')
    } finally {
      setSavingRate(false)
    }
  }

  useEffect(() => {
    if (workerId) {
      setSelectedWorkerId(workerId)
    }
  }, [workerId])

  // Carga todas las marcaciones del año ('ALL') para filtrar instantáneamente con checkboxes
  const loadTimesheet = useCallback(async () => {
    if (!selectedWorkerId) return
    setLoading(true)
    setError(null)
    try {
      // El tareo ya indica qué días y meses están pagados (sirve para pagos semanales y mensuales).
      const res = await attendanceService.getTimesheet(selectedWorkerId, 'ALL', selectedYear)
      setData(res)
    } catch (err: any) {
      setError(err.message || 'No fue posible cargar el registro de horas.')
    } finally {
      setLoading(false)
    }
  }, [selectedWorkerId, selectedYear])

  useEffect(() => {
    loadTimesheet()
  }, [loadTimesheet])

  const handleWorkerChange = (newId: string) => {
    setSelectedWorkerId(newId)
    onSelectWorker?.(newId)
  }

  // Meses filtrados según las casillas marcadas
  const displayedMonths: TimesheetMonth[] = useMemo(() => {
    if (!data?.months) return []
    return data.months.filter(m => selectedMonths.includes(m.mes))
  }, [data, selectedMonths])


  const toggleMonthCollapse = (mesNum: number) => {
    setCollapsedMonths(prev =>
      prev.includes(mesNum) ? prev.filter(m => m !== mesNum) : [...prev, mesNum]
    )
  }

  const collapseAll = () => {
    setCollapsedMonths(displayedMonths.map(m => m.mes))
  }

  const expandAll = () => {
    setCollapsedMonths([])
  }

  // Cómputo consolidado de los meses seleccionados
  const computedSummary = useMemo(() => {
    if (!displayedMonths.length) {
      return { totalMinutos: 0, totalHorasString: '00:00', totalHorasDecimal: 0, totalPago: 0, totalDias: 0 }
    }
    let totalMinutos = 0
    let totalPago = 0
    let totalDias = 0

    displayedMonths.forEach(m => {
      totalMinutos += m.totalMinutos
      totalPago += m.pago_total_mes
      m.weeks.forEach(w => {
        totalDias += w.days.filter(d => !d.falta).length
      })
    })

    const hours = Math.floor(totalMinutos / 60)
    const mins = totalMinutos % 60
    const totalHorasString = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`
    const totalHorasDecimal = parseFloat((totalMinutos / 60).toFixed(2))

    return { totalMinutos, totalHorasString, totalHorasDecimal, totalPago, totalDias }
  }, [displayedMonths])

  // Genera ticket térmico (80mm) ultra-claro y directo
  const handlePrintTicket = (monthItem?: TimesheetMonth) => {
    if (!data) return
    const isSingleMonth = !!monthItem
    const targetMonth = monthItem || displayedMonths[0]
    const periodoLabel = isSingleMonth
      ? `${targetMonth.mesNombre} ${selectedYear}`
      : displayedMonths.map(m => m.mesNombre).join(', ') + ` ${selectedYear}`

    const montoTotal = isSingleMonth ? targetMonth.pago_total_mes : computedSummary.totalPago
    const horasTexto = isSingleMonth ? targetMonth.total_hora_mes : computedSummary.totalHorasString
    const diasTotal = isSingleMonth
      ? targetMonth.weeks.reduce((acc, w) => acc + w.days.filter(d => !d.falta).length, 0)
      : computedSummary.totalDias

    const palabrasMonto = numberToWordsEs(montoTotal)
    const modalidad = data.worker.tipo_pago === 'SUELDO_FIJO' ? 'SUELDO FIJO' : 'POR HORAS'
    const tarifaTexto = data.worker.tipo_pago === 'SUELDO_FIJO'
      ? (data.worker.salary != null ? `S/ ${data.worker.salary.toFixed(2)}/mes` : 'SIN SUELDO REGISTRADO')
      : 'SEGÚN TARIFAS POR DÍA'

    const ticketContent = `
      <div class="ticket-header">
        ${companyTicketHeaderHtml()}
        <div class="ticket-divider"></div>
        <div class="ticket-title">TICKET DE PAGO DE HABERES</div>
        <div class="ticket-sub">PERIODO: <strong>${periodoLabel.toUpperCase()}</strong></div>
      </div>

      <div class="ticket-divider"></div>

      <div class="ticket-info-row">
        <span>TRABAJADOR:</span>
        <strong>${data.worker.name.toUpperCase()}</strong>
      </div>
      <div class="ticket-info-row">
        <span>DNI:</span>
        <strong>${data.worker.dni}</strong>
      </div>
      <div class="ticket-info-row">
        <span>CARGO:</span>
        <span>${(data.worker.cargo || 'PERSONAL').toUpperCase()}</span>
      </div>
      <div class="ticket-info-row">
        <span>MODALIDAD:</span>
        <strong>${modalidad}</strong>
      </div>
      <div class="ticket-info-row">
        <span>TARIFA/BASE:</span>
        <span>${tarifaTexto}</span>
      </div>

      <div class="ticket-divider"></div>

      <table class="ticket-table">
        <thead>
          <tr>
            <th>CONCEPTO</th>
            <th style="text-align: right;">DETALLE</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Días Asistidos</td>
            <td style="text-align: right;">${diasTotal} días</td>
          </tr>
          <tr>
            <td>Horas Efectivas</td>
            <td style="text-align: right;"><strong>${horasTexto} hrs</strong></td>
          </tr>
          ${isSingleMonth ? `
          <tr>
            <td>Pago por Horas del Mes</td>
            <td style="text-align: right;">S/ ${montoTotal.toFixed(2)}</td>
          </tr>
          ` : `
          <tr>
            <td>Meses Liquidados (${displayedMonths.length})</td>
            <td style="text-align: right;">S/ ${montoTotal.toFixed(2)}</td>
          </tr>
          `}
        </tbody>
      </table>

      <div class="ticket-total-row">
        <span>NETO A COBRAR:</span>
        <span>S/ ${montoTotal.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
      </div>

      <div class="ticket-words">SON: ${palabrasMonto.toUpperCase()}</div>

      <div class="ticket-signature-zone">
        <div class="ticket-signature-line"></div>
        <div style="font-size: 9px; font-weight: bold;">FIRMA DEL TRABAJADOR</div>
        <div style="font-size: 8px; color: #555;">DNI: ${data.worker.dni}</div>
      </div>

      <div class="ticket-footer">
        <div class="ticket-divider"></div>
        Emisión: ${new Date().toLocaleDateString('es-PE')} ${new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}<br/>
        ¡Gracias por su esfuerzo y compromiso!
      </div>
    `

    printTicketHtml(ticketContent, `Ticket_Pago_${data.worker.name.replace(/\s+/g, '_')}`)
  }

  // Exporta lo que se ve en pantalla (meses elegidos) en un CSV que Excel abre en columnas.
  const exportCSV = () => {
    if (!data || !displayedMonths.length) return
    const money = (n: number | null | undefined) => (n == null ? '' : `S/ ${n.toFixed(2)}`)
    const diff = (min: number | null | undefined) => (!min ? '' : `${min < 0 ? '-' : '+'}${hm(min)}`)
    const fullDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

    const header = ['FECHA', 'DÍA', 'HORA ENTRADA', 'HORA SALIDA', 'TOTAL HORA DÍA',
      ...(showDiff ? ['DIFERENCIA'] : []),
      ...(isHourlyWorker ? ['PAGO POR HORA', 'PAGO DEL DÍA'] : []),
      'OBSERVACIÓN']
    const blank = (n: number) => Array<string>(n).fill('')
    const rows: Array<Array<string | number>> = [
      ['Trabajador', data.worker.name],
      ['DNI', data.worker.dni],
      ['Modalidad', isHourlyWorker ? 'Por horas' : 'Sueldo fijo'],
      ['Meses', displayedMonths.map(m => `${m.mesNombre} ${m.anio}`).join(', ')],
      []
    ]

    for (const m of displayedMonths) {
      rows.push([`${m.mesNombre} ${m.anio}`], header)
      for (const w of m.weeks) {
        for (const d of w.days) {
          rows.push([
            fullDate(d.fecha), d.dayName,
            d.falta ? 'No marcó' : d.hora_entrada, d.falta ? '' : d.hora_salida, d.falta ? '' : d.total_hora_dia,
            ...(showDiff ? [d.tiempo?.tipo === 'FALTA' ? 'Falta' : diff(d.tiempo?.minutos)] : []),
            ...(isHourlyWorker ? [money(d.tarifa_por_hora), money(d.pago_dia)] : []),
            d.observacion || ''
          ])
        }
        rows.push([`${w.weekLabel} (subtotal)`, '', '', '', w.total_hora_semana,
          ...(showDiff ? [diff(w.tiempo_semana)] : []),
          ...(isHourlyWorker ? ['', money(w.pago_semana)] : [])])
      }
      rows.push([`TOTAL ${m.mesNombre}`, `${m.marcaciones ?? 0} marcaciones`, '', '', m.total_hora_mes,
        ...(showDiff ? [diff(m.tiempo?.saldo)] : []),
        ...(isHourlyWorker ? ['', money(m.pago_total_mes)] : []),
        isHourlyWorker ? '' : `Sueldo: ${money(m.pago_total_mes)}`])
      rows.push(blank(0))
    }
    if (displayedMonths.length > 1) {
      rows.push([`GRAN TOTAL (${displayedMonths.length} meses)`, '', '', '', computedSummary.totalHorasString,
        ...(showDiff ? [diff(generalBalance?.saldo)] : []),
        ...(isHourlyWorker ? ['', money(computedSummary.totalPago)] : []),
        isHourlyWorker ? '' : `Total: ${money(computedSummary.totalPago)}`])
    }

    const meses = displayedMonths.length === 1 ? `${displayedMonths[0].mesNombre}_${displayedMonths[0].anio}` : `${displayedMonths.length}_meses_${selectedYear}`
    downloadCsv(`Tareo_${fileSafe(data.worker.name)}_${meses}`, rows)
  }

  return (
    <div className="timesheet-view" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* BARRA SUPERIOR UNIFICADA DE CONTROL: TRABAJADOR + FILTRO DE MESES + ACCIONES */}
      <UnifiedViewHeader
        employees={employees}
        selectedWorkerId={selectedWorkerId}
        onSelectWorker={handleWorkerChange}
        workerBadge={showDiff && generalBalance ? <TimeBalanceChip tiempo={generalBalance} titulo={balanceTitle} /> : undefined}
      >

        {/* CONTROLES: BOTÓN DESLIZABLE DE MESES + IMPRESIÓN TICKET + ACCIONES */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* SELECTOR DE MESES (compartido con Asistencia) */}
          <MonthPicker
            year={selectedYear}
            months={selectedMonths}
            onChange={(year, months) => {
              if (year !== selectedYear) setCollapsedMonths([])
              setSelectedYear(year)
              setSelectedMonths(months)
            }}
          />

          <button
            onClick={loadTimesheet}
            className="outline-btn btn-sm"
            title="Recargar datos"
            style={{ padding: '7px 10px' }}
          >
            <RefreshCw style={{ width: 14, height: 14 }} />
          </button>

          {data && displayedMonths.length > 0 && (
            <button
              onClick={() => handlePrintTicket()}
              className="primary-btn btn-sm"
              style={{
                background: '#102f50',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 14px',
                fontWeight: 700,
                fontSize: 12
              }}
              title="Imprimir ticket térmico (80mm) de los meses seleccionados"
            >
              <Printer style={{ width: 14, height: 14 }} />
              Ticket ({displayedMonths.length} {displayedMonths.length === 1 ? 'Mes' : 'Meses'})
            </button>
          )}

          <button
            onClick={exportCSV}
            className="outline-btn btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', fontSize: 12 }}
            title="Descargar archivo Excel / CSV"
          >
            <Download style={{ width: 14, height: 14 }} /> Exportar
          </button>

        </div>
      </UnifiedViewHeader>

      {rateFeedbackMsg && (
        <div style={{
          background: '#dcfce7',
          color: '#15803d',
          border: '1px solid #bbf7d0',
          padding: '8px 16px',
          borderRadius: 8,
          fontSize: 12.5,
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: 6
        }}>
          <Check style={{ width: 15, height: 15 }} />
          {rateFeedbackMsg}
        </div>
      )}

      {loading ? (
        <LoadingState message="Cargando horas de asistencia del trabajador..." />
      ) : error || !data ? (
        <ErrorState message={error || 'No se pudo cargar la información.'} onRetry={loadTimesheet} />
      ) : displayedMonths.length === 0 ? (
        <EmptyState
          title={`Sin asistencias en ${selectedMonths.length === 1 ? `${MONTH_NAMES[selectedMonths[0] - 1].name} ${selectedYear}` : `los meses elegidos de ${selectedYear}`}`}
          description="Este trabajador no tiene marcaciones registradas en ese período. Elige otro mes o pulsa Actualizar si acaba de marcar."
        />
      ) : (
        <>
          {/* BARRA DE ACCIÓN PARA CONTRAER/EXPANDIR MESES (CUANDO HAY MÁS DE 1 MES) */}
          {displayedMonths.length > 1 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 10,
              padding: '8px 14px',
              background: '#ffffff',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              boxShadow: '0 1px 4px rgba(0,0,0,0.03)'
            }}>
              <span style={{ fontSize: 12, color: 'var(--navy)', fontWeight: 700 }}>
                📅 <strong>{displayedMonths.length} meses</strong> seleccionados &bull;{' '}
                <span style={{ color: '#64748b', fontWeight: 600 }}>
                  {collapsedMonths.length === 0
                    ? 'Todos desplegados'
                    : collapsedMonths.length === displayedMonths.length
                      ? 'Todos contraídos'
                      : `${collapsedMonths.length} contraídos`}
                </span>
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  onClick={expandAll}
                  className="outline-btn btn-sm"
                  style={{ fontSize: 11, fontWeight: 700, padding: '5px 11px', display: 'inline-flex', alignItems: 'center', gap: 4, background: '#ffffff' }}
                  title="Desplegar los días de todos los meses"
                >
                  <ChevronDown style={{ width: 13, height: 13 }} /> Expandir Todos
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="outline-btn btn-sm"
                  style={{ fontSize: 11, fontWeight: 700, padding: '5px 11px', display: 'inline-flex', alignItems: 'center', gap: 4, background: '#ffffff' }}
                  title="Contraer los días de todos los meses para ver solo la lista resumida"
                >
                  <ChevronUp style={{ width: 13, height: 13 }} /> Contraer Todos
                </button>
              </div>
            </div>
          )}

          {/* TABLA DE PLANILLA ESTILO CUADERNO */}
          <div className="timesheet-table-wrap">
            <table className="timesheet-table" style={{ tableLayout: 'fixed', width: tableWidth, minWidth: '100%' }}>
              <colgroup>
                {columns.map(c => <col key={c.key} style={{ width: widthOf(c) }} />)}
              </colgroup>
              <tbody>
                {displayedMonths.map(m => {
                  const isCollapsed = collapsedMonths.includes(m.mes)
                  const isMonthLocked = Boolean(m.isPaid)
                  return (
                    <React.Fragment key={m.mes}>
                      {/* Encabezado del mes (Hacer clic para contraer/expandir) */}
                      <tr
                        className="ts-month-head"
                        style={{
                          background: isCollapsed ? '#f1f5f9' : '#ebf4fa',
                          borderTop: '3px solid var(--navy)',
                          cursor: 'pointer',
                          userSelect: 'none',
                          transition: 'background 0.15s ease'
                        }}
                        onClick={() => toggleMonthCollapse(m.mes)}
                        title={isCollapsed ? `Clic para desplegar los días de ${m.mesNombre}` : `Clic para contraer ${m.mesNombre}`}
                      >
                        <td colSpan={columnCount} style={{ padding: '10px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: 22,
                                height: 22,
                                borderRadius: 4,
                                background: 'var(--navy)',
                                color: '#ffffff'
                              }}>
                                {isCollapsed ? <ChevronDown style={{ width: 14, height: 14 }} /> : <ChevronUp style={{ width: 14, height: 14 }} />}
                              </span>
                              <span className="timesheet-month-tag" style={{ background: 'var(--navy)', color: '#fff', padding: '3px 10px', borderRadius: 4, fontWeight: 800, fontSize: 12 }}>
                                {m.mesNombre.toUpperCase()} {m.anio}
                              </span>
                              <strong style={{ color: 'var(--navy)', fontSize: 13 }}>
                                Planilla de horas trabajadas &bull; {m.marcaciones ?? m.weeks.reduce((a, b) => a + b.days.length, 0)} marcaciones
                              </strong>
                              {isMonthLocked && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#fff7ed', color: '#9a3412', border: '1px solid #fdba74', borderRadius: 6, padding: '3px 8px', fontSize: 10.5, fontWeight: 800 }} title="Todos los días registrados de este mes están en períodos pagados">
                                  <LockKeyhole style={{ width: 11, height: 11 }} /> PAGADO · BLOQUEADO
                                </span>
                              )}
                              {m.isPartiallyPaid && (
                                <span className="ui-chip" title="Algunos días de este mes ya están en períodos pagados (por ejemplo, semanas confirmadas)">
                                  <LockKeyhole /> Pagado en parte
                                </span>
                              )}
                              {Boolean(m.diasSinTarifa) && (
                                <span className="ui-chip warn" title="Configura las tarifas por día del trabajador">
                                  {m.diasSinTarifa} {m.diasSinTarifa === 1 ? 'día' : 'días'} sin tarifa
                                </span>
                              )}
                              {isCollapsed ? (
                                <span style={{ fontSize: 11, color: '#0284c7', fontWeight: 700, marginLeft: 4 }}>
                                  (Contraído &bull; Clic para ver días ▼)
                                </span>
                              ) : (
                                <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600, marginLeft: 4 }}>
                                  (Clic para contraer ▲)
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                              {/* Resumen rápido visible en la barra */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: '#0369a1', background: '#e0f2fe', padding: '4px 8px', borderRadius: 6, whiteSpace: 'nowrap' }}>
                                  {m.total_hora_mes}
                                </span>
                                <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--navy)', background: '#dcfce7', padding: '4px 10px', borderRadius: 6, whiteSpace: 'nowrap' }}>
                                  S/ {m.pago_total_mes.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>

                              <button
                                className="outline-btn btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handlePrintTicket(m)
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '5px 12px',
                                  fontSize: 11,
                                  fontWeight: 800,
                                  background: '#ffffff',
                                  border: '1.5px solid var(--navy)',
                                  color: 'var(--navy)',
                                  whiteSpace: 'nowrap',
                                  flexShrink: 0
                                }}
                                title={`Imprimir ticket térmico (80mm) de ${m.mesNombre}`}
                              >
                                <Printer style={{ width: 13, height: 13 }} /> Ticket
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>

                      {/* Semanas y días del mes (solo se muestran si NO está contraído) */}
                      {!isCollapsed && (
                        <>
                          {renderColumnHeader()}
                          {m.weeks.map(w => (
                            <React.Fragment key={w.weekKey}>
                              {w.days.map(d => {
                                const dayStyle = getDayStyle(d.dayName)
                                const currentRate: number | null = d.tarifa_por_hora ?? null
                                const isEditingThisRow = editingRateDayId === d.id
                                const pagoDia: number | null = d.pago_dia ?? null

                                return (
                                  <tr key={d.id} style={{ transition: 'background 0.1s ease' }}>
                                    <td style={{ borderLeft: `4px solid ${dayStyle.bar}`, padding: '10px 14px' }}>
                                      {/* Día con ancho fijo y fecha centrada: todas las fechas quedan en la misma línea */}
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <span style={{
                                          background: dayStyle.badgeBg,
                                          color: dayStyle.text,
                                          border: `1px solid ${dayStyle.border}`,
                                          padding: '2px 0',
                                          width: 82,
                                          textAlign: 'center',
                                          borderRadius: 6,
                                          fontWeight: 800,
                                          fontSize: 11,
                                          flexShrink: 0
                                        }}>
                                          {d.dayName}
                                        </span>
                                        <strong style={{ flex: 1, textAlign: 'center', fontSize: 13, color: 'var(--navy)', fontVariantNumeric: 'tabular-nums' }}>{d.fechaDisplay}</strong>
                                      </div>
                                    </td>
                                    {d.falta ? (
                                      <td colSpan={3} style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic' }}>No marcó (tenía horario este día)</td>
                                    ) : (
                                      <>
                                        <td style={{ fontFamily: 'monospace', fontSize: 13, ...(d.llegada_tarde ? { color: AMBER.text, fontWeight: 800 } : {}) }}>{d.hora_entrada}</td>
                                        <td style={{ fontFamily: 'monospace', fontSize: 13, ...(d.salida_temprano ? { color: AMBER.text, fontWeight: 800 } : {}) }}>{d.hora_salida}</td>
                                        <td>
                                          <strong style={{ fontSize: 13, color: '#165f80' }}>{d.total_hora_dia}</strong>
                                        </td>
                                      </>
                                    )}
                                    {showDiff && <td style={{ textAlign: 'center' }}><DayDiff tiempo={d.tiempo} /></td>}

                                    {/* COLUMNA PAGO POR HORA Y PAGO DEL DÍA PARA TRABAJADORES POR HORA */}
                                    {isHourlyWorker && (
                                      <>
                                        <td style={{ textAlign: 'center' }}>
                                          {!isEditingThisRow ? (
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                              <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#0369a1', fontSize: 13 }}>
                                                {currentRate != null ? `S/ ${currentRate.toFixed(2)}` : 'Sin tarifa'}
                                              </span>
                                              {d.locked ? (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#9a3412', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 4, padding: '2px 6px', fontSize: 10, fontWeight: 800 }} title="La tarifa no se puede editar porque este día ya fue pagado">
                                                  <LockKeyhole style={{ width: 10, height: 10 }} /> Bloqueado
                                                </span>
                                              ) : <button
                                                type="button"
                                                onClick={() => handleStartEditRate(d.id, currentRate ?? 0)}
                                                style={{
                                                  background: '#f1f5f9',
                                                  border: '1px solid #cbd5e1',
                                                  borderRadius: 4,
                                                  padding: '2px 6px',
                                                  cursor: 'pointer',
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  gap: 3,
                                                  fontSize: 10,
                                                  fontWeight: 700,
                                                  color: '#475569'
                                                }}
                                                title="Modificar precio por hora para este cálculo"
                                              >
                                                <Edit2 style={{ width: 10, height: 10 }} />
                                                Editar
                                              </button>
                                              }
                                            </div>
                                          ) : (
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>S/</span>
                                              <input
                                                type="number"
                                                step="0.5"
                                                min="1"
                                                value={editRateValue}
                                                onChange={e => setEditRateValue(e.target.value)}
                                                style={{
                                                  width: 58,
                                                  padding: '2px 4px',
                                                  borderRadius: 4,
                                                  border: '1.5px solid #0284c7',
                                                  fontSize: 12,
                                                  fontWeight: 800,
                                                  textAlign: 'center',
                                                  outline: 'none'
                                                }}
                                                autoFocus
                                              />
                                              <button
                                                type="button"
                                                onClick={() => handleConfirmRate(d.id)}
                                                disabled={savingRate}
                                                style={{
                                                  background: '#16a34a',
                                                  color: '#ffffff',
                                                  border: 'none',
                                                  borderRadius: 4,
                                                  padding: '3px 7px',
                                                  fontSize: 11,
                                                  fontWeight: 800,
                                                  cursor: 'pointer',
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  gap: 2
                                                }}
                                                title="Confirmar y guardar nueva tarifa"
                                              >
                                                <Check style={{ width: 11, height: 11 }} />
                                                Confirmar
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setEditingRateDayId(null)}
                                                disabled={savingRate}
                                                style={{
                                                  background: '#94a3b8',
                                                  color: '#ffffff',
                                                  border: 'none',
                                                  borderRadius: 4,
                                                  padding: '3px 6px',
                                                  fontSize: 11,
                                                  fontWeight: 700,
                                                  cursor: 'pointer'
                                                }}
                                                title="Cancelar edición"
                                              >
                                                ✕
                                              </button>
                                            </div>
                                          )}
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                          <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#15803d', fontSize: 13 }}>
                                            {pagoDia != null ? `S/ ${pagoDia.toFixed(2)}` : '—'}
                                          </span>
                                        </td>
                                      </>
                                    )}

                                    <td style={{ color: 'var(--muted)' }}>—</td>
                                    <td style={{ color: 'var(--muted)' }}>—</td>
                                  </tr>
                                )
                              })}

                              {/* Fila Subtotal Semana */}
                              <tr className="timesheet-week-row">
                                <td className="week-label" style={{ fontWeight: 800 }}>
                                  {w.weekLabel} (Subtotal)
                                </td>
                                <td style={{ color: '#8aa1b3' }}>—</td>
                                <td style={{ color: '#8aa1b3' }}>—</td>
                                <td style={{ color: '#8aa1b3' }}>—</td>
                                {showDiff && <td style={{ textAlign: 'center' }}><SumDiff minutes={w.tiempo_semana} /></td>}
                                {isHourlyWorker && (
                                  <>
                                    <td style={{ color: '#8aa1b3', textAlign: 'center' }}>—</td>
                                    <td style={{ textAlign: 'center', fontWeight: 800, color: '#15803d', fontFamily: 'monospace' }}>
                                      S/ {(w.pago_semana ?? 0).toFixed(2)}
                                    </td>
                                  </>
                                )}
                                <td>
                                  <span className="timesheet-week-badge">
                                    {w.total_hora_semana}
                                  </span>
                                </td>
                                <td style={{ color: '#8aa1b3' }}>—</td>
                              </tr>
                            </React.Fragment>
                          ))}

                          {/* Fila Total Mes */}
                          <tr className="timesheet-month-total-row">
                            <td colSpan={isHourlyWorker ? 4 : 3} style={{ fontWeight: 800, color: 'var(--navy)' }}>
                              TOTAL HORAS DEL MES · <span style={{ color: '#c0392b', letterSpacing: 0.5 }}>{m.mesNombre.toUpperCase()} {m.anio}</span>
                            </td>
                            <td style={{ textAlign: 'center', color: '#8898aa' }}>
                              {m.marcaciones ?? m.weeks.reduce((acc, w) => acc + w.days.length, 0)} días
                            </td>
                            {showDiff && <td style={{ textAlign: 'center' }} title="Saldo del mes según su horario"><SumDiff minutes={m.tiempo?.saldo} /></td>}
                            {isHourlyWorker && (
                              <td style={{ textAlign: 'center', color: '#8898aa' }}>
                                {m.totalHorasDecimal} hrs
                              </td>
                            )}
                            <td>
                              <span className="timesheet-week-badge" style={{ background: '#e0f2fe', color: '#0369a1' }}>
                                {m.total_hora_mes}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span className="timesheet-pay-badge" title="Monto liquidado">
                                  S/ {m.pago_total_mes.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                                <button
                                  onClick={() => handlePrintTicket(m)}
                                  className="outline-btn btn-sm"
                                  style={{ padding: '4px 8px', fontSize: 11, fontWeight: 700 }}
                                  title="Imprimir ticket térmico"
                                >
                                  <Printer style={{ width: 12, height: 12 }} /> Ticket
                                </button>
                              </div>
                            </td>
                          </tr>
                        </>
                      )}
                    </React.Fragment>
                  )
                })}

                {/* Si se seleccionaron más de 1 mes, mostrar fila consolidada */}
                {displayedMonths.length > 1 && (
                  <tr style={{ background: '#102f50', color: '#fff' }}>
                    <td colSpan={columnCount - 2} style={{ padding: '16px', color: '#fff', fontWeight: 800, fontSize: 14 }}>
                      GRAN TOTAL ({displayedMonths.length} MESES SELECCIONADOS)
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span style={{ background: 'rgba(255,255,255,0.2)', padding: '6px 12px', borderRadius: 6, fontWeight: 800 }}>
                        {computedSummary.totalHorasString}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                        <span style={{ background: 'var(--sky)', color: 'var(--navy)', padding: '6px 14px', borderRadius: 6, fontWeight: 900, fontSize: 14 }}>
                          S/ {computedSummary.totalPago.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <button
                          onClick={() => handlePrintTicket()}
                          className="outline-btn btn-sm"
                          style={{ background: '#ffffff', color: '#102f50', padding: '5px 10px', fontSize: 11, fontWeight: 800 }}
                        >
                          <Printer style={{ width: 12, height: 12 }} /> Ticket Total
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

    </div>
  )
}
