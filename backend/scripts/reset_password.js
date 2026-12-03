/**
 * Restablece la contraseña de un usuario del sistema (Administrador o RRHH).
 *
 * Uso (desde la carpeta backend):
 *   npm run reset-password
 *
 * La contraseña se escribe en la terminal sin mostrarse en pantalla, no se pasa
 * como argumento (no queda en el historial) y solo se guarda su hash bcrypt.
 * El cambio queda registrado en historial_auditoria.
 */
import bcrypt from 'bcryptjs'
import readline from 'readline'
import '../src/config/env.js'
import pool, { query } from '../src/config/db.js'

const MIN_LENGTH = 8

function ask(question, { hidden = false } = {}) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY })
    if (hidden && process.stdin.isTTY) {
      // Oculta lo que se escribe: se muestra la pregunta y nada más.
      rl._writeToOutput = text => {
        if (text.includes(question)) rl.output.write(text)
      }
    }
    rl.question(question, answer => {
      if (hidden && process.stdin.isTTY) process.stdout.write('\n')
      rl.close()
      resolve(answer)
    })
  })
}

async function main() {
  const users = await query('SELECT id, username, rol, estado FROM usuarios ORDER BY id')
  console.log('\nUsuarios del sistema:')
  for (const u of users) console.log(`  - ${u.username} (${u.rol}${u.estado === 'Activo' ? '' : ', INACTIVO'})`)

  const username = (await ask('\nUsuario al que se cambiará la contraseña: ')).trim()
  const user = users.find(u => u.username.toLowerCase() === username.toLowerCase())
  if (!user) throw new Error(`No existe el usuario "${username}"`)

  const password = await ask(`Nueva contraseña (mínimo ${MIN_LENGTH} caracteres, no se mostrará): `, { hidden: true })
  if (password.length < MIN_LENGTH) throw new Error(`La contraseña debe tener al menos ${MIN_LENGTH} caracteres`)
  const confirmation = await ask('Repite la nueva contraseña: ', { hidden: true })
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden; no se hizo ningún cambio')

  const hash = await bcrypt.hash(password, 10)
  await query('UPDATE usuarios SET password_hash = ? WHERE id = ?', [hash, user.id])
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('usuarios', ?, 'Restablecimiento de contraseña', '—', 'Contraseña restablecida desde consola', 'Consola del servidor')`,
    [user.id]
  )
  console.log(`\nContraseña de "${user.username}" actualizada.${user.estado === 'Activo' ? '' : ' Atención: el usuario está INACTIVO y no podrá entrar.'}`)
}

main()
  .catch(error => {
    console.error(`\nNo se pudo restablecer la contraseña: ${error.message}`)
    process.exitCode = 1
  })
  .finally(() => pool.end())
