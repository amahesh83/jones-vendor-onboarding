'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveScannerCredentials, scannerUrl } = require('../srv/lib/files')

test('malware scanner credentials resolve from the named Cloud Foundry binding', () => {
  const credentials = { uri: 'https://scanner.example.test', username: 'fixture', password: 'fixture-secret' }
  const vcapServices = JSON.stringify({
    'malware-scanner': [{ name: 'vob-malware-scanner', label: 'malware-scanner', credentials }],
  })
  assert.deepEqual(resolveScannerCredentials({ requires: {}, vcapServices }), credentials)
})

test('malware scanner credentials resolve from a configured CAP requires alias', () => {
  const credentials = { uri: 'https://scanner.example.test', username: 'fixture', password: 'fixture-secret' }
  assert.deepEqual(resolveScannerCredentials({ requires: { 'malware-scanner': { credentials } }, vcapServices: '{}' }), credentials)
})

test('malware scanner resolution returns no credentials for malformed or absent bindings', () => {
  assert.equal(resolveScannerCredentials({ requires: {}, vcapServices: '{' }), undefined)
  assert.equal(resolveScannerCredentials({ requires: {}, vcapServices: '{}' }), undefined)
})

test('malware scanner endpoint adds HTTPS when the binding provides only a host name', () => {
  assert.equal(scannerUrl('malware-scanner.cf.eu10.hana.ondemand.com').href, 'https://malware-scanner.cf.eu10.hana.ondemand.com/scan')
  assert.equal(scannerUrl('https://scanner.example.test/').href, 'https://scanner.example.test/scan')
})
