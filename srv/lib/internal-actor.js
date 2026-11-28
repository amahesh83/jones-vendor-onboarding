'use strict'

const cds = require('@sap/cds')
const W = require('./workflow')
const { fail } = require('./util')

const ALL_ROLES = Object.values(W.ROLES)

/**
 * CAP's XSUAA middleware stores the authenticated principal in cds.context.user.
 * The development login also sets req.user, so support that for local runs.
 */
function actorOf (req) {
  const u = req?.user || cds.context?.user
  if (!u || u.id === 'anonymous' || u._is_anonymous) fail(401, 'LOGIN', 'Please sign in.')
  const roles = ALL_ROLES.filter(r => u.is(r))
  if (!roles.length) fail(403, 'NO_ROLE', 'You don\'t have access to Vendor Onboarding yet. Ask IT for one of the VOB roles.')
  const name = u.attr?.name || [u.attr?.givenName, u.attr?.familyName].filter(Boolean).join(' ') || u.id
  return { type: 'USER', id: u.id, name, email: u.attr?.email || u.id, roles }
}

module.exports = { actorOf }
