/**
 * Convierte un número decimal a su representación literal en letras en castellano (Soles)
 * Ejemplo: 1116.00 -> "UN MIL CIENTO DIECISÉIS CON 00/100 SOLES"
 */
export function numberToWordsEs(amount: number): string {
  if (isNaN(amount) || amount === null || amount === undefined) return 'CERO CON 00/100 SOLES'

  const enteros = Math.floor(Math.abs(amount))
  const centavos = Math.round((Math.abs(amount) - enteros) * 100)
  const centavosStr = centavos.toString().padStart(2, '0')

  function unidades(num: number): string {
    switch (num) {
      case 1: return 'UN'
      case 2: return 'DOS'
      case 3: return 'TRES'
      case 4: return 'CUATRO'
      case 5: return 'CINCO'
      case 6: return 'SEIS'
      case 7: return 'SIETE'
      case 8: return 'OCHO'
      case 9: return 'NUEVE'
      default: return ''
    }
  }

  function decenasY(strSin: string, numUnidades: number): string {
    if (numUnidades > 0) return `${strSin} Y ${unidades(numUnidades)}`
    return strSin
  }

  function decenas(num: number): string {
    const dec = Math.floor(num / 10)
    const uni = num - (dec * 10)
    switch (dec) {
      case 1:
        switch (uni) {
          case 0: return 'DIEZ'
          case 1: return 'ONCE'
          case 2: return 'DOCE'
          case 3: return 'TRECE'
          case 4: return 'CATORCE'
          case 5: return 'QUINCE'
          case 6: return 'DIECISÉIS'
          case 7: return 'DIECISIETE'
          case 8: return 'DIECIOCHO'
          case 9: return 'DIECINUEVE'
          default: return 'DIEZ'
        }
      case 2:
        switch (uni) {
          case 0: return 'VEINTE'
          case 1: return 'VEINTIÚN'
          case 2: return 'VEINTIDÓS'
          case 3: return 'VEINTITRÉS'
          case 4: return 'VEINTICUATRO'
          case 5: return 'VEINTICINCO'
          case 6: return 'VEINTISÉIS'
          case 7: return 'VEINTISIETE'
          case 8: return 'VEINTIOCHO'
          case 9: return 'VEINTINUEVE'
          default: return 'VEINTE'
        }
      case 3: return decenasY('TREINTA', uni)
      case 4: return decenasY('CUARENTA', uni)
      case 5: return decenasY('CINCUENTA', uni)
      case 6: return decenasY('SESENTA', uni)
      case 7: return decenasY('SETENTA', uni)
      case 8: return decenasY('OCHENTA', uni)
      case 9: return decenasY('NOVENTA', uni)
      case 0: return unidades(uni)
      default: return ''
    }
  }

  function centenas(num: number): string {
    const cen = Math.floor(num / 100)
    const dec = num - (cen * 100)
    switch (cen) {
      case 1:
        if (dec > 0) return `CIENTO ${decenas(dec)}`
        return 'CIEN'
      case 2: return `DOSCIENTOS ${decenas(dec)}`
      case 3: return `TRESCIENTOS ${decenas(dec)}`
      case 4: return `CUATROCIENTOS ${decenas(dec)}`
      case 5: return `QUINIENTOS ${decenas(dec)}`
      case 6: return `SEISCIENTOS ${decenas(dec)}`
      case 7: return `SETECIENTOS ${decenas(dec)}`
      case 8: return `OCHOCIENTOS ${decenas(dec)}`
      case 9: return `NOVECIENTOS ${decenas(dec)}`
      default: return decenas(dec)
    }
  }

  function seccion(num: number, divisor: number, strSingular: string, strPlural: string): string {
    const cientos = Math.floor(num / divisor)
    const resto = num - (cientos * divisor)
    let letras = ''
    if (cientos > 0) {
      if (cientos > 1) {
        letras = `${centenas(cientos)} ${strPlural}`
      } else {
        letras = strSingular
      }
    }
    if (resto > 0) {
      letras += ''
    }
    return letras
  }

  function miles(num: number): string {
    const divisor = 1000
    const cientos = Math.floor(num / divisor)
    const resto = num - (cientos * divisor)
    const strMiles = seccion(num, divisor, 'UN MIL', 'MIL')
    const strCentenas = centenas(resto)

    if (strMiles === '') return strCentenas
    return `${strMiles} ${strCentenas}`.trim()
  }

  let letrasEnteros = ''
  if (enteros === 0) {
    letrasEnteros = 'CERO'
  } else {
    letrasEnteros = miles(enteros).replace(/\s+/g, ' ').trim()
  }

  return `${letrasEnteros} CON ${centavosStr}/100 SOLES`
}
