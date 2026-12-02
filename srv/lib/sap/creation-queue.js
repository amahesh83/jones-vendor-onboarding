'use strict'
// Durable transactional outbox; no DB transaction is held during the SAP call.
const cds = require('@sap/cds')
const JOBS = 'jones.vob.SapCreationJobs'
const LOG = cds.log('vob-sap-queue')
let draining
const stamp = () => new Date().toISOString()
async function enqueue (requestId) {
  await UPSERT.into(JOBS).entries({ requestId, state: 'READY', attempts: 0, nextAttemptAt: stamp(), leaseUntil: null, owner: null, lastError: null })
}
async function retryFailed (requestId) {
  const changed = await UPDATE(JOBS).set({ state: 'READY', attempts: 0, nextAttemptAt: stamp(), leaseUntil: null, owner: null, lastError: null }).where({ requestId, state: 'FAILED' })
  return Number(changed) > 0
}
async function drain () {
  const jobs = await cds.tx(() => SELECT.from(JOBS).where`(state = 'READY' and nextAttemptAt <= ${stamp()}) or (state = 'WORKING' and leaseUntil < ${stamp()})`)
  for (const job of jobs) {
    const owner = cds.utils.uuid()
    const claimed = await cds.tx(() => UPDATE(JOBS).set({ state: 'WORKING', owner, leaseUntil: new Date(Date.now() + 300000).toISOString(), attempts: job.attempts + 1 }).where`requestId = ${job.requestId} and ((state = 'READY' and nextAttemptAt <= ${stamp()}) or (state = 'WORKING' and leaseUntil < ${stamp()}))`)
    if (!claimed) continue
    try {
      const R = require('../requests')
      let request = await cds.tx(() => SELECT.one.from(R.E.R).columns('status').where({ ID: job.requestId }))
      if (request?.status === 'CREATING') {
        await R.createInSap(job.requestId, { attempt: job.attempts + 1 })
        request = await cds.tx(() => SELECT.one.from(R.E.R).columns('status').where({ ID: job.requestId }))
      }
      if (['CONFIRMATION_PENDING', 'CONFIRMATION_ERROR'].includes(request?.status)) {
        await R.confirmInSap(job.requestId, { attempt: job.attempts + 1 })
        request = await cds.tx(() => SELECT.one.from(R.E.R).columns('status').where({ ID: job.requestId }))
      }
      if (request?.status === 'CREATED') await R.sendCreatedNotifications(job.requestId)
      await cds.tx(() => UPDATE(JOBS).set({ state: 'DONE', owner: null, leaseUntil: null }).where({ requestId: job.requestId, owner }))
    } catch (e) {
      const attempts = job.attempts + 1
      const delays = cds.env.requires?.vob?.retryDelays || [0, 2000, 5000]
      const request = await cds.tx(() => SELECT.one.from('jones.vob.VendorRequests').columns('status', 'sapMessagesJson').where({ ID: job.requestId }))
      if (request?.status === 'CREATED') {
        if (attempts >= delays.length) {
          await cds.tx(async () => {
            const U = require('../util')
            await U.audit(job.requestId, U.SYSTEM, 'CREATED_EMAIL_FAILED', 'SAP created the vendor, but created-number email delivery exhausted automatic retries. An admin can retry the failed notices.')
            await UPDATE(JOBS).set({ state: 'FAILED', lastError: String(e.message).slice(0, 500), owner: null, leaseUntil: null }).where({ requestId: job.requestId, owner })
          })
        } else {
          await cds.tx(() => UPDATE(JOBS).set({ state: 'READY', nextAttemptAt: new Date(Date.now() + delays[attempts]).toISOString(), owner: null, leaseUntil: null, lastError: String(e.message).slice(0, 500) }).where({ requestId: job.requestId, owner }))
        }
      } else if (['CONFIRMATION_PENDING', 'CONFIRMATION_ERROR'].includes(request?.status)) {
        if (attempts >= delays.length) {
          const messages = (Array.isArray(e.messages) && e.messages.length
            ? e.messages
            : [{ type: 'E', id: 'VOB', number: e.kind || 'CONFIRM', text: e.message || 'SAP confirmation returned no diagnostic message.' }])
            .map(m => ({
              type: String(m.type || 'E').slice(0, 1),
              id: String(m.id || 'VOB').slice(0, 12),
              number: String(m.number || '').slice(0, 12),
              field: String(m.field || '').slice(0, 120),
              text: String(m.text || m.message || e.message || 'SAP confirmation returned no diagnostic message.').slice(0, 1000),
            }))
          const plain = String(e.message || 'SAP created the vendor, but its sensitive fields are not confirmed. Retry confirmation only; do not recreate the vendor.').slice(0, 1000)
          LOG.error('SAP_CONFIRMATION_FAILED', JSON.stringify({
            requestId: job.requestId,
            vendorNumber: request.sapVendorNumber,
            kind: e.kind || 'UNKNOWN',
            remoteStatus: e.remoteStatus || null,
            messages,
          }))
          await cds.tx(async () => {
            const U = require('../util')
            await UPDATE('jones.vob.VendorRequests').set({ status: 'CONFIRMATION_ERROR', sapConfirmationJson: JSON.stringify({ kind: e.kind || 'UNKNOWN', plain, messages }) }).where({ ID: job.requestId, status: { in: ['CONFIRMATION_PENDING', 'CONFIRMATION_ERROR'] } })
            await U.audit(job.requestId, U.SYSTEM, 'SAP_CONFIRMATION_ERROR', 'Vendor exists in SAP, but its initial sensitive-field confirmation failed. The vendor number is retained; retry will not create another vendor.')
            await UPDATE(JOBS).set({ state: 'FAILED', lastError: String(e.message).slice(0, 500), owner: null, leaseUntil: null }).where({ requestId: job.requestId, owner })
          })
        } else {
          await cds.tx(() => UPDATE(JOBS).set({ state: 'READY', nextAttemptAt: new Date(Date.now() + delays[attempts]).toISOString(), owner: null, leaseUntil: null, lastError: String(e.message).slice(0, 500) }).where({ requestId: job.requestId, owner }))
        }
      } else if (request?.status === 'SAP_ERROR') {
        // createInSap may already have persisted the authoritative SAP field
        // messages before a later operation (for example, admin notification)
        // throws. Never replace those diagnostics with an empty queue error.
        await cds.tx(async () => {
          const U = require('../util')
          const saved = U.parseJson(request.sapMessagesJson, null)
          const hasDiagnostics = Array.isArray(saved?.messages) && saved.messages.length > 0
          if (!hasDiagnostics) {
            const messages = [{ type: 'E', id: 'VOB', number: 'WORKER', text: 'The SAP worker stopped unexpectedly after retries. Check the CAP application log using this request ID before retrying.' }]
            await UPDATE('jones.vob.VendorRequests').set({ sapMessagesJson: JSON.stringify({ kind: 'WORKER', plain: 'SAP processing could not complete. An administrator can retry this request after checking the application log.', messages }) }).where({ ID: job.requestId, status: 'SAP_ERROR' })
          }
          await U.audit(job.requestId, U.SYSTEM, 'SAP_CREATION_WORKER_ERROR', 'SAP error details were preserved after a later queue operation failed.')
          await UPDATE(JOBS).set({ state: 'FAILED', lastError: String(e.message).slice(0, 500), owner: null, leaseUntil: null }).where({ requestId: job.requestId, owner })
        })
      } else if (attempts >= delays.length) {
        await cds.tx(async () => {
          const R = require('../requests'), U = require('../util')
          const messages = [{ type: 'E', id: 'VOB', number: 'WORKER', text: 'The SAP worker stopped unexpectedly after retries. Check the CAP application log using this request ID before retrying.' }]
          await UPDATE(R.E.R).set({ status: 'SAP_ERROR', sapMessagesJson: JSON.stringify({ kind: 'WORKER', plain: 'SAP processing could not complete. An administrator can retry this request after checking the application log.', messages }) }).where({ ID: job.requestId, status: 'CREATING' })
          await U.audit(job.requestId, U.SYSTEM, 'SAP_ERROR', 'Persistent creation job exhausted retries; administrator retry required.')
          await UPDATE(JOBS).set({ state: 'FAILED', lastError: String(e.message).slice(0, 500), owner: null, leaseUntil: null }).where({ requestId: job.requestId, owner })
        })
      } else {
        await cds.tx(() => UPDATE(JOBS).set({ state: 'READY', nextAttemptAt: new Date(Date.now() + delays[attempts]).toISOString(), owner: null, leaseUntil: null, lastError: String(e.message).slice(0, 500) }).where({ requestId: job.requestId, owner }))
      }
    }
  }
}
function flush () {
  if (!draining) draining = drain().finally(() => { draining = null })
  return draining
}
async function idle () {
  for (let i = 0; i < 400; i++) {
    await flush()
    const todo = await cds.tx(() => SELECT.one.from(JOBS).where`state = 'READY' or state = 'WORKING'`)
    if (!todo) return
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw new Error('SAP queue did not become idle')
}
module.exports = { enqueue, retryFailed, flush, idle }
