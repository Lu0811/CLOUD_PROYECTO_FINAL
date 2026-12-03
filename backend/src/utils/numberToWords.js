// Monto en letras para recibos: 1116 → "UN MIL CIENTO DIECISÉIS CON 00/100".
// Cubre hasta 999 999,99 (de sobra para sueldos y gratificaciones).

const UNIDADES = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE']
const DIEZ_A_DIECINUEVE = ['DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE']
const VEINTI = ['VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE']
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA']
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS']

function hasta99(n) {
  if (n < 10) return UNIDADES[n]
  if (n < 20) return DIEZ_A_DIECINUEVE[n - 10]
  if (n < 30) return VEINTI[n - 20]
  const u = n % 10
  return u ? `${DECENAS[Math.floor(n / 10)]} Y ${UNIDADES[u]}` : DECENAS[n / 10]
}

function hasta999(n) {
  if (n === 100) return 'CIEN'
  const c = Math.floor(n / 100)
  return [CENTENAS[c], hasta99(n % 100)].filter(Boolean).join(' ')
}

export function numberToWordsEs(amount) {
  const value = Math.round(Math.abs(Number(amount) || 0) * 100)
  const enteros = Math.floor(value / 100)
  const centimos = String(value % 100).padStart(2, '0')
  let letras
  if (enteros === 0) letras = 'CERO'
  else {
    const miles = Math.floor(enteros / 1000)
    const resto = enteros % 1000
    letras = [miles === 0 ? '' : miles === 1 ? 'UN MIL' : `${hasta999(miles)} MIL`, hasta999(resto)].filter(Boolean).join(' ')
  }
  return `${letras} CON ${centimos}/100`
}
