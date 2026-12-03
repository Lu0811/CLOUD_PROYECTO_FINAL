// Descarga de archivos CSV que Excel en español abre directo en columnas:
// separador punto y coma, BOM UTF-8 (tildes y ñ correctas) y saltos de línea de Windows.

type Cell = string | number | null | undefined

function escapeCell(value: Cell) {
  const text = value == null ? '' : String(value)
  return /[";\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Arma el texto CSV (útil para pruebas). */
export function toCsv(rows: Cell[][]) {
  return rows.map(r => r.map(escapeCell).join(';')).join('\r\n')
}

/** Descarga las filas como un .csv listo para Excel. */
export function downloadCsv(fileName: string, rows: Cell[][]) {
  const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** Nombre de archivo sin tildes ni espacios: "Ana Lucía Torres" → "Ana_Lucia_Torres". */
export function fileSafe(text: string) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')
}
