'use strict'
/*
 * Mock SAP ECC. Implements the same JSON contract as the ZVOB ABAP API,
 * in memory, so the whole journey runs on a laptop.
 *
 * Test triggers (company name contains):
 *   SAPDOWN       -> SAP unreachable (transient, retried, then SAP_ERROR)
 *   SAPFAIL-BANK  -> bank key unknown, until "createMissingBank" is allowed
 *   SAPFAIL-SIM   -> simulation fails with a reconciliation account error
 */
const V = require('../validation')
const { SapBusinessError, SapTransientError } = require('./errors')

const RANGES = { YBIV: 100000, YBCS: 600000, YBSP: 700000, YBVE: 800000 }

let vendors, byRequest, attachments, confirmed

function seedVendors () {
  return [
    { vendorNumber: '100001', accountGroup: 'YBIV', name: 'Existing Supplies Ltd', city: 'Dublin 2', postCode: 'D02 X285', country: 'IE', vatNumber: 'IE6388047V', iban: V.makeIban('IE', 'AIBK93115299887766') },
    { vendorNumber: '100002', accountGroup: 'YBIV', name: 'Kilkenny Steel Fabrication Ltd', city: 'Kilkenny', postCode: 'R95 E2X3', country: 'IE', vatNumber: 'IE9876543H', iban: V.makeIban('IE', 'BOFI90001712345678') },
    { vendorNumber: '600001', accountGroup: 'YBCS', name: 'Brennan Engineering Consultancy Ltd', city: 'Cork', postCode: 'T12 X70A', country: 'IE', vatNumber: 'IE3333333M', iban: V.makeIban('IE', 'AIBK93208611111111') },
    { vendorNumber: '700001', accountGroup: 'YBSP', name: 'Northside Labour Services Ltd', city: 'Belfast', postCode: 'BT1 5GS', country: 'GB', vatNumber: 'GB123456789', iban: V.makeIban('GB', 'NWBK60161331926819') },
    { vendorNumber: '800001', accountGroup: 'YBVE', name: 'Atlantic Mechanical Contractors Ltd', city: 'Galway', postCode: 'H91 TK33', country: 'IE', vatNumber: 'IE8222222C', iban: V.makeIban('IE', 'BOFI90120922222222') },
  ]
}

function reset () {
  vendors = new Map(seedVendors().map(v => [v.vendorNumber, v]))
  byRequest = new Map()
  attachments = new Map()
  confirmed = new Set()
}
reset()

const delay = ms => new Promise(r => setTimeout(r, ms))

async function ping () {
  await delay(120)
  return { ok: true, system: 'MOCK', client: '300', release: '750', user: 'VOB_TECH', messages: [{ type: 'S', text: 'Connected to the mock SAP system (no real SAP).' }] }
}

async function lookups ({ country = 'IE', companyCode = 'IE01', bankKey = '' } = {}) {
  return {
    source: 'MOCK',
    companyCodes: [{ code: 'IE01', name: "H. A. O'Neil Limited", country: 'IE', currency: 'EUR' }, { code: 'IE02', name: "H. A. O'Neil Limited (test company code)", country: 'IE', currency: 'EUR' }],
    purchasingOrgs: [{ code: '0002', name: 'Jones Eng Ltd Purc', companyCode: 'IE01' }, { code: '0002', name: 'Jones Eng Ltd Purc (IE02 test)', companyCode: 'IE02' }],
    banks: bankKey ? [{ country, bankKey, name: 'Synthetic mock bank key', swift: '' }] : [],
    // These fixtures are intentionally synthetic and exist only for demo/test
    // workflows. Production defaults are read from the connected ECC system.
    reconAccounts: { companyCode, totalVendors: 1, uniform: true, defaultAccount: '9999999999', accounts: [{ account: '9999999999', count: 1 }], paymentMethods: [{ value: 'T', description: 'Bank transfer', vendorCount: 0 }], paymentTerms: [{ code: 'NT60', description: 'Net due in 60 days' }], sortKeys: [{ value: '001', vendorCount: 1 }], sortKeyUniform: true, sortKeyDefault: '001', duplicateInvoiceValues: [{ value: 'X', vendorCount: 1 }], duplicateInvoiceUniform: true, duplicateInvoiceDefault: true },
    purchasingDefaults: { purchasingOrg: '0002', totalVendors: 1, paymentTerms: [{ value: 'NT30', count: 1 }], currencies: [{ value: 'EUR', count: 1 }], grBasedIvUniform: true, grBasedIvDefault: true, automaticPoUniform: true, automaticPoDefault: true },
  }
}

