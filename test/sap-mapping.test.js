'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildVendorPayload } = require('../srv/lib/sap/mapping')

test('finance company-code payment term overrides company terms without changing purchasing terms', () => {
  const payload = buildVendorPayload({
    requestNumber: 'VOB-TEST-00001', companyCode: 'IE01', companyName: 'Synthetic Test Supplies Ltd',
    country: 'IE', street: '1 Test Lane', city: 'Dublin', postCode: 'D02 TEST',
    accountsEmail: 'test@example.test', paymentMethods: 'T', paymentTerms: '60EOM', currency: 'EUR', sortKey: '001', checkDoubleInvoice: true,
  }, {
    paymentTerm: { sapKey: 'Z060' }, financePaymentTerm: 'NT60', purchasingPaymentTerm: 'NT60', companyCode: { purchasingOrg: '0002' },
  })
  assert.equal(payload.companyData.paymentTerms, 'NT60')
  assert.equal(payload.purchasing.paymentTerms, 'NT60')
  assert.equal(payload.companyData.sortKey, '001')
  assert.equal(payload.companyData.checkDoubleInvoice, true)
  assert.equal(payload.companyData.paymentMethods, 'T')
})

test('all transfers override stale request and configuration purchasing organisations with 0002', () => {
  for (const purchasingOrg of ['1000', '9999', '', undefined]) {
    const payload = buildVendorPayload({ companyName: 'Synthetic Test Ltd', purchasingOrg }, { companyCode: { purchasingOrg: '1000' } })
    assert.equal(payload.purchasing.purchasingOrg, '0002')
  }
})
