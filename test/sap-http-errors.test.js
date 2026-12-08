'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { sapErrorFromRemote } = require('../srv/lib/sap/http')

test('a SAP 422 inside a Cloud Connector 502 remains a field-level business error', () => {
  const error = sapErrorFromRemote({
    statusCode: 502,
    message: 'proxy wrapper',
    reason: {
      response: {
        status: 422,
        body: JSON.stringify({
          result: 'ERROR',
          hasErrors: true,
          messages: [{ type: 'E', id: 'AR', number: '191', text: 'Bank key 931152 does not exist for country IE BNKA', field: 'bank.bankKey' }],
        }),
      },
    },
  })

  assert.equal(error.kind, 'BUSINESS')
  assert.equal(error.remoteStatus, 422)
  assert.deepEqual(error.messages, [{ type: 'E', id: 'AR', number: '191', text: 'Bank key 931152 does not exist for country IE BNKA', field: 'bank.bankKey' }])
})

test('proxy and connectivity failures remain transient and omit raw SDK messages', () => {
  const error = sapErrorFromRemote({ statusCode: 502, message: 'Authorization: secret-cookie-value' })
  assert.equal(error.kind, 'TRANSIENT')
  assert.equal(error.remoteStatus, 502)
  assert.doesNotMatch(error.message + error.technical, /secret-cookie-value/)
})

test('SAP text-only validation messages get a field hint for common finance fields', () => {
  const error = sapErrorFromRemote({
    response: {
      status: 422,
      data: { hasErrors: true, messages: [{ type: 'E', id: 'F2', number: '060', text: 'Reconciliation account AKONT is not valid for company code IE01' }] },
    },
  })
  assert.equal(error.messages[0].field, 'companyData.reconAccount')
})

test('SAP error entries with only type E get useful fallback text', () => {
  const error = sapErrorFromRemote({
    statusCode: 502,
    response: { status: 422, data: { message: 'Vendor account group is not valid', messages: [{ type: 'E' }] } },
  })
  assert.equal(error.messages[0].text, 'Vendor account group is not valid')
})

test('nested proxy payloads retain SAP field messages even when the proxy status is 502', () => {
  const error = sapErrorFromRemote({
    statusCode: 502,
    response: {
      status: 500,
      data: {
        error: {
          status: 422,
          body: JSON.stringify({ plain: 'Payment term NT60 is not configured for company code IE01', messages: [{ type: 'E', id: 'F2', number: '061', message: 'Payment term NT60 is not configured for company code IE01' }] }),
        },
      },
    },
  })
  assert.equal(error.kind, 'BUSINESS')
  assert.equal(error.remoteStatus, 422)
  assert.equal(error.messages[0].text, 'Payment term NT60 is not configured for company code IE01')
  assert.equal(error.messages[0].field, 'companyData.paymentTerms')
})
