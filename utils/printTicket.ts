/**
 * Impresión de comprobantes en FORMATO TICKET TÉRMICO (80mm / papel continuo)
 * Súper sencillo, directo y limpio para boletas y recibos.
 */
export function printTicketHtml(ticketContent: string, title: string = 'Ticket de Pago') {
  if (typeof window === 'undefined') return

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.style.opacity = '0'
  iframe.style.pointerEvents = 'none'
  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc) {
    window.print()
    return
  }

  const printStyles = `
    @page {
      size: 80mm auto;
      margin: 4mm 5mm 6mm 5mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #000000 !important;
      font-family: 'Courier New', Courier, monospace, Arial, sans-serif;
      font-size: 11px;
      line-height: 1.35;
      width: 72mm;
      max-width: 72mm;
      margin: 0 auto;
    }
    .ticket-container {
      width: 100%;
      padding: 4px 0;
    }
    .ticket-header {
      text-align: center;
      margin-bottom: 8px;
    }
    .ticket-brand {
      font-size: 14px;
      font-weight: 900;
      letter-spacing: 1px;
      margin: 0;
      text-transform: uppercase;
    }
    .ticket-sub {
      font-size: 9.5px;
      margin: 2px 0;
    }
    .ticket-divider {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .ticket-double-divider {
      border-top: 2px solid #000;
      margin: 6px 0;
    }
    .ticket-title {
      text-align: center;
      font-size: 12px;
      font-weight: 800;
      margin: 4px 0;
      text-transform: uppercase;
    }
    .ticket-info-row {
      display: flex;
      justify-content: space-between;
      margin: 2px 0;
      font-size: 10px;
    }
    .ticket-info-row strong {
      font-weight: 700;
    }
    .ticket-table {
      width: 100%;
      border-collapse: collapse;
      margin: 6px 0;
      font-size: 10px;
    }
    .ticket-table th {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 4px 2px;
      text-align: left;
      font-weight: 800;
    }
    .ticket-table td {
      padding: 3px 2px;
      vertical-align: top;
    }
    .ticket-total-row {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
      font-weight: 900;
      margin: 6px 0 3px 0;
      border-top: 1px solid #000;
      border-bottom: 2px solid #000;
      padding: 4px 0;
    }
    .ticket-words {
      font-size: 9px;
      font-style: italic;
      margin: 4px 0;
      line-height: 1.25;
    }
    .ticket-signature-zone {
      margin-top: 25px;
      text-align: center;
    }
    .ticket-signature-line {
      width: 75%;
      border-top: 1px dashed #000;
      margin: 0 auto 4px auto;
    }
    .ticket-footer {
      text-align: center;
      font-size: 8.5px;
      margin-top: 12px;
    }
  `

  doc.open()
  doc.write(`
    <!DOCTYPE html>
    <html lang="es">
      <head>
        <meta charset="utf-8" />
        <title>${title}</title>
        <style>${printStyles}</style>
      </head>
      <body>
        <div class="ticket-container">
          ${ticketContent}
        </div>
      </body>
    </html>
  `)
  doc.close()

  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()

    setTimeout(() => {
      try {
        document.body.removeChild(iframe)
      } catch (e) {}
    }, 2000)
  }, 250)
}
