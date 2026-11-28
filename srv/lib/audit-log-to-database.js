'use strict'

const cds = require('@sap/cds')
const { AuditLogService } = require('@cap-js/audit-logging')

const LABELS = Object.freeze({
  SensitiveDataRead: 'Sensitive data viewed',
  PersonalDataModified: 'Personal data changed',
  ConfigurationModified: 'Configuration changed',
  SecurityEvent: 'Security event recorded',
})

const isUuid = value => typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
const bounded = (value, length) => String(value || '').slice(0, length)

function entityId (value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return null
  const scalar = value.ID ?? value.id
  return typeof scalar === 'string' ? scalar : null
}

function safeAttributes (attributes) {
  if (!Array.isArray(attributes)) return []
  return [...new Set(attributes.map(item => typeof item === 'string' ? item : item?.name)
    .filter(name => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_.]{0,79}$/.test(name)))].slice(0, 100)
}

module.exports = class AuditLogToDatabase extends AuditLogService {
  async init () {
    this.on('*', async req => {
      const data = req.data || {}
      const event = Object.hasOwn(LABELS, req.event) ? req.event : 'CAP_AUDIT'
      const object = data.object || data.data_subject || {}
      const candidateId = entityId(object.id) || entityId(data.data_subject?.id)
      // The audit table's request_ID is a foreign key, not a generic object ID.
      // Only map it when the plugin says the audited object is a VendorRequest.
      const objectType = object.type || data.data_subject?.type || ''
      const requestId = objectType.endsWith('.VendorRequests') && isUuid(candidateId) ? candidateId : null
      const actorId = bounded(data.user || cds.context?.user?.id || 'system', 255) || 'system'
      const actorName = bounded(cds.context?.user?.attr?.name || actorId, 120)
      const rawTime = data.time || cds.context?.timestamp || new Date()
      const parsedTime = new Date(rawTime)
      const attributes = safeAttributes(data.attributes)
      const details = JSON.stringify({
        source: 'CAP audit plugin',
        objectType: bounded(objectType, 160) || null,
        attributes,
      })

      // Store only event metadata and field names. Never persist the plugin's
      // old/new values, free-text security payloads, or bank data in this sink.
      await cds.run(cds.ql.INSERT.into('jones.vob.AuditEvents').entries({
        ID: cds.utils.uuid(),
        request_ID: requestId,
        at: Number.isNaN(parsedTime.getTime()) ? new Date().toISOString() : parsedTime.toISOString(),
        actorType: actorId === 'system' || actorId === 'anonymous' ? 'SYSTEM' : 'USER',
        actorId,
        actorName,
        event,
        message: LABELS[event] || 'Application audit event recorded',
        details,
      }))
    })

    await super.init()
  }
}
