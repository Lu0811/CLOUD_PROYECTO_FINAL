import { Router } from 'express'
import express from 'express'
import * as adms from '../services/admsService.js'

// Rutas del protocolo iClock / ADMS: el reloj ZKTeco las llama por HTTP.
// No llevan autenticación JWT (el reloj no tiene token). Se montan FUERA
// del router /api para que no pasen por authMiddleware.
//
// El reloj envía el body como text/plain, no JSON.

const router = Router()

router.use(express.text({ type: '*/*', limit: '1mb' }))

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || null
}

// 1. Handshake: el reloj se presenta (GET) con su SN y parámetros.
router.get('/cdata', async (req, res) => {
  try {
    const result = await adms.handleHandshake(req.query, clientIp(req))
    res.status(result.status).type('text/plain').send(result.body)
  } catch (err) {
    console.error('[ADMS] Handshake error:', err.message)
    res.status(500).type('text/plain').send('ERR: internal')
  }
})

// 2. Marcaciones: el reloj envía datos (POST) como texto tabulado.
router.post('/cdata', async (req, res) => {
  try {
    const result = await adms.handleAttendanceData(req.query, req.body, clientIp(req))
    res.status(result.status).type('text/plain').send(result.body)
  } catch (err) {
    console.error('[ADMS] Attendance data error:', err.message)
    res.status(500).type('text/plain').send('ERR: internal')
  }
})

// 3. Polling: el reloj pregunta si hay comandos pendientes.
router.get('/getrequest', async (req, res) => {
  try {
    const result = await adms.handleGetRequest(req.query, clientIp(req))
    res.status(result.status).type('text/plain').send(result.body)
  } catch (err) {
    console.error('[ADMS] GetRequest error:', err.message)
    res.status(200).type('text/plain').send('OK')
  }
})

// 4. Respuesta a comandos: el reloj informa el resultado.
router.post('/devicecmd', async (req, res) => {
  try {
    const result = await adms.handleDeviceCmd(req.query, req.body)
    res.status(result.status).type('text/plain').send(result.body)
  } catch (err) {
    console.error('[ADMS] DeviceCmd error:', err.message)
    res.status(200).type('text/plain').send('OK')
  }
})

export default router
