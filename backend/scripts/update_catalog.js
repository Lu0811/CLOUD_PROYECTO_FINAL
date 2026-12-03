import { query } from '../src/config/db.js'

const items = [
  ['Duchas', 105.00],
  ['Sala de reposo', 60.00],
  ['Sala de refrigeración', 55.00],
  ['Domingos', 30.00],
  ['Duchas A.', 95.00],
  ['Campana', 55.00],
  ['Techo de cocina', 75.00],
  ['Cámara de vapor', 90.00],
  ['Sala de TV', 100.00],
  ['Jacuzzi piscina niños', 60.00],
  ['Duchas nuevas', 75.00],
  ['Vestuario D.', 90.00],
  ['Cámara seca', 70.00],
  ['Vestuario V.', 90.00],
  ['Plantas', 30.00],
  ['Piscina MD', 140.00],
  ['Ventanas piscina', 50.00],
  ['Comedor', 150.00],
  ['Recepción', 90.00],
  ['Piscina grande (GR)', 150.00],
  ['Piscina niños GR (pozo)', 50.00],
  ['Canaletas', 80.00],
  ['Techo de piscinas', 85.00],
  ['Bordes', 50.00],
  ['Conductos', 150.00],
  ['Pasadizo', 70.00],
  ['Desnatadores y sala de máquinas', 60.00],
  ['Pozo de compensación', 50.00],
  ['Ambiente piscina niños GR', 140.00],
  ['Conductos', 70.00],
  ['Piscina GR', 200.00],
  ['Canaleta piscina niños GR', 140.00],
  ['Canaleta piscina MD', 105.00],
  ['Canaleta piscina GR posterior', 60.00],
  ['Conducto piscina niños GR', 50.00],
  ['Pozo 1', 250.00],
  ['Pozo 2 – techo', 150.00],
  ['Pozo 3 – doméstico', 100.00],
  ['Piscina grande – pozo', 450.00],
  ['Piscina MD – pozo', 300.00],
  ['Piscina niños GR – pozo', 50.00],
  ['Chimenea', 150.00],
  ['Tubo extractor', 300.00],
  ['Policarbonatos', 50.00],
  ['Tejas', 50.00]
]

async function run() {
  try {
    await query('SET FOREIGN_KEY_CHECKS = 0')
    await query('TRUNCATE TABLE catalogo_trabajos_extras')
    for (const [nombre, precio] of items) {
      await query(
        'INSERT INTO catalogo_trabajos_extras (nombre, precio_actual, estado) VALUES (?, ?, "Activo")',
        [nombre, precio]
      )
    }
    await query('SET FOREIGN_KEY_CHECKS = 1')
    const count = await query('SELECT COUNT(*) as c FROM catalogo_trabajos_extras')
    console.log('Catálogo actualizado exitosamente. Total items:', count[0].c)
  } catch (err) {
    console.error('Error actualizando catálogo:', err)
  } finally {
    process.exit(0)
  }
}

run()
