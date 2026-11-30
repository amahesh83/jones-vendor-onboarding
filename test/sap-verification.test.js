'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { requireCreationResult, verifyVendor } = require('../srv/lib/sap/verification')

test('an allocated number, simulation or error response cannot establish creation', () => {
  for (const result of [null, { vendorNumber: '100050' }, { result: 'SIMULATED', vendorNumber: '100050' }, { result: 'CREATED', vendorNumber: '100050', hasErrors: true }, { result: 'CREATED', vendorNumber: '100050', messages: [{ type: 'A' }] }]) {
    assert.throws(() => requireCreationResult(result), /unconfirmed/)
  }
  requireCreationResult({ result: 'CREATED', vendorNumber: '0000100050' })
})

test('read-back must confirm the same persisted vendor; network uncertainty propagates', async () => {
  for (const record of [null, { result: 'NOT_FOUND' }, { vendorNumber: '100051' }]) {
    await assert.rejects(verifyVendor({ getVendor: async () => record }, '0000100050'), /unconfirmed/)
  }
  const record = { result: 'FOUND', vendorNumber: '100050' }
  assert.equal(await verifyVendor({ getVendor: async () => record }, '0000100050'), record)
  const timeout = new Error('timeout')
  await assert.rejects(verifyVendor({ getVendor: async () => { throw timeout } }, '100050'), e => e === timeout)
})
