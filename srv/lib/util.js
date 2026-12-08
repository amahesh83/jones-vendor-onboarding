'use strict'
const crypto = require('crypto')
const cds = require('@sap/cds')

/** An error with a plain-English message for the user and optional technical details. */
class AppError extends Error {
  constructor (status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}
const fail = (status, code, message, details) => { throw new AppError(status, code, message, details) }

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url')
const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('hex')
const randomCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0')
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b))
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

const now = () => new Date()
const iso = d => (d instanceof Date ? d : new Date(d)).toISOString()
const addMinutes = (d, m) => new Date(new Date(d).getTime() + m * 60000)
const addDays = (d, n) => new Date(new Date(d).getTime() + n * 86400000)

/** Whole working days (Mon-Fri) between two dates. */
function workingDaysBetween (from, to) {
  const a = new Date(from), b = new Date(to)
  if (b <= a) return 0
  let days = 0
  const d = new Date(a)
  d.setUTCHours(0, 0, 0, 0)
  const end = new Date(b)
  end.setUTCHours(0, 0, 0, 0)
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1)
    const wd = d.getUTCDay()
    if (wd !== 0 && wd !== 6) days++
  }
  return days
}

const daysBetween = (from, to = new Date()) => Math.max(0, Math.floor((new Date(to) - new Date(from)) / 86400000))

/** Settings table as an object with numbers converted. */
async function settings () {
  const rows = await SELECT.from('jones.vob.Settings')
  const out = {}
  for (const r of rows) out[r.name] = r.value !== null && r.value !== '' && !isNaN(r.value) ? Number(r.value) : (r.value || '')
  return out
}

async function nextNumber (name, prefix) {
  const year = new Date().getUTCFullYear()
  const key = `${name}-${year}`
  const row = await SELECT.one.from('jones.vob.Counters').where({ name: key })
  let value
  if (!row) { value = 1; await INSERT.into('jones.vob.Counters').entries({ name: key, value }) } else {
    value = row.value + 1
    await UPDATE('jones.vob.Counters').set({ value }).where({ name: key, value: row.value })
  }
  return `${prefix}-${year}-${String(value).padStart(5, '0')}`
}

// Audit event text is retained and visible to several staff roles. Keep the
// event type and actor/timestamp, but never persist user/vendor supplied prose
// in that shared stream (comments, names, emails, phone numbers and SAP errors
// can all contain personal or bank data).
const AUDIT_MESSAGES = {
  INVITED: 'Vendor invitation created', INVITE_RESENT: 'A replacement invitation was sent', EMAIL_CHANGED: 'Vendor email updated',
  CANCELLED: 'Request cancelled', VENDOR_STARTED: 'Vendor started the form', UPLOAD_BLOCKED: 'A document upload was blocked',
  DOCUMENT_UPLOADED: 'A document was uploaded', DOCUMENT_REMOVED: 'A document was removed', SUBMITTED: 'Vendor submitted the request',
  ROUTE_ASSIGNED: 'Approval route assigned', CHECKS_RUN: 'Automated checks completed', REQUESTER_CHANGED: 'Request classification updated',
  APPROVED: 'Approval step completed', SENT_BACK: 'Request sent back to the vendor', ROUTE_REASSIGNED: 'Approval route updated after reclassification',
  REJECTED: 'Request rejected', BANK_CALLBACK: 'Bank call-back recorded', FINANCE_DATA: 'Finance data updated',
  TAX_DATA_CHANGED: 'Approver corrected vendor tax data',
  SAP_SIMULATED: 'SAP check completed', DUPLICATE_JUSTIFIED: 'Duplicate review completed', SAP_RETRY: 'SAP creation retry started',
  SAP_ERROR: 'SAP creation needs administrator attention', CREATED: 'Vendor created in SAP', ATTACHED: 'SAP attachments processed',
  SAP_RECONCILIATION_FAILED: 'SAP confirmed the reported vendor is missing; request reopened for recovery',
  SAP_VENDOR_CREATED: 'Vendor exists in SAP; initial sensitive-field confirmation is pending',
  SAP_SENSITIVE_CONFIRMED: 'SAP standard sensitive-field confirmation completed and was read back',
  SAP_CONFIRMATION_RETRY: 'SAP confirmation retry started for the existing vendor',
  SAP_CONFIRMATION_ERROR: 'SAP sensitive-field confirmation needs administrator attention',
  SAP_VENDOR_NUMBER_REPLACED: 'SAP recovery confirmed a replacement vendor number',
  PURCHASING_ORG_FIXED: 'Purchasing organisation set to required 0002 before SAP transfer',
  ATTACH_FAILED: 'SAP attachments could not be added', DOCUMENT_VIEWED: 'A supporting document was viewed',
  BANK_DATA_VIEWED: 'Bank details or bank evidence viewed', EXPIRED: 'Invitation expired', ESCALATED: 'Approval step escalated',
  REMINDER: 'Approval reminder sent', ANONYMISED: 'Request data anonymised under retention policy', OTP_LOCKED: 'Vendor sign-in locked after failed codes',
  VENDOR_SIGNED_IN: 'Vendor signed in', ADMIN_REJECTED: 'SAP error request rejected', ROUTES_CHANGED: 'Approval routes updated',
  CONFIG_CHANGED: 'Configuration updated', PDF_DOWNLOADED: 'FIN-010 PDF downloaded',
}

