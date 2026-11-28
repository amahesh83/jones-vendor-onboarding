'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const pkg = require('../package.json')

test('all CAP profiles send audit events to the database sink', () => {
  const requires = pkg.cds.requires
  const expectedOutbox = { '[development]': false, '[test]': false, '[hybrid]': false, '[production]': false }
  for (const [profile, outbox] of Object.entries(expectedOutbox)) {
    assert.deepEqual(requires[profile]['audit-log'], {
      kind: 'audit-log-to-database',
      outbox,
    }, `${profile} must not fall back to the console or premium service`)
  }
  assert.equal(requires.kinds['audit-log-to-database'].impl, 'srv/lib/audit-log-to-database.js')
})
