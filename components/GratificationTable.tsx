'use client'

import React, { useState, useEffect } from 'react'
import { Printer, FileText, X, CheckCircle, Eye, User } from 'lucide-react'
import { gratificationService, WorkerGratificationData } from '@/services/gratificationService'
import { printReceiptHtml } from '@/utils/printReceipt'
import { printTicketHtml } from '@/utils/printTicket'
import { companyBrand, companyDetailsHtml, companyTicketHeaderHtml, escapeCompany, useCompany } from '@/services/companyService'
import { numberToWordsEs } from '@/utils/numberToWords'
import { UnifiedViewHeader } from './UnifiedViewHeader'

interface GratificationTableProps {
  workerId: string | number
  workerName?: string
  employees?: any[]
  onSelectWorker?: (id: string) => void
}

export function GratificationTable({ workerId, workerName, employees = [], onSelectWorker }: GratificationTableProps) {
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | number>(workerId)
  const [data, setData] = useState<WorkerGratificationData | null>(null)
  const company = useCompany()
  const [loading, setLoading] = useState<boolean>(true)
  const [periodo, setPeriodo] = useState<string>('JULIO')
  const [anio, setAnio] = useState<number>(2026)
  const [showReceiptPreview, setShowReceiptPreview] = useState<boolean>(false)

  useEffect(() => {
    setSelectedWorkerId(workerId)
  }, [workerId])

  const loadData = async () => {
    setLoading(true)
    try {
      const res = await gratificationService.getWorkerGratification(selectedWorkerId, anio, periodo)
      setData(res)
    } catch (err) {
      console.error('Error al cargar gratificación:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [selectedWorkerId, anio, periodo])

  const displayName = workerName || data?.worker?.name || 'Trabajador'
  const fechaEmision = periodo === 'JULIO' ? `15 de Julio de ${anio}` : `15 de Diciembre de ${anio}`
  const voucherCode = `REC-GRAT-${anio}-00${data?.worker?.id || selectedWorkerId}`

  // Genera el código HTML oficial e institucional para impresión en A4
  const buildReceiptHtml = () => {
    if (!data) return ''
    const words = numberToWordsEs(data.roundedTotal)
    const modalidad = data.worker.tipo_pago === 'POR_HORAS' ? 'PAGO POR HORAS TRABAJADAS' : 'SUELDO FIJO MENSUAL'

    return `
      <div style="padding: 10px;">
        <!-- ENCABEZADO INSTITUCIONAL -->
        <table style="width: 100%; border-bottom: 2.5px solid #102f50; padding-bottom: 8px; margin-bottom: 12px;">
          <tr>
            <td style="vertical-align: top;">
              <h1 style="margin: 0; font-size: 18pt; font-weight: 900; color: #102f50; letter-spacing: 0.5px;">${escapeCompany(company.razonSocial.toUpperCase())}</h1>
              <div style="font-size: 9pt; color: #475569; margin-top: 3px; line-height: 1.3;">
                ${companyDetailsHtml(company) ? `${companyDetailsHtml(company)}<br/>` : ''}
                Régimen Laboral de la Actividad Privada (D.Leg. 728 / Ley 27735)
              </div>
            </td>
            <td style="width: 240px; vertical-align: top; text-align: right;">
              <div style="border: 2px solid #102f50; border-radius: 6px; padding: 6px 12px; background: #f8fafc;">
                <div style="font-size: 8.5pt; font-weight: 800; color: #102f50; text-transform: uppercase;">RECIBO DE GRATIFICACIÓN</div>
                <div style="font-size: 13pt; font-weight: 900; color: #2f6690; font-family: monospace; margin: 2px 0;">${voucherCode}</div>
                <div style="font-size: 8pt; color: #64748b;">Semestre ${data.periodoLabel}</div>
              </div>
            </td>
          </tr>
        </table>

        <!-- TÍTULO DEL DOCUMENTO -->
        <div style="text-align: center; margin: 10px 0 14px 0; border-bottom: 1px solid #102f50; padding-bottom: 6px;">
          <h2 style="margin: 0; font-size: 12pt; font-weight: 900; color: #102f50; letter-spacing: 0.5px;">BOLETA DE LIQUIDACIÓN Y PAGO DE GRATIFICACIÓN LEGAL</h2>
          <span style="font-size: 8pt; color: #475569; font-weight: 600;">Conforme a la Ley N° 27735 y su Reglamento D.S. N° 005-2002-TR</span>
        </div>

        <!-- DATOS DEL TRABAJADOR -->
        <div style="border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; padding: 8px 12px; margin-bottom: 12px; font-size: 8.5pt;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 3px 0; width: 50%;">
                <span style="color: #64748b; font-weight: 700;">APELLIDOS Y NOMBRES:</span>
                <strong style="color: #0f172a; margin-left: 6px;">${displayName.toUpperCase()}</strong>
              </td>
              <td style="padding: 3px 0; width: 50%;">
                <span style="color: #64748b; font-weight: 700;">DOC. DE IDENTIDAD:</span>
                <strong style="color: #0f172a; margin-left: 6px;">DNI ${data.worker.dni}</strong>
              </td>
            </tr>
            <tr>
              <td style="padding: 3px 0;">
                <span style="color: #64748b; font-weight: 700;">PUESTO / CARGO:</span>
                <strong style="color: #0f172a; margin-left: 6px;">${(data.worker.cargo || 'PERSONAL').toUpperCase()}</strong>
              </td>
              <td style="padding: 3px 0;">
                <span style="color: #64748b; font-weight: 700;">MODALIDAD DE PAGO:</span>
                <strong style="color: #0f172a; margin-left: 6px;">${modalidad}</strong>
              </td>
            </tr>
            <tr>
              <td style="padding: 3px 0;">
                <span style="color: #64748b; font-weight: 700;">PERÍODO COMPUTABLE:</span>
                <strong style="color: #0f172a; margin-left: 6px;">${data.periodoLabel} ${data.anio} (6 MESES)</strong>
              </td>
              <td style="padding: 3px 0;">
                <span style="color: #64748b; font-weight: 700;">FECHA DE EMISIÓN:</span>
                <strong style="color: #0f172a; margin-left: 6px;">${fechaEmision}</strong>
              </td>
            </tr>
          </table>
        </div>

        <!-- TABLA DE DESGLOSE DE LOS 6 MESES -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 8.5pt;">
          <thead>
            <tr>
              <th style="padding: 7px 9px; border: 1px solid #cbd5e1; background: #eef3f8; color: #102f50; font-size: 7.5pt; text-transform: uppercase; font-weight: 800; text-align: left;">MES COMPUTABLE</th>
              <th style="padding: 7px 9px; border: 1px solid #cbd5e1; background: #eef3f8; color: #102f50; font-size: 7.5pt; text-transform: uppercase; font-weight: 800; text-align: center;">PAGO POR HORA / BASE</th>
              <th style="padding: 7px 9px; border: 1px solid #cbd5e1; background: #eef3f8; color: #102f50; font-size: 7.5pt; text-transform: uppercase; font-weight: 800; text-align: center;">HORAS TRABAJADAS</th>
              <th style="padding: 7px 9px; border: 1px solid #cbd5e1; background: #eef3f8; color: #102f50; font-size: 7.5pt; text-transform: uppercase; font-weight: 800; text-align: center;">TOTAL DEVENGADO</th>
              <th style="padding: 7px 9px; border: 1px solid #cbd5e1; background: #eef3f8; color: #102f50; font-size: 7.5pt; text-transform: uppercase; font-weight: 800; text-align: center; background: #e2ecf5; color: #2f6690;">GRATIFICACIÓN (1/6)</th>
            </tr>
          </thead>
          <tbody>
            ${data.rows.map((r: any, i: number) => `
              <tr style="background: ${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                <td style="padding: 6px 9px; border: 1px solid #cbd5e1; text-align: left; font-weight: 700; color: #102f50;">${r.mes}</td>
                <td style="padding: 6px 9px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace;">${r.tarifa_hora > 0 ? `S/. ${r.tarifa_hora.toFixed(2)}` : `S/. ${r.pago_base_mes.toFixed(2)}`}</td>
                <td style="padding: 6px 9px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-weight: 600;">${r.horas_trabajadas}</td>
                <td style="padding: 6px 9px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-weight: 700;">S/. ${r.pago_base_mes.toFixed(2)}</td>
                <td style="padding: 6px 9px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-weight: 800; color: #2f6690; background: #f5f9fc;">S/. ${r.gratificacion_mes.toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr style="background: #f1f5f9;">
              <td colspan="4" style="padding: 7px 9px; border: 1px solid #cbd5e1; text-align: right; font-weight: 700; color: #102f50; text-transform: uppercase;">
                SUBTOTAL GRATIFICACIÓN:
              </td>
              <td style="padding: 7px 9px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-weight: 800; font-size: 9.5pt; color: #102f50;">
                S/. ${data.total.toFixed(2)}
              </td>
            </tr>
            <tr>
              <td colspan="4" style="padding: 8px 9px; border: 1px solid #cbd5e1; border-top: 2px solid #2f6690; background: #e8f0f7; color: #102f50; text-align: right; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
                TOTAL NETO A PAGAR (REDONDEO DE LEY):
              </td>
              <td style="padding: 8px 9px; border: 1px solid #cbd5e1; border-top: 2px solid #2f6690; text-align: center; font-family: monospace; font-weight: 900; font-size: 11pt; color: #102f50; background: #dce8f2;">
                S/. ${data.roundedTotal.toFixed(2)}
              </td>
            </tr>
          </tfoot>
        </table>

        <!-- MONTO EN LETRAS -->
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 6px 10px; margin-bottom: 12px; font-size: 8.5pt;">
          <span style="color: #64748b; font-weight: 700;">SON:</span>
          <strong style="color: #0f172a; margin-left: 6px;">${words}</strong>
        </div>

        <!-- DECLARACIÓN JURADA DE CONFORMIDAD -->
        <div style="border: 1.5px dashed #475569; border-radius: 6px; padding: 8px 12px; margin-bottom: 16px; background: #ffffff;">
          <div style="font-size: 8pt; font-weight: 800; color: #102f50; text-transform: uppercase; margin-bottom: 3px;">
            DECLARACIÓN JURADA DE CONFORMIDAD Y RECEPCIÓN:
          </div>
          <p style="margin: 0; font-style: italic; font-size: 8.5pt; line-height: 1.45; color: #1e293b;">
            &ldquo;${data.receiptText} Manifiesto recibir dicho importe a mi total satisfacción y entera conformidad en dinero efectivo o abono en cuenta bancaria, dejando constancia de que no existe reclamo posterior alguno por dicho concepto laboral correspondiente a este semestre legal.&rdquo;
          </p>
        </div>

        <!-- FIRMAS Y HUELLA DACTILAR -->
        <table style="width: 100%; margin-top: 18px; page-break-inside: avoid;">
          <tr>
            <td style="width: 50%; text-align: center; vertical-align: top; padding: 0 20px;">
              <div style="width: 75%; border-top: 1.5px solid #1e293b; margin: 0 auto 5px auto;"></div>
              <strong style="font-size: 9.5pt; color: #102f50; display: block;">${displayName.toUpperCase()}</strong>
              <div style="font-size: 8pt; color: #475569;">DNI N° ${data.worker.dni}</div>
              <div style="font-size: 8pt; font-weight: 800; color: #102f50; margin-top: 2px;">FIRMA DEL TRABAJADOR</div>
              <div style="width: 60px; height: 68px; border: 1px dashed #64748b; border-radius: 4px; margin: 6px auto 0 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 6.5pt; color: #64748b; text-align: center;">
                <span>HUELLA DACTILAR</span>
                <span style="font-size: 5.5pt;">(Índice Derecho)</span>
              </div>
            </td>
            <td style="width: 50%; text-align: center; vertical-align: top; padding: 0 20px;">
              <div style="width: 75%; border-top: 1.5px solid #1e293b; margin: 0 auto 5px auto;"></div>
              <strong style="font-size: 9.5pt; color: #102f50; display: block;">${escapeCompany(company.razonSocial.toUpperCase())}</strong>
              ${company.ruc ? `<div style="font-size: 8pt; color: #475569;">R.U.C. ${escapeCompany(company.ruc)}</div>` : ''}
              <div style="font-size: 8pt; font-weight: 800; color: #102f50; margin-top: 2px;">ADMINISTRACIÓN / EMPLEADOR</div>
              <div style="margin-top: 18px; font-size: 8pt; color: #64748b; font-style: italic;">
                [ Sello y Firma Autorizada ]
              </div>
            </td>
          </tr>
        </table>

        <!-- PIE DE PÁGINA FORMAL -->
        <div style="margin-top: 16px; padding-top: 6px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 7.5pt; color: #64748b;">
          <span>Original: Empleador &bull; Copia: Trabajador</span>
          <span>Sistema de Recursos Humanos ${escapeCompany(companyBrand(company).toUpperCase())} &bull; Validez Legal D.S. N° 005-2002-TR</span>
        </div>
      </div>
    `
  }

  const buildTicketHtml = () => {
    if (!data) return ''
    const words = numberToWordsEs(data.roundedTotal)
    const modalidad = data.worker.tipo_pago === 'POR_HORAS' ? 'POR HORAS' : 'SUELDO FIJO'

    return `
      <div class="ticket-header">
        ${companyTicketHeaderHtml(company)}
        <div class="ticket-divider"></div>
        <div class="ticket-title">TICKET DE GRATIFICACIÓN</div>
        <div class="ticket-sub">SEMESTRE: <strong>${data.periodoLabel.toUpperCase()} ${data.anio}</strong></div>
      </div>

      <div class="ticket-divider"></div>

      <div class="ticket-info-row">
        <span>TRABAJADOR:</span>
        <strong>${displayName.toUpperCase()}</strong>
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

      <div class="ticket-divider"></div>

      <table class="ticket-table">
        <thead>
          <tr>
            <th>MES</th>
            <th style="text-align: right;">BASE / HRS</th>
            <th style="text-align: right;">1/6 GRAT.</th>
          </tr>
        </thead>
        <tbody>
          ${data.rows.map((r: any) => `
            <tr>
              <td>${r.mes}</td>
              <td style="text-align: right;">S/ ${r.pago_base_mes.toFixed(2)}</td>
              <td style="text-align: right;">S/ ${r.gratificacion_mes.toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="ticket-total-row">
        <span>TOTAL A PAGAR:</span>
        <span>S/ ${data.roundedTotal.toFixed(2)}</span>
      </div>

      <div class="ticket-words">SON: ${words.toUpperCase()}</div>

      <div class="ticket-signature-zone">
        <div class="ticket-signature-line"></div>
        <div style="font-size: 9px; font-weight: bold;">FIRMA DEL TRABAJADOR</div>
        <div style="font-size: 8px; color: #555;">DNI: ${data.worker.dni}</div>
      </div>

      <div class="ticket-footer">
        <div class="ticket-divider"></div>
        Emisión: ${fechaEmision}<br/>
        ¡Gratificación Legal Semestral Ley N° 27735!
      </div>
    `
  }

  const handlePrintTicket = () => {
    const html = buildTicketHtml()
    printTicketHtml(html, `Ticket_Gratificacion_${displayName.replace(/\s+/g, '_')}`)
  }

  const handlePrint = () => {
    const html = buildReceiptHtml()
    printReceiptHtml(html, `Recibo_Gratificacion_${displayName.replace(/\s+/g, '_')}_${periodo}_${anio}`)
  }

  if (loading) {
    return (
      <div className="card text-center" style={{ padding: '2.5rem', background: '#fff' }}>
        <div className="spinner" style={{ margin: '0 auto 1rem auto' }} />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
          Cargando cálculo de gratificación semestral desde la base de datos...
        </p>
      </div>
    )
  }

  if (!data || !data.rows || data.rows.length === 0) {
    return (
      <div className="card text-center" style={{ padding: '2.5rem', background: '#fff' }}>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
          No se encontraron registros de gratificación para este período.
        </p>
        <button className="btn btn-secondary btn-sm" onClick={loadData}>
          Reintentar
        </button>
      </div>
    )
  }

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* BARRA SUPERIOR UNIFICADA: SELECTOR DE TRABAJADOR + PERÍODO + ACCIONES */}
      <UnifiedViewHeader
        employees={employees}
        selectedWorkerId={String(selectedWorkerId)}
        onSelectWorker={id => {
          setSelectedWorkerId(id)
          onSelectWorker?.(id)
        }}
      >
        <select
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value)}
          style={{
            padding: '7px 12px',
            borderRadius: 8,
            border: '1.5px solid #cbd5e1',
            fontSize: 13,
            fontWeight: 700,
            color: 'var(--navy)',
            background: '#f8fafc',
            cursor: 'pointer'
          }}
        >
          <option value="JULIO">Enero a Junio (Pago Julio)</option>
          <option value="DICIEMBRE">Julio a Diciembre (Pago Diciembre)</option>
        </select>

        <select
          value={anio}
          onChange={(e) => setAnio(Number(e.target.value))}
          style={{
            padding: '7px 12px',
            borderRadius: 8,
            border: '1.5px solid #cbd5e1',
            fontSize: 13,
            fontWeight: 700,
            color: 'var(--navy)',
            background: '#f8fafc',
            cursor: 'pointer'
          }}
        >
          <option value={2026}>2026</option>
          <option value={2025}>2025</option>
        </select>

        {/* BOTÓN IMPRIMIR FORMATO TICKET SIMPLE (80MM) */}
        <button
          onClick={handlePrintTicket}
          className="primary-btn btn-sm"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: '#102f50',
            color: '#fff',
            fontWeight: 700,
            padding: '8px 14px',
            fontSize: 12,
            borderRadius: 8
          }}
          title="Imprimir comprobante en formato Ticket Térmico 80mm"
        >
          <Printer style={{ width: 14, height: 14 }} />
          Imprimir Ticket (80mm)
        </button>

        {/* BOTÓN VISTA PREVIA DEL FORMATO A4 */}
        <button
          onClick={() => setShowReceiptPreview(true)}
          className="outline-btn btn-sm"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontWeight: 700,
            padding: '8px 14px',
            fontSize: 12,
            borderRadius: 8
          }}
          title="Ver formato oficial A4"
        >
          <Eye style={{ width: 14, height: 14 }} />
          Ver Formato A4
        </button>
      </UnifiedViewHeader>

      {/* PLANILLA OFICIAL DE GRATIFICACIÓN */}
      <div style={{
        background: '#ffffff',
        borderRadius: 12,
        boxShadow: '0 4px 20px rgba(16, 47, 80, 0.06)',
        border: '2px solid #e2e8f0',
        overflow: 'hidden'
      }}>
        {/* ENCABEZADO OFICIAL DE GRATIFICACIÓN */}
        <div style={{
          background: '#f5f9fc',
          color: 'var(--navy)',
          borderBottom: '1px solid #e2e8f0',
          boxShadow: 'inset 4px 0 0 #2f6690',
          padding: '18px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12
        }}>
          <div>
            <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, color: '#64748b', fontWeight: 700 }}>
              Planilla Oficial Semestral &bull; Ley N° 27735
            </span>
            <h2 style={{ margin: '4px 0 0 0', fontSize: 20, fontWeight: 900 }}>
              {data.worker.name} &bull; GRATIFICACIÓN {data.periodoLabel.toUpperCase()} {data.anio}
            </h2>
            <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
              Cargo: <strong>{data.worker.cargo || 'Personal'}</strong> &bull; Modalidad: <strong>{data.worker.tipo_pago === 'POR_HORAS' ? 'Pago por Horas' : 'Sueldo Fijo Mensual'}</strong> &bull; DNI {data.worker.dni}
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', fontWeight: 700, letterSpacing: 0.5 }}>
              Total Gratificación a Pagar
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, color: 'var(--navy)', fontFamily: 'monospace' }}>
              S/ {data.roundedTotal.toFixed(2)}
            </div>
            <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
              Redondeo de ley ({data.periodoLabel})
            </div>
          </div>
        </div>

        {/* CONTENIDO: TABLA Y FIRMA */}
        <div style={{ padding: '24px' }}>
          {/* TABLA DE GRATIFICACIÓN SEMESTRAL */}
          <div style={{ overflowX: 'auto', marginBottom: 20, borderRadius: 8, border: '1.5px solid #cbd5e1' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'center' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', color: '#475569', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: '1px solid #cbd5e1' }}>
                  <th style={{ padding: '12px 14px', textAlign: 'left', borderRight: '1px solid #e2e8f0' }}>
                    Mes Computable
                  </th>
                  <th style={{ padding: '12px 14px', borderRight: '1px solid #e2e8f0' }}>
                    Tarifa Base / Hora
                  </th>
                  <th style={{ padding: '12px 14px', borderRight: '1px solid #e2e8f0' }}>
                    Horas Asistidas
                  </th>
                  <th style={{ padding: '12px 14px', borderRight: '1px solid #e2e8f0' }}>
                    Total Devengado Mes
                  </th>
                  <th style={{ padding: '12px 14px', background: '#e8f0f7', color: '#2f6690', fontWeight: 900 }}>
                    Gratificación (1/6)
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row: any, idx: number) => (
                  <tr
                    key={idx}
                    style={{
                      background: idx % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderBottom: '1px solid #e2e8f0',
                      fontSize: 13,
                      fontWeight: 500,
                      color: '#1e293b'
                    }}
                  >
                    <td style={{ padding: '11px 14px', textAlign: 'left', fontWeight: 800, color: 'var(--navy)', borderRight: '1px solid #e2e8f0' }}>
                      {row.mes}
                    </td>
                    <td style={{ padding: '11px 14px', borderRight: '1px solid #e2e8f0', fontFamily: 'monospace', fontWeight: 600 }}>
                      {row.tarifa_hora > 0 ? `S/ ${row.tarifa_hora.toFixed(2)}` : `S/ ${row.pago_base_mes.toFixed(2)}`}
                    </td>
                    <td style={{ padding: '11px 14px', borderRight: '1px solid #e2e8f0', fontFamily: 'monospace', fontWeight: 600, color: '#475569' }}>
                      {row.horas_trabajadas} hrs
                    </td>
                    <td style={{ padding: '11px 14px', borderRight: '1px solid #e2e8f0', fontFamily: 'monospace', fontWeight: 700, color: '#102f50' }}>
                      S/ {row.pago_base_mes.toFixed(2)}
                    </td>
                    <td style={{ padding: '11px 14px', fontFamily: 'monospace', fontWeight: 800, color: '#2f6690', background: '#f5f9fc' }}>
                      S/ {row.gratificacion_mes.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: '#f1f5f9', borderTop: '2px solid #cbd5e1', fontSize: 13 }}>
                  <td colSpan={4} style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 800, color: 'var(--navy)', textTransform: 'uppercase' }}>
                    Subtotal Gratificación Semestral (1/6 devengado):
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center', fontWeight: 800, fontSize: 15, color: '#475569', background: '#eef4f9', fontFamily: 'monospace' }}>
                    S/ {data.total.toFixed(2)}
                  </td>
                </tr>
                <tr style={{ background: '#e8f0f7', color: 'var(--navy)', fontSize: 13, borderTop: '2px solid #2f6690' }}>
                  <td colSpan={4} style={{ padding: '14px 14px', textAlign: 'right', fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    Monto Neto a Pagar (Redondeo Legal):
                  </td>
                  <td style={{ padding: '14px 14px', textAlign: 'center', fontWeight: 900, fontSize: 18, color: 'var(--navy)', background: '#dce8f2', fontFamily: 'monospace' }}>
                    S/ {data.roundedTotal.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* MONTO EN LETRAS Y CONSTANCIA */}
          <div style={{
            background: '#f8fafc',
            border: '1.5px dashed #cbd5e1',
            borderRadius: 8,
            padding: '16px 20px',
            marginBottom: 20
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Constancia de Conformidad Laboral
              </span>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>
                SON: {numberToWordsEs(data.roundedTotal).toUpperCase()}
              </span>
            </div>
            <p style={{ margin: 0, fontStyle: 'italic', fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
              &ldquo;{data.receiptText}&rdquo;
            </p>
          </div>

          {/* FIRMAS */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: 24,
            paddingTop: 16,
            borderTop: '1px solid #e2e8f0',
            textAlign: 'center'
          }}>
            <div>
              <div style={{ borderBottom: '1.5px solid #475569', width: '70%', margin: '0 auto 8px auto' }} />
              <div style={{ fontWeight: 800, color: 'var(--navy)', fontSize: 13 }}>{displayName.toUpperCase()}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>Firma del Trabajador &bull; DNI {data.worker.dni}</div>
            </div>
            <div>
              <div style={{ borderBottom: '1.5px solid #475569', width: '70%', margin: '0 auto 8px auto' }} />
              <div style={{ fontWeight: 800, color: 'var(--navy)', fontSize: 13 }}>{company.razonSocial.toUpperCase()}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>Firma y Sello del Empleador</div>
            </div>
          </div>
        </div>
      </div>
    </div>

      {/* ========================================================================= */}
      {/* MODAL DE VISTA PREVIA DEL FORMATO FORMAL DE RECIBO A4                     */}
      {/* ========================================================================= */}
      {showReceiptPreview && (
        <div className="modal-overlay print-active-overlay" style={{ zIndex: 9999 }}>
          <div className="modal-dialog receipt-preview-dialog">
            <div className="modal-header no-print">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <FileText style={{ color: '#102f50', width: 22, height: 22 }} />
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: '#102f50', fontWeight: 800 }}>
                    Formato Oficial: Boleta y Recibo de Gratificación Legal
                  </h3>
                  <small style={{ color: '#64748b' }}>
                    Documento formal de conformidad laboral listo para imprimir en tamaño A4 o guardar en PDF
                  </small>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={handlePrint}
                  style={{ background: '#102f50', padding: '6px 14px', fontSize: 13, fontWeight: 700 }}
                >
                  <Printer style={{ width: 15, height: 15 }} /> Mandar a Imprimir
                </button>
                <button
                  type="button"
                  className="modal-close"
                  onClick={() => setShowReceiptPreview(false)}
                  title="Cerrar vista previa"
                >
                  <X />
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ background: '#f1f5f9', padding: '20px' }}>
              {/* HOJA DE RECIBO FORMAL A4 (DOCUMENTO REAL) */}
              <div className="printable-receipt-sheet" dangerouslySetInnerHTML={{ __html: buildReceiptHtml() }} />
            </div>

            <div className="modal-footer no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '14px 20px', borderTop: '1px solid #e2e8f0' }}>
              <button
                type="button"
                className="outline-btn"
                onClick={() => setShowReceiptPreview(false)}
              >
                Cerrar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={handlePrint}
                style={{ background: '#102f50', minWidth: 160, fontWeight: 700 }}
              >
                <Printer style={{ width: 15, height: 15 }} /> Imprimir / Guardar PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
