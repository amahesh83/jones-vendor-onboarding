'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { TextEncoder } = require('node:util')
const { zipSync } = require('fflate')
const entries = {}
function collect (folder, prefix = '') {
  for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
    const name = prefix + item.name
    if (item.isDirectory()) collect(path.join(folder, item.name), name + '/')
    else {
      const contents = fs.readFileSync(path.join(folder, item.name), 'utf8')
      // abapGit's offline ZIP importer expects LF line endings. The workspace
      // may be checked out with CRLF on Windows, so normalize text exports.
      entries[name] = new TextEncoder().encode(contents.replace(/\r\n?/g, '\n'))
    }
  }
}
collect(path.join(__dirname, '..', 'abap'))
fs.mkdirSync(path.join(__dirname, '..', 'gen'), { recursive: true })
fs.writeFileSync(path.join(__dirname, '..', 'gen', 'zvob-abapgit.zip'), zipSync(entries))
