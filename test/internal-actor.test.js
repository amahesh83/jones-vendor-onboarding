'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const cds = require('@sap/cds')
const { actorOf } = require('../srv/lib/internal-actor')

test('staff identity uses the CAP context populated by XSUAA', () => {
  const previous = cds.context
  cds.context = {
    user: new cds.User({
      id: 'maynor@example.test',
      roles: ['VOB_Requester'],
      attr: { name: 'Test Staff', email: 'maynor@example.test' }
    })
  }

  try {
    assert.deepEqual(actorOf({}), {
      type: 'USER',
      id: 'maynor@example.test',
      name: 'Test Staff',
      email: 'maynor@example.test',
      roles: ['VOB_Requester']
    })
  } finally {
    cds.context = previous
  }
})

test('staff identity still supports development middleware and rejects anonymous users', () => {
  const previous = cds.context
  cds.context = undefined

  try {
    const developmentUser = new cds.User({ id: 'dev@example.test', roles: ['VOB_Requester'] })
    assert.equal(actorOf({ user: developmentUser }).id, 'dev@example.test')
    assert.throws(() => actorOf({}), error => error.status === 401 && error.code === 'LOGIN')
  } finally {
    cds.context = previous
  }
})
