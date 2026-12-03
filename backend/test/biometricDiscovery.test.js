import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { localSubnets } from '../src/services/biometricDiscovery.js'

describe('Búsqueda de relojes en la red', () => {
  test('usa solo las redes reales de la PC (sin virtuales, VPN ni internas)', () => {
    const nets = localSubnets({
      Ethernet: [{ family: 'IPv4', address: '192.168.1.50', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
      'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.60', internal: false }],
      'vEthernet (WSL)': [{ family: 'IPv4', address: '172.24.48.1', internal: false }],
      'VMware Network Adapter VMnet8': [{ family: 'IPv4', address: '192.168.47.1', internal: false }],
      Tailscale: [{ family: 'IPv4', address: '100.104.3.122', internal: false }],
      'Loopback Pseudo-Interface 1': [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
      Ethernet2: [{ family: 'IPv4', address: '169.254.10.2', internal: false }]
    })
    assert.deepEqual(nets, [{ base: '192.168.1', propia: '192.168.1.50' }])
  })
})
