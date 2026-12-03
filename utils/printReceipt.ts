/**
 * Imprime un documento con formato oficial A4 de manera 100% aislada
 * evitando problemas de estilos globales o modales ocultos.
 */
export function printReceiptHtml(htmlContent: string, title: string = 'Recibo Oficial') {
  if (typeof window === 'undefined') return

  // Creamos un iframe invisible en el documento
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
      size: A4 portrait;
      margin: 12mm 15mm 12mm 15mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #0f172a !important;
      font-family: Arial, Helvetica, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 11pt;
      line-height: 1.4;
    }
    .print-sheet {
      width: 100%;
      max-width: 100%;
      margin: 0 auto;
      background: #ffffff;
      padding: 0;
    }
    .header-table {
      width: 100%;
      border-bottom: 2.5px solid #102f50;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .company-title {
      font-size: 16pt;
      font-weight: 800;
      color: #102f50;
      margin: 0;
      letter-spacing: 0.5px;
    }
    .company-sub {
      font-size: 8.5pt;
      color: #475569;
      margin: 2px 0 0 0;
      line-height: 1.3;
    }
    .voucher-box {
      border: 1.5px solid #102f50;
      border-radius: 6px;
      padding: 6px 12px;
      text-align: right;
      background: #f8fafc;
    }
    .voucher-title {
      font-size: 8pt;
      font-weight: 800;
      color: #102f50;
      text-transform: uppercase;
      margin: 0;
    }
    .voucher-num {
      font-size: 11pt;
      font-weight: 800;
      color: #0284c7;
      font-family: monospace;
      margin: 2px 0 0 0;
    }
    .doc-headline {
      text-align: center;
      margin: 10px 0 14px 0;
      border-bottom: 1px solid #102f50;
      padding-bottom: 6px;
    }
    .doc-headline h2 {
      margin: 0;
      font-size: 12pt;
      font-weight: 900;
      color: #102f50;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .doc-headline span {
      font-size: 8pt;
      color: #475569;
      font-weight: 600;
      display: block;
      margin-top: 2px;
    }
    .info-box {
      width: 100%;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      padding: 8px 12px;
      margin-bottom: 12px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px 20px;
      font-size: 8.5pt;
    }
    .info-item {
      display: flex;
      gap: 6px;
    }
    .info-label {
      color: #64748b;
      font-weight: 700;
      white-space: nowrap;
    }
    .info-val {
      color: #0f172a;
      font-weight: 800;
    }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 8.5pt;
    }
    .data-table th {
      background: #102f50 !important;
      color: #ffffff !important;
      font-weight: 800;
      padding: 6px 8px;
      border: 1px solid #102f50;
      text-align: center;
      font-size: 8pt;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .data-table td {
      padding: 5px 8px;
      border: 1px solid #cbd5e1;
      text-align: center;
      color: #1e293b;
    }
    .data-table tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    .data-table tfoot td {
      font-weight: 800;
      padding: 6px 8px;
      border: 1px solid #102f50;
    }
    .amount-words-box {
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 6px 10px;
      margin-bottom: 10px;
      font-size: 8.5pt;
    }
    .declaration-card {
      background: #ffffff;
      border: 1.5px dashed #475569;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 14px;
    }
    .declaration-card strong {
      display: block;
      font-size: 8pt;
      font-weight: 800;
      color: #102f50;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .declaration-card p {
      margin: 0;
      font-style: italic;
      font-size: 8.5pt;
      line-height: 1.45;
      color: #1e293b;
    }
    .signatures-container {
      width: 100%;
      margin-top: 18px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 30px;
      text-align: center;
      page-break-inside: avoid;
    }
    .signature-box {
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .sign-line {
      width: 75%;
      border-top: 1.5px solid #1e293b;
      margin-bottom: 4px;
    }
    .fingerprint-frame {
      width: 58px;
      height: 65px;
      border: 1px dashed #64748b;
      border-radius: 4px;
      margin-top: 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-size: 6.5pt;
      color: #64748b;
      text-align: center;
      padding: 2px;
    }
    .footer-note {
      margin-top: 14px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 7.5pt;
      color: #64748b;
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
        <div class="print-sheet">
          ${htmlContent}
        </div>
      </body>
    </html>
  `)
  doc.close()

  // Forzar impresión una vez cargado el iframe
  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()

    // Limpieza después de imprimir
    setTimeout(() => {
      try {
        document.body.removeChild(iframe)
      } catch (e) {
        // Ignorar si ya fue removido
      }
    }, 2000)
  }, 250)
}
