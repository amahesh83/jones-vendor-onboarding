'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildVendorPayload } = require('../srv/lib/sap/mapping')

test('finance company-code payment term overrides company terms without changing purchasing terms', () => {
  const payload = buildVendorPayload({
    requestNumber: 'VOB-TEST-00001', companyCode: 'IE01', companyName: 'Synthetic Test Supplies Ltd',
    country: 'IE', street: '1 Test Lane', city: 'Dublin', postCode: 'D02 TEST',
    accountsEmail: 'test@example.test', paymentMethods: 'T', paymentTerms: '60EOM', currency: 'EUR',
  }, {
    paymentTerm: { sapKey: 'Z060' }, financePaymentTerm: 'NT60', companyCode: { purchasingOrg: '0002' },
  })
  assert.equal(payload.companyData.paymentTerms, 'NT60')
  assert.equal(payload.purchasing.paymentTerms, 'Z060')
  assert.equal(payload.companyData.paymentMethods, 'T')
})