function auditMessage (event, original) {
  const message = String(original || '')
  if (event === 'APPROVED') return message.match(/^(.+? approved)/i)?.[1] || AUDIT_MESSAGES[event]
  if (event === 'SENT_BACK') return message.match(/^(Sent back to the vendor at [^:]+)/i)?.[1] || AUDIT_MESSAGES[event]
  if (event === 'REJECTED') return message.match(/^(Rejected(?: at [^:]+)?)/i)?.[1] || AUDIT_MESSAGES[event]
  if (event === 'BANK_CALLBACK') return message.match(/^(Call-back (?:confirmed|NOT confirmed))/i)?.[1] || AUDIT_MESSAGES[event]
  if (event === 'REQUESTER_CHANGED') return AUDIT_MESSAGES[event]
  return AUDIT_MESSAGES[event] || 'Request activity recorded'
}

/** Write one append-only audit event with a non-sensitive, event-specific label. */
async function audit (requestId, actor, event, _message, _details) {
  let details = event === 'TAX_DATA_CHANGED' && _details ? JSON.stringify(_details) : null
  if (['SAP_RECONCILIATION_FAILED', 'SAP_VENDOR_NUMBER_REPLACED', 'SAP_RETRY', 'SAP_VENDOR_CREATED', 'SAP_SENSITIVE_CONFIRMED', 'SAP_CONFIRMATION_RETRY', 'SAP_CONFIRMATION_ERROR'].includes(event) && _details) {
    const safe = {}
    for (const key of ['previousVendorNumber', 'confirmedVendorNumber', 'vendorNumber']) {
      if (/^\d{1,10}$/.test(String(_details[key] || ''))) safe[key] = String(_details[key])
    }
    for (const key of ['fromStatus', 'toStatus']) {
      if (['CREATED', 'SAP_ERROR', 'CREATING', 'CONFIRMATION_PENDING', 'CONFIRMATION_ERROR'].includes(_details[key])) safe[key] = _details[key]
    }
    details = JSON.stringify(safe)
  }
  await INSERT.into('jones.vob.AuditEvents').entries({
    ID: cds.utils.uuid(),
    request_ID: requestId,
    at: iso(now()),
    actorType: actor?.type || 'SYSTEM',
    actorId: actor?.id || 'system',
    actorName: actor?.name || 'System',
    event,
    message: auditMessage(event, _message),
    details,
  })
}

const SYSTEM = { type: 'SYSTEM', id: 'system', name: 'System' }

const isProduction = () => process.env.NODE_ENV === 'production' || cds.env.profiles?.includes('production')

const parseJson = (v, fallback = null) => { try { return v ? JSON.parse(v) : fallback } catch { return fallback } }

module.exports = {
  AppError, fail, randomToken, sha256, randomCode, safeEqual,
  now, iso, addMinutes, addDays, workingDaysBetween, daysBetween, auditMessage,
  settings, nextNumber, audit, SYSTEM, isProduction, parseJson,
}
