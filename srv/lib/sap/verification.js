'use strict'
const { SapBusinessError } = require('./errors')

function unconfirmed (number = 'VERIFY') {
  return new SapBusinessError([{ type: 'E', id: 'VOB', number, text: 'SAP creation is unconfirmed. A returned number does not prove that the vendor was saved. Check the SAP system/client, update log and request log before retrying.' }])
}

function requireCreationResult (result) {
  if (!result || result.hasErrors || !['CREATED', 'ALREADY_CREATED'].includes(result.result) || !/^\d{1,10}$/.test(String(result.vendorNumber || '')) || result.messages?.some(m => ['E', 'A', 'X'].includes(m.type))) throw unconfirmed()
}

async function verifyVendor (adapter, vendorNumber) {
  const record = await adapter.getVendor(vendorNumber)
  if ((!record && adapter.kind === 'mock') || (record?.result === 'NOT_FOUND' && !record.vendorNumber && !record.hasErrors)) throw unconfirmed('MISSING')
  if (!record || record.result === 'NOT_FOUND' || record.hasErrors || String(record.vendorNumber || '').replace(/^0+/, '') !== String(vendorNumber).replace(/^0+/, '')) throw unconfirmed()
  return record
}

module.exports = { requireCreationResult, verifyVendor }
