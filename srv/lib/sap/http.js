'use strict'
/*
 * Real SAP adapter: calls the ZVOB REST API (design section 9) through the
 * BTP destination configured as cds.requires['vob-ecc'] (Cloud Connector, or
 * a CPI pass-through iFlow; the contract is the same either way).
 */
const cds = require('@sap/cds')
const { SapBusinessError, SapTransientError } = require('./errors')

let ecc, confirmation
async function service () {
  ecc ??= await cds.connect.to('vob-ecc')
  return ecc
}

// This service must use a separate BTP destination principal authorised for
// standard SAP sensitive-field confirmation (for example VOB_TEST in DEV).
// Never pass an identity in the request body: SAP must authenticate it.
async function confirmationService () {
  confirmation ??= await cds.connect.to('vob-ecc-confirmation')
  return confirmation
}

function normalizeRemoteError (e) {
  const parse = value => {
    if (Buffer.isBuffer(value)) value = value.toString('utf8')
    if (typeof value === 'string') {
      try { return JSON.parse(value) } catch { return { plain: value } }
    }
    return value
  }
  const queue = [{ value: e, depth: 0 }]
  const seen = new Set()
  let status = 0, body = null
  while (queue.length) {
    const { value, depth } = queue.shift()
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 5) continue
    seen.add(value)
    const candidateStatus = Number(value.statusCode || value.status || value.response?.statusCode || value.response?.status) || 0
    // Prefer the inner SAP 4xx over the outer destination/proxy 5xx.
    if (candidateStatus && (!status || (candidateStatus >= 400 && candidateStatus < 500))) status = candidateStatus
    for (const key of ['body', 'data', 'responseBody', 'responseData']) {
      const candidate = parse(value[key])
      if (candidate && typeof candidate === 'object') {
        if (!body || candidate.hasErrors || Array.isArray(candidate.messages) || candidate.plain || candidate.message) body = candidate
        queue.push({ value: candidate, depth: depth + 1 })
      }
    }
    for (const key of ['response', 'reason', 'cause', 'innererror', 'error']) {
      if (value[key] && typeof value[key] === 'object') queue.push({ value: value[key], depth: depth + 1 })
    }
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
  if (status === 422 || body?.hasErrors === true || Array.isArray(body?.messages)) {
    const fallbackText = body?.plain || body?.message || body?.error?.message || 'SAP returned an error without message text. Check the ECC dump and application log using the correlation reference.'
    const sourceMessages = Array.isArray(body?.messages) ? body.messages : (Array.isArray(body?.error?.messages) ? body.error.messages : null)
    const messages = (sourceMessages || [{ type: 'E', id: 'HTTP', number: String(status || 422), text: fallbackText }]).map(m => {
      const normalized = { ...m, text: m.text || m.message || fallbackText }
      return { ...normalized, field: inferField(normalized) }
    })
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

async function confirmCall (method, path, data) {
  try {
    const srv = await confirmationService()
    const correlationId = cds.context?.vobCorrelationId
    return await srv.send({ method, path, data, headers: { 'content-type': 'application/json', accept: 'application/json', ...(correlationId ? { 'x-correlation-id': correlationId } : {}) } })
  } catch (e) { throw sapErrorFromRemote(e) }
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
  confirmVendor: (lifnr, proof) => confirmCall('POST', `/vendors/${encodeURIComponent(lifnr)}/confirm`, proof),
  getConfirmation: (lifnr, proof) => confirmCall('GET', `/vendors/${encodeURIComponent(lifnr)}/confirmation?requestId=${encodeURIComponent(proof.requestId)}&requestNumber=${encodeURIComponent(proof.requestNumber)}&companyCode=${encodeURIComponent(proof.companyCode)}&fingerprint=${encodeURIComponent(proof.payloadSha256)}`),
  addAttachment: (lifnr, a) => call('POST', `/vendors/${encodeURIComponent(lifnr)}/attachments`, a),
  normalizeRemoteError,
  inferField,
  sapErrorFromRemote,
}
