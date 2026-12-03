// Datos sugeridos que una pantalla le pasa a otra para llenar su formulario
// (p. ej. de Liquidación de Pago a Descuentos). Nunca se guardan solos: la
// persona revisa y pulsa Guardar.
export interface FormPrefill {
  concepto: string
  monto: number
  fecha: string
  observacion: string
  /** Texto del aviso que se muestra en la pantalla de destino. */
  motivo: string
}