async function companyCodes () {
  return { source: 'MOCK', companyCodes: [{ code: 'IE01', name: "H. A. O'Neil Limited", country: 'IE', currency: 'EUR' }, { code: 'IE02', name: "H. A. O'Neil Limited (test company code)", country: 'IE', currency: 'EUR' }] }
}

async function duplicates ({ name, postCode, vatNumber, iban }) {
  const matches = []
  const nName = V.normalizeName(name), nPost = String(postCode || '').replace(/\s/g, '').toUpperCase()
  const nVat = V.normalizeVat(vatNumber), nIban = V.normalizeIban(iban)
  for (const v of vendors.values()) {
    const on = []
    if (nVat && v.vatNumber && V.normalizeVat(v.vatNumber) === nVat) on.push('VAT')
    if (nIban && v.iban && V.normalizeIban(v.iban) === nIban) on.push('IBAN')
    if (nName && V.normalizeName(v.name) === nName && nPost && v.postCode.replace(/\s/g, '').toUpperCase() === nPost) on.push('NAME_POSTCODE')
    if (on.length) matches.push({ vendorNumber: v.vendorNumber, name: v.name, city: v.city, matchedOn: on, blocked: on.includes('VAT') || on.includes('IBAN') })
  }
  return { matches }
}

function check (p) {
  const msgs = []
  const name = [p.central?.name1, p.central?.name2].join(' ')
  if (/SAPDOWN/i.test(name)) throw new SapTransientError('SAP is not reachable right now.', 'HTTP 503 Service Unavailable (mock)')
  if (!RANGES[p.accountGroup]) msgs.push({ type: 'E', id: 'F2', number: '011', text: `Account group ${p.accountGroup} is not allowed`, field: 'accountGroup' })
  if (!p.central?.name1) msgs.push({ type: 'E', id: 'F2', number: '012', text: 'Name 1 is required', field: 'central.name1' })
  if (!p.companyData?.reconAccount) msgs.push({ type: 'E', id: 'F2', number: '060', text: 'Reconciliation account (AKONT) is missing', field: 'companyData.reconAccount' })
  if (/SAPFAIL-SIM/i.test(name)) msgs.push({ type: 'E', id: 'F2', number: '061', text: 'Reconciliation account 0000000000 is not defined in company code IE01 (AKONT)', field: 'companyData.reconAccount' })
  if (/SAPFAIL-BANK/i.test(name)) {
    if (p.testRun) msgs.push({ type: 'W', id: 'AR', number: '191', text: `Bank key ${p.bank?.bankKey} does not exist in country ${p.bank?.country}; it must be created before posting`, field: 'bank.bankKey' })
    else if (!p.bank?.createMissingBank) msgs.push({ type: 'E', id: 'AR', number: '191', text: `Bank key ${p.bank?.bankKey} does not exist for country ${p.bank?.country} (BNKA)`, field: 'bank.bankKey' })
  }
  return msgs
}

