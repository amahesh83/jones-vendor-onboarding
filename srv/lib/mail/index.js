'use strict'
/*
 * Mail adapter:
 *   local (default): nothing leaves the machine; the email is kept in the
 *                    Notifications table and shown in the dev mailbox.
 *   graph:           Microsoft Graph sendMail through the BTP destination
 *                    configured as cds.requires['vob-graph'].
 * Every email is logged (recipient, subject, template). Bodies are stored only
 * by the local adapter, so one-time codes never sit in a production database.
 */
const cds = require('@sap/cds')
const { T } = require('./templates')
const { iso, now, settings, isProduction, fail } = require('../util')

const configuredKind = () => cds.env.requires?.vob?.mail || 'local'
const testMailboxAllowed = () => !isProduction() || (process.env.VOB_ENVIRONMENT === 'nonprod' && process.env.VOB_ALLOW_TEST_MAILBOX === 'true')

async function mode () {
  const row = await SELECT.one.from('jones.vob.Settings').where({ name: 'mailMode' })
  const selected = row?.value
  if (selected === 'actual') return 'actual'
  if (selected === 'test' && testMailboxAllowed()) return 'test'
  const baseKind = configuredKind()
  return baseKind === 'local' && testMailboxAllowed() ? 'test' : 'actual'
}

async function activeKind () {
  return (await mode()) === 'test' ? 'local' : 'graph'
}

async function sendGraph ({ to, subject, html }) {
  const graph = await cds.connect.to('vob-graph')
  const s = await settings()
  await graph.send({
    method: 'POST',
    path: `/v1.0/users/${encodeURIComponent(s.senderAddress)}/sendMail`,
    data: {
      message: { subject, body: { contentType: 'HTML', content: html }, toRecipients: to.map(a => ({ emailAddress: { address: a } })) },
      saveToSentItems: false,
    },
  })
}

/**
 * Send one email from a template.
 * opts: { to: string|string[], template, data, requestId, actionUrl, code }
 */
async function send ({ to, template, data, requestId, actionUrl, code, throwOnFailure = true }) {
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean)
  if (!recipients.length) return
  const { subject, html, text } = T[template](data)
  const k = await activeKind()
  if (k === 'local' && isProduction() && !testMailboxAllowed()) {
    throw new Error('The test mailbox is unavailable in this deployment. Use actual email or ask an administrator to enable it for non-production.')
  }
  const row = {
    ID: cds.utils.uuid(), request_ID: requestId || null, toAddress: recipients.join(', '), subject, template,
    channel: k, createdAt: iso(now()), status: 'SENT',
  }
  let deliveryFailed = false
  if (k === 'local') Object.assign(row, { html, text, actionUrl: actionUrl || null, code: code || null })
  else {
    try { await sendGraph({ to: recipients, subject, html }) } catch (e) {
      deliveryFailed = true
      row.status = 'FAILED'
      row.error = String(e.message).slice(0, 500)
      cds.log('vob-mail').error('Email failed', e)
    }
  }
  await INSERT.into('jones.vob.Notifications').entries(row)
  if (deliveryFailed && throwOnFailure) fail(424, 'EMAIL_FAILED', 'Email delivery failed. This action was not completed; check the mail configuration before retrying.')
  return { sent: !deliveryFailed, notificationId: row.ID }
}

/** Email addresses for an approver role from the admin-maintained directory. */
async function roleRecipients (role) {
  const rows = await SELECT.from('jones.vob.RoleDirectory').where({ role })
  if (!rows.length) fail(503, 'MISSING_RECIPIENTS', `No email recipients are configured for ${role}. Ask a master data admin to add the role in Admin → Configuration before continuing.`)
  return rows.map(r => r.email)
}

module.exports = { send, roleRecipients, kind: activeKind, mode, testMailboxAllowed }
