// Two separate Node processes use the same SQLite DB, proving restart recovery.
process.env.CDS_ENV = 'test'
const cds = require('@sap/cds')
;(async () => {
  const [mode, filename] = process.argv.slice(2)
  cds.env.requires.db.credentials = { url: filename }
  const model = await cds.load('db')
  cds.model = cds.linked(model)
  const db = await cds.connect.to('db')
  const queue = require('../../srv/lib/sap/creation-queue')
  const id = '11111111-1111-4111-8111-111111111111'
  if (mode === 'persist') {
    await cds.deploy(model).to(db)
    await cds.tx(async () => {
      await require('../../srv/lib/seed-config').seed()
      const request = { ID: id, requestNumber: 'VOB-2099-90001', companyName: 'Restart Synthetic Ltd', companyCode: 'IE01', country: 'IE', accountType: 'YBIV', paymentTerms: '60EOM', currency: 'EUR', status: 'CREATING', round: 1, requesterEmail: 'requester@example.test', vendorEmail: 'vendor@example.test' }
      await INSERT.into('jones.vob.VendorRequests').entries(request)
      const route = require('../../srv/lib/workflow').routeFor(request)
      await INSERT.into('jones.vob.ApprovalSteps').entries(route.steps.map((step, index) => ({ request_ID: id, round: 1, step: step.code, decision: 'APPROVED', userId: `synthetic-approver-${index}`, userName: 'Synthetic Approver', comment: 'Restart recovery test approval', decidedAt: new Date().toISOString() })))
      await queue.enqueue(id)
    })
  } else {
    await queue.idle()
    const row = await SELECT.one.from('jones.vob.VendorRequests').where({ ID: id })
    const job = await SELECT.one.from('jones.vob.SapCreationJobs').where({ requestId: id })
    if (row.status !== 'CREATED' || job.state !== 'DONE') throw new Error('Recovery did not create the vendor')
    console.log('RECOVERED', row.sapVendorNumber)
  }
  await db.disconnect()
})().catch(e => { console.error(e); process.exitCode = 1 })