async function createVendor (payload) {
  await delay(250)
  const existing = byRequest.get(payload.requestId)
  if (existing && !payload.testRun) {
    if (!vendors.has(existing)) {
      if (!payload.recoverMissingVendor) throw new SapBusinessError([{ type: 'E', text: 'Request log points to a missing vendor; recovery is required.' }])
    } else {
    return { result: 'ALREADY_CREATED', vendorNumber: existing, messages: [{ type: 'S', text: `Vendor ${existing} already exists for ${payload.requestId}` }] }
    }
  }
  if (payload.recoverMissingVendor && !payload.testRun) {
    const found = await duplicates({ name: [payload.central.name1, payload.central.name2].filter(Boolean).join(' '), postCode: payload.central.postCode, vatNumber: payload.central.vatNumber, iban: payload.bank.iban })
    const taxMatch = [...vendors.values()].some(v => payload.central.companyRegNo && v.country === payload.central.country && v.payload?.central.companyRegNo === payload.central.companyRegNo)
    if (found.matches.length || taxMatch) throw new SapBusinessError([{ type: 'E', text: 'A matching vendor is already present in ECC. Make changes directly in ECC; reprocessing is blocked.' }])
  }
  const msgs = check(payload)
  if (msgs.some(m => m.type === 'E')) throw new SapBusinessError(msgs)
  if (payload.testRun) {
    return { result: 'SIMULATED', messages: [...msgs, { type: 'S', id: 'F2', number: '175', text: 'Test run: no errors found. Nothing was saved.' }] }
  }
  const base = RANGES[payload.accountGroup]
  let max = base
  for (const v of vendors.values()) if (v.accountGroup === payload.accountGroup) max = Math.max(max, Number(v.vendorNumber))
  const vendorNumber = String(max + 1)
  vendors.set(vendorNumber, {
    vendorNumber, accountGroup: payload.accountGroup, name: [payload.central.name1, payload.central.name2].filter(Boolean).join(' '),
    city: payload.central.city, postCode: payload.central.postCode, country: payload.central.country,
    vatNumber: payload.central.vatNumber, iban: payload.bank.iban, payload,
  })
  byRequest.set(payload.requestId, vendorNumber)
  return { result: 'CREATED', vendorNumber, messages: [...msgs.filter(m => m.type === 'W'), { type: 'S', id: 'F2', number: '175', text: `Vendor ${vendorNumber} has been created for company code ${payload.companyCode}` }] }
}

async function getVendor (lifnr) {
  const v = vendors.get(lifnr)
  if (!v) return null
  return { vendorNumber: v.vendorNumber, accountGroup: v.accountGroup, name: v.name, city: v.city, country: v.country, attachments: (attachments.get(lifnr) || []).map(a => a.fileName) }
}

async function confirmVendor (lifnr, proof) {
  await delay(50)
  if (!vendors.has(lifnr)) throw new SapBusinessError([{ type: 'E', id: 'VOB', number: 'MISSING', text: `Vendor ${lifnr} was not found for confirmation.` }])
  if (!proof?.requestId || !/^[a-f\d]{64}$/.test(proof.payloadSha256 || '')) throw new SapBusinessError([{ type: 'E', id: 'VOB', number: 'PROOF', text: 'The approved creation fingerprint is missing.' }])
  const savedPayload = vendors.get(lifnr).payload
  if (savedPayload?.confirmationFingerprint !== proof.payloadSha256 || savedPayload?.requestId !== proof.requestNumber || savedPayload?.vobRequestId !== proof.requestId || savedPayload?.companyCode !== proof.companyCode) throw new SapBusinessError([{ type: 'E', id: 'VOB', number: 'PROOF', text: 'The request identity or creation fingerprint does not match the SAP request record.' }])
  if (/SAPFAIL-CONFIRM/i.test(vendors.get(lifnr).name)) throw new SapBusinessError([{ type: 'E', id: 'VOB', number: 'CONFIRM', text: 'Mock SAP standard sensitive-field confirmation failed; vendor creation remains saved.' }])
  confirmed.add(lifnr)
  return { result: 'CONFIRMED', vendorNumber: lifnr }
}

async function getConfirmation (lifnr, proof) {
  await delay(30)
  const savedPayload = vendors.get(lifnr)?.payload
  if (!savedPayload || savedPayload.confirmationFingerprint !== proof?.payloadSha256 || savedPayload.requestId !== proof.requestNumber || savedPayload.vobRequestId !== proof.requestId || savedPayload.companyCode !== proof.companyCode) return { vendorNumber: lifnr, sensitiveChangesConfirmed: false }
  return { vendorNumber: lifnr, sensitiveChangesConfirmed: confirmed.has(lifnr) }
}

async function addAttachment (lifnr, { fileName, mimeType, contentBase64 }) {
  if (!vendors.has(lifnr)) throw new SapBusinessError([{ type: 'E', text: `Vendor ${lifnr} not found` }])
  const list = attachments.get(lifnr) || []
  list.push({ fileName, mimeType, size: Buffer.from(contentBase64 || '', 'base64').length })
  attachments.set(lifnr, list)
  return { ok: true, messages: [{ type: 'S', text: `${fileName} attached to vendor ${lifnr}` }] }
}

module.exports = { kind: 'mock', ping, lookups, companyCodes, duplicates, createVendor, getVendor, confirmVendor, getConfirmation, addAttachment, reset, _vendors: () => vendors }
