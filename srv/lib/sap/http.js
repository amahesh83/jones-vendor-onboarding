'use strict'
/*
 * Real SAP adapter: calls the ZVOB REST API (design section 9) through the
 * BTP destination configured as cds.requires['vob-ecc'] (Cloud Connector, or
 * a CPI pass-through iFlow; the contract is the same either way).
 */
const cds = require('@sap/cds')
const { SapBusinessError, SapTransientError } = require('./errors')

let ecc
async function service () {
  ecc ??= await cds.connect.to('vob-ecc')
  return ecc
}

function normalizeRemoteError (e) {
  const remote = e.reason?.response || e.response || e.innererror?.response || e.cause?.response
  const status = Number(remote?.statusCode || remote?.status || e.statusCode || e.status) || 0
  let body = remote?.body ?? remote?.data ?? e.reason?.response?.body ?? e.reason?.response?.data ?? e.response?.body ?? e.response?.data ?? e.innererror?.response?.body ?? e.innererror?.response?.data
  if (Buffer.isBuffer(body)) body = body.toString('utf8')
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch { body = null }
  }
  return { status, body }
}

function inferField (message) {
  if (message.field) return message.field
  const t = String(message.text || '')
  if (/bank key|BNKA/i.test(t)) return 'bank.bankKey'
  if (/recon(?:ciliation)? account|\bAKONT\b/i.test(t)) return 'companyData.reconAccount'
  if (/payment method|\bZWELS\b/i.test(t)) return 'companyData.paymentMethods'
  if (/purchasing org(?:anisation|ization)?|\bEKORG\b/i.test(t)) return 'purchasing.purchasingOrg'
  if (/GR.?based invoice verification|\bWEBRE\b/i.test(t)) return 'purchasing.grBasedInvoiceVerification'
  if (/purchasing.{0,30}payment term|\bLFM1\b/i.test(t)) return 'purchasing.paymentTerms'
  if (/payment term|\bZTERM\b/i.test(t)) return 'companyData.paymentTerms'
  if (/VAT|\bSTCEG\b/i.test(t)) return 'central.vatNumber'
  if (/\bSTCD1\b|company registration number/i.test(t)) return 'central.companyRegNo'
  return ''
}

function sapErrorFromRemote (e) {
  const { status, body } = normalizeRemoteError(e)
  if (status === 422 || body?.hasErrors === true) {
    const fallbackText = body?.message || 'SAP returned an error without message text. Check the ECC dump and application log using the correlation reference.'
    const messages = (body?.messages || [{ type: 'E', id: 'HTTP', number: String(status || 422), text: fallbackText }]).map(m => ({ ...m, text: m.text || m.message || fallbackText, field: inferField(m) }))
    return new SapBusinessError(messages, undefined, status || 422)
  }
  // Exception text from the connectivity SDK can contain request headers.
  // Keep the browser and application logs free of credentials/cookies.
  return new SapTransientError('SAP is not reachable right now.', `Remote service returned HTTP ${status || 0}.`, status || 503)
}

async function call (method, path, data) {
  try {
    const srv = await service()
    const correlationId = cds.context?.vobCorrelationId
    return await srv.send({ method, path, data, headers: { 'content-type': 'application/json', accept: 'application/json', ...(correlationId ? { 'x-correlation-id': correlationId } : {}) } })
  } catch (e) {
    // Cloud SDK wraps an ECC 422 in a destination/proxy 502. The inner HTTP
    // response is authoritative and carries the ABAP field messages.
    throw sapErrorFromRemote(e)
  }
}

module.exports = {
  kind: 'http',
  ping: () => call('GET', '/ping'),
  companyCodes: async () => ({ source: 'SAP_ECC', companyCodes: await call('GET', '/lookups/companies') }),
  lookups: async ({ country = 'IE', bankKey = '', companyCode = 'IE01', purchasingOrg = '0002' } = {}) => {
    const [companyCodes, purchasingOrgs, banks, reconAccounts, purchasingDefaults] = await Promise.all([
      call('GET', '/lookups/companies'),
      call('GET', '/lookups/purchasing-orgs'),
      bankKey ? call('GET', `/lookups/banks/${encodeURIComponent(country)}/${encodeURIComponent(bankKey)}`) : Promise.resolve([]),
      call('GET', `/lookups/recon-accounts/${encodeURIComponent(companyCode)}`),
      call('GET', `/lookups/purchasing-defaults/${encodeURIComponent(purchasingOrg)}`),
    ])
    return { source: 'SAP_ECC', companyCodes, purchasingOrgs, banks, reconAccounts, purchasingDefaults }
  },
  duplicates: q => call('POST', '/duplicates', q),
  createVendor: p => call('POST', '/vendors', p),
  getVendor: lifnr => call('GET', `/vendors/${encodeURIComponent(lifnr)}`),
  addAttachment: (lifnr, a) => call('POST', `/vendors/${encodeURIComponent(lifnr)}/attachments`, a),
  normalizeRemoteError,
  inferField,
  sapErrorFromRemote,
}
