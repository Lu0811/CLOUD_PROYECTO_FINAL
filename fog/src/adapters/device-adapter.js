import { requiredText } from '../contracts/event.js'

/** Adapter boundary: read(options) -> version 1 source events; close() -> cleanup.
 * Push adapters may invoke an injected durable receiver; they never own storage,
 * authoritative business rules or cloud transport.
 * A future physical adapter can report unknown direction rather than guessing it.
 */
export class DeviceAdapter {
  constructor({ nodeId, branchId, deviceId, timezone }) {
    this.identity = Object.freeze({ nodeId: requiredText(nodeId, 'nodeId'),
      branchId: requiredText(branchId, 'branchId'), deviceId: requiredText(deviceId, 'deviceId'),
      timezone: requiredText(timezone, 'timezone') })
  }

  async read() { throw new Error('DeviceAdapter.read must be implemented') }
  async close() {}
}
