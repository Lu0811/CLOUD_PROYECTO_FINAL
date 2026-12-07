import { authorizeDeviceEvent } from '../contracts/device-policy.js'

/** Receipt only: device users need no HR/catalog membership to be retained. */
export class PhysicalReceiver {
  constructor({ store, nodeId, branchId, devicePolicy }) {
    this.store = store
    this.actor = { nodeId, branchId, devicePolicies: [devicePolicy] }
  }

  receive(events) {
    const records = events.map(event => {
      const policy = authorizeDeviceEvent(event, this.actor)
      if (policy.origin !== 'physical') throw new TypeError('Physical device required')
      return { event, localResult: { processorVersion: 1, preliminary: true, scope: 'physical_punch_receipt',
        direction: 'unknown', attendance: 'not_evaluated', pairing: 'not_evaluated', workerResolution: 'pending_review' } }
    })
    return this.store.persistBatch(records)
  }
}
