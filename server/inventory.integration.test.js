import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express from 'express'
import { MongoClient, ObjectId } from 'mongodb'
import { createAuthenticationApi } from './authentication-api.js'
import { hashPassword } from './authentication-store.js'
import { sendNextOverdueReminder } from './overdue-reminders.js'
import { manilaMinute } from '../shared/loan-status.js'

test('college inventory workflows on an isolated MongoDB database', { timeout: 360000 }, async t => {
  const uri = process.env.MONGODB_URI
  assert.ok(uri, 'A MongoDB replica set or Atlas URI is required.')
  const dbName = 'SRqa_' + randomUUID().replaceAll('-', '')
  const client = await new MongoClient(uri).connect()
  const db = client.db(dbName)
  const password = randomUUID()
  const { api, inventory, close } = createAuthenticationApi({ uri, databaseName: dbName })
  const app = express()
  app.use('/api/auth', api)
  app.use('/api/inventory', inventory)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await close()
    try {
      for (const collection of await db.collections()) await collection.drop()
    } finally { await client.close() }
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  const cookies = {}
  const timings = []
  const slowCalls = []
  async function call(actor, path, body, expected = 200) {
    const started = performance.now()
    const res = await fetch(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', cookie: cookies[actor] || '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const elapsed = Math.round(performance.now() - started)
    timings.push(elapsed)
    if (elapsed > 3000) slowCalls.push(path.replace(/[a-f0-9]{24}/g, ':id') + ' ' + elapsed + 'ms')
    const cookie = res.headers.get('set-cookie')
    if (path === 'auth/detect-role') {
      assert.equal(cookie, null)
      assert.equal(res.headers.get('cache-control'), 'no-store')
    }
    if (cookie) cookies[actor] = cookie.split(';')[0]
    const result = res.status === 204 ? {} : await res.json()
    assert.ok([expected].flat().includes(res.status), path + ' returned ' + res.status + ': ' + JSON.stringify(result))
    return { ...result, httpStatus: res.status }
  }
  const email = role => role + '@example.test'
  await db.collection('Authentication').insertOne({ kind: 'account', email: email('admin'), role: 'admin', active: true, passwordHash: await hashPassword(password) })
  const stock = (actor,path,body,status) => call(actor,'inventory/' + path,body,status)
  const workspace = actor => stock(actor,'workspace')
  const login = actor => call(actor,'auth/login',{username:actor,password})
  let category, location, supplier, item, loan, pending, loanTwo, accountTwo, facultyPassword
  const day = new Date(Date.now() + 86400000).toISOString().slice(0,10)
  const makeLoan = (actor,quantity) => stock(actor,'requests',{ itemId:item,quantity,start:day,due:day,purpose:'Robotics lab' })
  const details = () => ({ name:'Robotic arm',code:'ARM-001',kind:'equipment',unit:'piece',quantity:2,reorder:1,category,location,suppliers:[supplier] })
  await t.test('overdue emails use Manila dates, current faculty email and one reminder per due date', async t => {
    const accounts = db.collection('Authentication')
    const requests = db.collection('StockRequests')
    const { insertedIds: faculty } = await accounts.insertMany([
      { kind:'account', email:'overdue-qa@college.edu.ph', role:'faculty', active:true, fullName:'QA Faculty' },
      { kind:'account', email:'overdue-qa@example.test', role:'faculty', active:true },
    ])
    t.after(() => accounts.deleteMany({ _id:{ $in:Object.values(faculty) } }))
    const loan = {
      facultyId:String(faculty[0]), faculty:'old-address@example.test', itemName:'Robotics kit',
      code:'ROBOT-01', quantity:2, status:'Borrowed', due:'2026-12-09',
    }
    const { insertedIds: loans } = await requests.insertMany([
      loan, { ...loan, status:'Returned' }, { ...loan, deletedAt:new Date() },
    ])
    t.after(() => requests.deleteMany({ _id:{ $in:Object.values(loans) } }))
    const messages = []
    let delivery = 503
    const send = async params => { messages.push(params); return delivery }
    const sweep = now => sendNextOverdueReminder(db,send,new Date(now))
    assert.equal(await sweep('2026-12-09T15:59:59Z'),'empty')
    assert.deepEqual(await Promise.all([
      sweep('2026-12-09T16:00:00Z'), sweep('2026-12-09T16:00:00Z'),
    ]).then(results => results.sort()),['deferred','empty'])
    assert.equal(await sweep('2026-12-09T16:59:59Z'),'empty')
    assert.equal(messages.length,1)
    delivery = 200
    assert.equal(await sweep('2026-12-09T17:00:00Z'),'sent')
    assert.equal(await sweep('2026-12-09T19:00:00Z'),'empty')
    assert.deepEqual(messages[0],{
      to_email:'overdue-qa@college.edu.ph', borrower_name:'QA Faculty', item_name:'Robotics kit',
      item_code:'ROBOT-01', quantity:2, due_date:'2026-12-09',
    })
    assert.deepEqual(messages[1],messages[0])
    assert.ok((await requests.findOne({ _id:loans[0] })).overdueEmail.sentAt)

    await requests.updateOne({ _id:loans[0] },{ $set:{ due:'2026-12-10', deletedAt:new Date(), forceDeleted:true } })
    assert.equal(await sweep('2026-12-10T15:59:59Z'),'empty')
    assert.equal(await sweep('2026-12-10T16:00:00Z'),'sent')
    assert.equal(messages[2].due_date,'2026-12-10')

    await requests.updateOne({ _id:loans[0] },{ $set:{ facultyId:String(faculty[1]), due:'2026-12-11' } })
    assert.equal(await sweep('2026-12-11T16:00:00Z'),'skipped')
    assert.equal(await sweep('2026-12-11T16:01:00Z'),'empty')
    assert.equal(messages.length,3)

    await requests.updateOne({ _id:loans[0] },{ $set:{ facultyId:String(faculty[0]), due:'2026-12-12', dueTime:'10:30' } })
    assert.equal(await sweep('2026-12-12T02:29:59Z'),'empty')
    assert.equal(await sweep('2026-12-12T02:30:00Z'),'sent')
    assert.equal(messages[3].due_date,'2026-12-12 10:30')
    await requests.updateOne({ _id:loans[0] },{ $set:{ dueTime:'11:45' } })
    assert.equal(await sweep('2026-12-12T03:44:59Z'),'empty')
    assert.equal(await sweep('2026-12-12T03:45:00Z'),'sent')
    assert.equal(messages[4].due_date,'2026-12-12 11:45')
  })

  await t.test('valid sessions, all three roles and Admin account management', async () => {
    await call('guest','inventory/workspace',undefined,401)
    await call('guest','auth/login',{username:'admin',password:'incorrect'},401)
    const wrongPassword = await call('guest','auth/detect-role',{username:'admin',password:'incorrect'},401)
    const unknownAccount = await call('guest','auth/detect-role',{username:'unknown',password},401)
    assert.deepEqual(wrongPassword, unknownAccount)
    assert.equal(wrongPassword.role, undefined)

    const preview = await call('guest','auth/detect-role',{username:'admin',password})
    assert.deepEqual(preview, { role: 'admin', httpStatus: 200 })
    assert.equal((await call('guest','auth/session')).user, null)
    await login('admin')
    for (const actor of ['custodian','faculty','faculty2']) {
      const role = actor === 'faculty2' ? 'faculty' : actor
      const account = await stock('admin','accounts',{username:actor,email:email(actor),fullName:actor,role,active:true,password})
      if (actor === 'faculty2') accountTwo = account.id
      const preview = await call('guest','auth/detect-role',{username:actor,password})
      assert.deepEqual(preview, { role, httpStatus: 200 })
      await login(actor)
      assert.equal((await call(actor,'auth/session')).user.role,role)
    }
    await stock('faculty','accounts',{},403)
    await stock('faculty','reports?type=inventory',undefined,403)
    await stock('faculty','admin-items',{},403)
    await stock('custodian','accounts',{},403)
    assert.ok(Array.isArray((await stock('custodian','reports?type=inventory')).rows))
    const view = await workspace('custodian')
    assert.deepEqual(view.accounts,[])
    assert.equal(view.profile.username,'custodian')
    assert.equal(view.overdueEmailEnabled,false)
  })

  await t.test('Admin and Custodian profile changes apply only to the current account', async () => {
    const body = { email: 'PROFILE@example.test', fullName: 'Profile Test', employeeNo: 'AD-12' }
    await stock('guest', 'profile', body, 401)
    const custodianEmail = email('custodian-profile')
    const { account:staff } = await stock('custodian','profile',{
      ...body, email:custodianEmail, id:accountTwo, role:'admin', active:false,
    })
    assert.deepEqual([staff.email,staff.role,staff.active],[custodianEmail,'custodian',true])
    assert.equal((await workspace('custodian')).profile._id,staff._id)
    await stock('admin', 'profile', { ...body, email: email('faculty') }, 409)
    const { account } = await stock('admin', 'profile', { ...body, id: accountTwo, role: 'faculty', active: false })
    const session = await call('admin', 'auth/session')
    assert.equal(session.user.id, account._id)
    assert.equal(session.user.email, 'profile@example.test')
    assert.equal(session.user.role, 'admin')
    assert.equal(account.fullName, 'Profile Test')
    assert.equal(account.employeeNo, 'AD-12')
    assert.equal(account.passwordHash, undefined)
    assert.equal((await call('faculty2', 'auth/session')).user.email, email('faculty2'))
  })

  await t.test('directory, inventory create/edit/search data and stock history',async () => {
    category = (await stock('admin','directory',{kind:'category',name:'Electronics'})).id
    location = (await stock('custodian','directory',{kind:'location',name:'Lab one',roomCode:'L1'})).id
    supplier = (await stock('custodian','directory',{kind:'supplier',name:'Supplier one'})).id
    item = (await stock('custodian','items',details())).id
    await stock('custodian','items',{...details(),id:item,description:'Educational robot'})
    await stock('custodian','items',details(),409)
    await stock('faculty','items',details(),403)
    await stock('faculty','items/' + item + '/movement',{ type:'STOCK_IN',quantity:1,remarks:'Unauthorized' },403)
    await stock('faculty','items/' + item + '/retire',{ reason:'Unauthorized' },403)
    await stock('faculty','directory',{ kind:'category',name:'Unauthorized' },403)
    const { id:staffCategory } = await stock('custodian','directory',{ kind:'category',name:'Custodian category' })
    await stock('custodian','directory',{ kind:'category',name:'Custodian category',description:'Updated by stockroom staff',id:staffCategory })
    const view = await workspace('faculty')
    assert.ok(view.items.some(i=>i.code === 'ARM-001' && i.description === 'Educational robot'))
    assert.equal(view.accounts.length,0)
    assert.equal(view.transactions.length,0)
  })

  await t.test('competing approvals, unavailable stock and faculty privacy',async () => {
    loan = (await makeLoan('faculty',2)).id
    pending = (await makeLoan('faculty2',2)).id
    assert.equal((await workspace('custodian')).items[0].available,2)
    const results = await Promise.all([[loan,'custodian'],[pending,'admin']].map(([ref,actor]) =>
      stock(actor,'requests/' + ref + '/review',{action:'approve'},[200,409])))
    assert.deepEqual(results.map(r=>r.httpStatus).sort(),[200,409])
    if (results[1].httpStatus === 200) [loan,pending] = [pending,loan]
    const view = await workspace('admin')
    const approved = view.requests.find(record => record._id === loan)
    const reviewerRole = results[1].httpStatus === 200 ? 'admin' : 'custodian'
    const reviewer = view.accounts.find(account=>account.role === reviewerRole)
    assert.equal(approved.reviewedBy,reviewer.email)
    assert.equal(approved.reviewedByName,reviewer.fullName)
    assert.equal(approved.reviewedByRole,reviewerRole)
    assert.equal(view.items[0].available,0)
    assert.equal(view.items[0].borrowed,2)
    await stock('admin','admin-items',{ ...details(), id:item, quantity:0, condition:'available',
      previous:{available:0,borrowed:2,damaged:0,missing:0} })
    const edited = (await workspace('admin')).items[0]
    assert.equal(edited.borrowed,2)
    assert.equal(edited.status,'On loan')
    assert.equal(edited.location,view.items[0].location)
    assert.deepEqual(edited.suppliers,view.items[0].suppliers)
    assert.equal(view.transactions.filter(m=>m.type === 'STOCK_OUT').length,1)
    assert.equal((await workspace('faculty')).items.length,0)
    await stock('custodian','items/' + item + '/retire',{reason:'unusable'},409)
    await stock('admin','items/' + item + '/retire',{reason:'unusable'},409)
    await stock('faculty','requests',{itemId:item,quantity:1,start:day,due:day,purpose:'Another lab'},409)
    await stock('admin','requests/' + pending + '/review',{action:'reject',reason:'Equipment already on loan'})
    const owner = view.requests.find(r=>r._id === loan).faculty.split('@')[0]
    const other = owner === 'faculty' ? 'faculty2' : 'faculty'
    assert.ok(!(await workspace(other)).requests.some(r=>r._id===loan))
    await stock(other,'requests/' + loan + '/return',{damaged:0,missing:0},409)
    await stock(owner,'requests/' + loan + '/return',{damaged:2,missing:1,notes:'Invalid count'},400)
    await stock(owner,'requests/' + loan + '/return',{damaged:1,missing:0,notes:'Gripper damaged'})
    await stock(owner,'requests/' + loan + '/return',{damaged:0,missing:0},409)
    const returned = (await workspace('custodian')).items[0]
    assert.deepEqual([returned.available,returned.borrowed,returned.damaged],[1,0,1])
  })
  await t.test('custom approval dates, incident decisions and reports',async () => {
    await stock('admin','requests/' + loan + '/incident',{fineCents:12500,reason:'Repair assessment'})
    loanTwo = (await makeLoan('faculty',1)).id
    const review = { action:'approve', start:day, due:'2099-12-31' }
    await stock('faculty','requests/' + loanTwo + '/review',review,403)
    await stock('admin','requests/' + loanTwo + '/review',review)
    const approved = (await workspace('custodian')).requests.find(record => record._id === loanTwo)
    assert.equal(approved.reviewedBy,(await call('admin','auth/session')).user.email)
    assert.equal(approved.reviewedByRole,'admin')
    await stock('faculty','requests/' + loanTwo + '/return',{damaged:0,missing:1,notes:'Missing during return'})
    await stock('admin','requests/' + loanTwo + '/incident',{fineCents:0,reason:'Fine waived'})
    const report = await stock('admin','reports?type=inventory')
    assert.equal(report.rows[0][6],1)
    assert.equal(report.rows[0][7],1)
    const loans = await stock('admin','reports?type=borrowing')
    assert.equal(loans.rows.length,3)
    assert.ok(loans.rows.some(r=>r.includes(125)))
    assert.equal((await stock('admin','reports?type=borrowing&from=2099-01-01')).rows.length,0)
  })
  await t.test('audited stock receipt, retry, retirement and account deactivation',async () => {
    const receive = { operationId:randomUUID(), type:'STOCK_IN',quantity:1,remarks:'Replacement' }
    await stock('custodian','items/' + item + '/movement',receive)
    await stock('custodian','items/' + item + '/movement',receive)
    assert.equal((await workspace('custodian')).items[0].available,1)
    const another = (await makeLoan('faculty2',1)).id
    await stock('custodian','items/' + item + '/retire',{reason:'Assembly unusable'})
    const view = await workspace('admin')
    assert.equal(view.items[0].status,'Retired')
    assert.equal(view.requests.find(r=>r._id===another).status,'Rejected')
    assert.ok(view.transactions.some(m=>m.type==='RETIRE'))
    await stock('admin','accounts',{id:accountTwo,role:'faculty',active:false,fullName:'Faculty two',email:email('faculty2')})
    await stock('faculty2','workspace',undefined,401)
    const inactive = await call('guest','auth/detect-role',{username:'faculty2',password},401)
    assert.equal(inactive.role, undefined)
    await call('faculty','auth/logout',{},204)
    await stock('faculty','workspace',undefined,401)
  })
  await t.test('supply receipts, releases, corrections and unusable stock',async () => {
    const fields = { ...details(), kind: 'supply', name: 'Jumper wires', code: 'WIRE-01', quantity: 8 }
    const { id: supply } = await stock('custodian','items',fields)
    const path = 'items/' + supply + '/movement'
    await stock('custodian',path,{ type:'STOCK_OUT', quantity:2, remarks:'Lab use' })
    await stock('custodian',path,{ type:'ADJUSTMENT', direction:'decrease', quantity:3, remarks:'Count correction' })
    await stock('custodian',path,{ type:'DAMAGE', quantity:2, remarks:'Frayed insulation' })
    await stock('custodian',path,{ type:'STOCK_OUT', quantity:2, remarks:'Insufficient stock' },409)
    const view = await workspace('custodian')
    const row = view.items.find(i=>i._id===supply)
    assert.deepEqual([row.available,row.damaged,row.status],[1,2,'Low stock'])
  })
  await t.test('Admins manage inventory, stock and related directory records', async () => {
    const lab = await stock('admin', 'directory', { kind: 'location', name: 'Admin lab', roomCode: 'A1' })
    const vendor = await stock('admin', 'directory', { kind: 'supplier', name: 'Admin supplier' })
    await stock('admin', 'directory', { id: lab.id, kind: 'location', name: 'Admin lab', roomCode: 'A2' })
    const fields = { ...details(), code: 'ADMIN-EQP', location: lab.id, suppliers: [vendor.id] }
    const { id: itemId } = await stock('admin', 'items', fields)
    await stock('admin', 'items', { ...fields, id: itemId, name: 'Updated by Admin' })
    await stock('admin', 'items/' + itemId + '/movement', { type: 'STOCK_IN', quantity: 3, remarks: 'Admin stock receipt' })
    const active = (await workspace('admin')).items.find(entry => entry._id === itemId)
    assert.equal(active.available, 5)
    assert.equal(active.name, 'Updated by Admin')
    await stock('admin', 'items/' + itemId + '/retire', { reason: 'Admin archive check' })
    const archive = await workspace('admin')
    const archived = archive.items.find(entry => entry._id === itemId)
    assert.equal(archived.status, 'Retired')
    assert.equal(archived.retirementReason, 'Admin archive check')
    assert.equal(archive.directory.find(entry => entry._id === lab.id).roomCode, 'A2')
    const types = archive.transactions.filter(entry => entry.itemId === itemId).map(entry => entry.type)
    assert.deepEqual(types.sort(), ['EDIT', 'RETIRE', 'STOCK_IN', 'STOCK_IN'])
  })

  await t.test('Admin inventory forms preserve loan balances and track item conditions', async () => {
    const form = { name:'Robotics components', code:'ADMIN-FORM', category, quantity:4, unit:'set', condition:'damaged' }
    await stock('admin','admin-items',{ ...form, unit:'box' },400)
    const { id } = await stock('admin','admin-items',form)
    const previous = { available:0, damaged:4, missing:0, borrowed:0 }
    const edit = { ...form, id, previous, condition:'missing', quantity:3, unit:'piece' }
    await stock('admin','admin-items',edit)
    await stock('admin','admin-items',edit,409)
    const row = (await workspace('admin')).items.find(i => i._id === id)
    assert.deepEqual([row.available,row.damaged,row.missing,row.unit,row.status],[0,0,3,'piece','Missing'])
    await stock('admin','admin-items',{ ...edit, previous:{...previous, damaged:0, missing:3}, condition:'preserve', quantity:2 })
    const mixed = (await workspace('admin')).items.find(i => i._id === id)
    assert.deepEqual([mixed.available,mixed.missing],[2,3])
    await stock('admin','items/' + id + '/retire',{reason:'Complete inventory form test'})
  })

  await t.test('Custodian stock forms preserve supplies and detailed inventory settings', async () => {
    const form = {
      name:'Supply packs',code:'CUSTODIAN-FORM',category,quantity:4,unit:'bundle',condition:'available',
      inventoryDetails:{ kind:'supply',location,reorder:2,suppliers:[supplier] },
    }
    const { id } = await stock('custodian','admin-items',form)
    await stock('custodian','admin-items',{
      ...form,id,quantity:5,previous:{ available:4,borrowed:0,damaged:0,missing:0 },
      inventoryDetails:{ ...form.inventoryDetails,reorder:3 },
    })
    await stock('custodian','items/' + id + '/movement',{ type:'STOCK_OUT',quantity:1,remarks:'Issued to laboratory' })
    const supply = (await workspace('custodian')).items.find(i => i._id === id)
    assert.deepEqual([supply.kind,supply.location,supply.reorder,supply.unit,supply.available],['supply',location,3,'bundle',4])
    assert.deepEqual(supply.suppliers,[supplier])
    await stock('custodian','items/' + id + '/retire',{ reason:'Complete stock form test' })
  })

  await t.test('registration, role approval and single-use assisted recovery', async () => {
    const password = randomUUID().slice(0, 6)
    const fields = { username: 'New.Faculty', email: email('new'), password, confirmPassword: password, role: 'admin', active: true }
    await call('guest', 'auth/register', { ...fields, password: 'short', confirmPassword: 'short' }, 400)
    await call('guest', 'auth/register', { ...fields, confirmPassword: 'mismatch' }, 400)
    await call('guest', 'auth/register', fields, 201)
    await call('guest', 'auth/register', { ...fields, email: email('other'), username: 'NEW.FACULTY' }, 409)
    await call('guest', 'auth/login', { username: fields.username, password }, 403)
    const pending = (await workspace('admin')).accounts.find(a => a.email === fields.email)
    assert.equal(pending.active, false)
    assert.equal(pending.pendingApproval, true)
    assert.equal(pending.role, undefined)
    const approval = { id: pending._id, email: fields.email, fullName: 'New Faculty', active: true, role: 'faculty', approving: true }
    await stock('custodian', 'accounts', approval, 403)
    await stock('admin', 'accounts', approval)
    await stock('admin', 'accounts', approval, 409)
    await call('new', 'auth/login', { username: fields.username, password })
    const path = 'accounts/' + pending._id + '/recovery'
    await stock('new', path, {}, 403)
    const first = await stock('admin', path, {})
    const current = await stock('admin', path, {})
    const replacement = randomUUID().slice(0, 6)
    const reset = { email: fields.email, code: current.code, password: replacement, confirmPassword: replacement }
    await call('guest', 'auth/reset-password', { ...reset, code: first.code }, 400)
    await call('guest', 'auth/reset-password', reset)
    await call('guest', 'auth/reset-password', reset, 400)
    assert.equal((await call('new', 'auth/session')).user, null)
    await call('new', 'auth/login', { username: fields.username, password: replacement })
    facultyPassword = replacement
  })

  await t.test('Admin request edits and deletion preserve stock and protect active loans and incidents', async t => {
    const previous = { start:'2025-01-02', due:'2025-01-04', purpose:'Original lab request' }
    const borrower = (await call('new','auth/session')).user
    const requests = db.collection('StockRequests')
    const records = ['Pending','Borrowed','Rejected','Returned','Cancelled','Returned'].map(status => ({
      ...previous, itemName:'Loan action test', code:'QA-ACTION', faculty:borrower.email, quantity:1,
      status, facultyId:borrower.id, createdAt:new Date(),
    }))
    records.at(-1).incident = 'Open'
    const { insertedIds } = await requests.insertMany(records)
    t.after(async () => {
      const ids = { $in:Object.values(insertedIds) }
      await requests.deleteMany({ _id:ids })
      await db.collection('FacultyInbox').deleteMany({ requestId:ids })
    })
    const [pending,borrowed,rejected,returned,cancelled,incident] = Object.values(insertedIds).map(String)
    const path = (id,action) => 'requests/' + id + '/' + action
    const staffEdit = { status:'Pending', previous, start:day, due:day, purpose:'New lab request' }
    await stock('custodian',path(pending,'edit'),staffEdit)
    await stock('admin',path(pending,'edit'),staffEdit,409)
    await stock('admin',path(borrowed,'edit'),{status:'Borrowed',previous,due:day,start:day,purpose:'Ignored'})
    const actionView = await workspace('admin')
    const request = id => actionView.requests.find(record => record._id === id)
    assert.deepEqual([request(pending).start,request(pending).due,request(pending).purpose],[day,day,'New lab request'])
    assert.deepEqual([request(borrowed).start,request(borrowed).due,request(borrowed).purpose,request(borrowed).status],
      [previous.start,day,previous.purpose,'Borrowed'])
    await stock('admin',path(borrowed,'delete'),{},409)
    await stock('admin',path(incident,'delete'),{},409)
    await stock('custodian',path(rejected,'delete'),{})
    await stock('new',path(pending,'delete'),{},403)
    const retry = { operationId:randomUUID() }
    await stock('admin',path(pending,'delete'),retry)
    await stock('admin',path(pending,'delete'),retry)
    await stock('new',path(pending,'cancel'),{},409)
    for (const removed of [returned,cancelled]) await stock('admin',path(removed,'delete'),{})
    const result = await workspace('admin')
    for (const removed of [pending,rejected,returned,cancelled]) {
      assert.ok(!result.requests.some(record => record._id === removed))
    }
    assert.equal(await requests.countDocuments({ _id:{ $in:Object.values(insertedIds) }, deletedAt:{ $type:'date' } }),4)
    const messages = (await stock('new','inbox')).messages.filter(message => message.requestId === pending)
    assert.deepEqual(messages.map(message => message.type),['Removed','Updated'])
    assert.deepEqual(result.items,actionView.items)
    assert.deepEqual(result.transactions,actionView.transactions)
  })

  await t.test('report filters match active stock, overdue requests and movement categories', async () => {
    const inventory = await stock('admin','reports?type=inventory&scope=active&category=' + category)
    assert.ok(inventory.rows.length)
    assert.ok(inventory.rows.every(row => row[2] === 'Electronics' && row[8] !== 'Retired'))
    const archive = await stock('admin','reports?type=inventory&scope=archived&status=Retired')
    assert.ok(archive.rows.length && archive.rows.every(row => row[8] === 'Retired'))
    await stock('admin','reports?type=inventory&scope=bad',undefined,400)
    const dated = { code:'QA-BORROW', itemName:'Course equipment', status:'Borrowed', faculty:'tester@example.test',
      createdAt:new Date('2025-01-02T16:00:00.000Z') }
    await db.collection('StockRequests').insertMany([{...dated,due:'2025-01-03'},{...dated,due:'2099-12-31'}])
    const borrowing = 'reports?type=borrowing&from=2025-01-03&to=2025-01-03&status='
    assert.deepEqual((await stock('admin',borrowing + 'Overdue')).rows.map(row => row[7]),['Overdue'])
    assert.deepEqual((await stock('admin',borrowing + 'Borrowed')).rows.map(row => row[7]),['Borrowed'])
    const stockDate = new Date('2025-01-02T16:00:00.000Z')
    await db.collection('InventoryTransactions').insertMany([
      { at:stockDate, type:'STOCK_IN', code:'QA-IN', quantity:3, remarks:'New delivery' },
      { at:stockDate, type:'STOCK_IN', code:'QA-RETURN', quantity:2, requestId:'qa', remarks:'Loan returned' },
      { at:stockDate, type:'EDIT', code:'QA-DAMAGE', quantity:1, availableChange:-1, damagedChange:1 },
    ])
    const movements = 'reports?type=movements&from=2025-01-03&to=2025-01-03&group='
    const returns = await stock('admin',movements + 'loans')
    assert.deepEqual(returns.rows.map(row => row.slice(1,6)),[['QA-RETURN',null,'Loans & returns','Equipment return','Returned']])
    assert.deepEqual((await stock('admin',movements + 'incidents')).rows.map(row => row.slice(5,9)),[['Damaged',1,-1,1]])
    await stock('admin',movements + 'bad',undefined,400)
    await stock('admin','reports?type=movements&from=2025-01-04&to=2025-01-03',undefined,400)
    assert.deepEqual((await stock('custodian',movements + 'loans')).rows,returns.rows)
  })

  await t.test('Admin password changes verify current credentials and end all sessions', async () => {
    const secondAuth = createAuthenticationApi({ uri, databaseName:dbName })
    app.use('/api/second-auth',secondAuth.api)
    t.after(() => secondAuth.close())
    await call('adminOther','second-auth/login',{ username:'admin',password })
    const admin = (await call('admin','auth/session')).user
    const { code } = await stock('admin','accounts/' + admin.id + '/recovery',{})
    const replacement = randomUUID().slice(0, 6)
    const body = { currentPassword:password, password:replacement, confirmPassword:replacement }
    await call('guest','auth/change-password',body,401)
    await call('custodian','auth/change-password',{ ...body,currentPassword:'incorrect' },400)
    await call('admin','auth/change-password',{ ...body, currentPassword:'incorrect' },400)
    await call('admin','auth/change-password',{ ...body, password:'short', confirmPassword:'short' },400)
    await call('admin','auth/change-password',{ ...body, confirmPassword:'mismatch' },400)
    await call('admin','auth/change-password',body)
    assert.equal((await call('admin','auth/session')).user,null)
    assert.equal((await call('adminOther','auth/session')).user,null)
    await call('guest','auth/reset-password',{ email:admin.email, code, password, confirmPassword:password },400)
    await call('admin','second-auth/login',{ username:'admin',password },401)
    await call('admin','second-auth/login',{ username:'admin',password:replacement })
    const after = (await workspace('admin')).accounts.find(account => account._id === admin.id)
    assert.ok(after.passwordChangedAt)
    assert.equal(after.passwordHash,undefined)
  })

  await t.test('Faculty manage their own profile and pending requests', async () => {
    const session = (await call('new','auth/session')).user
    const before = await workspace('new')
    assert.equal(before.profile._id,session.id)
    assert.equal(before.profile.passwordHash,undefined)
    assert.equal(before.accounts.length,0)
    const saved = await stock('new','profile',{ email:session.email, fullName:'Faculty Profile', employeeNo:'FAC-6',
      id:accountTwo, role:'admin', active:false })
    assert.deepEqual([saved.account._id,saved.account.role,saved.account.active],[session.id,'faculty',true])
    assert.equal((await workspace('new')).profile.fullName,'Faculty Profile')

    const { id:equipment } = await stock('admin','items',{ ...details(), code:'FACULTY-DEMO', quantity:2 })
    const request = { itemId:equipment, quantity:1, start:day, due:day, purpose:'New request' }
    const { id:mine } = await stock('new','requests',request)
    const path = (ref,action) => 'requests/' + ref + '/' + action
    const original = { start:day,due:day,purpose:request.purpose }
    const edit = { ...original, status:'Pending',previous:original,purpose:'Updated purpose' }
    const foreign = (await db.collection('StockRequests').insertOne({ ...original, status:'Pending', itemId:equipment,
      facultyId:'another-account', createdAt:new Date() })).insertedId.toString()
    await stock('new',path(foreign,'edit'),edit,409)
    await stock('new',path(foreign,'cancel'),{},409)
    await stock('admin',path(mine,'cancel'),{},403)
    await stock('new',path(mine,'edit'),edit)
    await stock('new',path(mine,'edit'),edit,409)
    await stock('new',path(mine,'cancel'),{})
    await stock('admin',path(mine,'review'),{action:'approve'},409)
    await stock('new',path(mine,'cancel'),{},409)
    const after = await workspace('new')
    assert.deepEqual(after.requests.map(r => [r._id,r.status,r.purpose]),[[mine,'Cancelled','Updated purpose']])
    assert.equal(after.items.find(i => i._id === equipment).available,2)
    assert.equal(after.transactions.length,0)
    await stock('new','reports?type=inventory',undefined,403)

    const replacement = randomUUID()
    await call('new','auth/change-password',{ currentPassword:facultyPassword, password:replacement, confirmPassword:replacement })
    assert.equal((await call('new','auth/session')).user,null)
    await call('new','second-auth/login',{ username:'New.Faculty',password:replacement })
    assert.equal((await workspace('new')).user.role,'faculty')
  })

  await t.test('review preserves the faculty request and delivers private notices for delays and revised approvals', async () => {
    const { id:equipment } = await stock('admin','items',{ ...details(), code:'INBOX-DEMO', quantity:3 })
    const original = { quantity:3, start:day, due:day, purpose:'Lab review' }
    const { id:mine } = await stock('new','requests',{ itemId:equipment, ...original })
    const otherPassword = randomUUID()
    await stock('admin','accounts',{username:'inbox-other',email:email('inbox-other'),fullName:'Other faculty',role:'faculty',active:true,password:otherPassword})
    await call('inboxOther','second-auth/login',{username:'inbox-other',password:otherPassword})
    const review = 'requests/' + mine + '/review'
    await stock('new',review,{action:'approve'},403)
    await stock('admin',review,{action:'approve',quantity:4},409)
    await stock('admin',review,{action:'delay'},400)
    const operationId = randomUUID()
    await stock('admin',review,{action:'delay',reason:'Waiting for a lab slot',previous:original,operationId})
    await stock('admin',review,{action:'delay',reason:'Waiting for a lab slot',previous:original,operationId})
    let state = await workspace('new')
    assert.equal(state.requests.find(r => r._id === mine).status,'Pending')
    assert.equal(state.items.find(i => i._id === equipment).available,3)
    let messages = (await stock('new','inbox')).messages.filter(m => m.requestId === mine)
    assert.deepEqual(messages.map(m => m.type),['Delayed'])
    const delay = messages[0]
    assert.deepEqual(delay.requested,original)
    assert.equal(delay.message,'Waiting for a lab slot')
    assert.equal(delay.facultyId,undefined)

    const next = { ...original, quantity:2, due:'2099-12-31' }
    await stock('admin','requests/' + mine + '/edit',{
      ...next, status:'Pending', previous:original, reason:'Two units are needed for the new schedule',
    })
    await stock('admin',review,{ ...original, action:'approve', previous:original },409)
    const revised = { ...next, purpose:'Revised lab review' }
    await stock('new','requests/' + mine + '/edit',{ ...revised, status:'Pending', previous:next })
    const revisedOriginal = { ...original, start:revised.start, due:revised.due, purpose:revised.purpose }
    await stock('custodian',review,{ ...revised, action:'approve', previous:revised, reason:'Pickup is confirmed' })
    state = await workspace('new')
    const approved = state.requests.find(r => r._id === mine)
    assert.deepEqual([approved.status,approved.quantity,approved.due,approved.requested],['Borrowed',2,next.due,revisedOriginal])
    const { profile:reviewer } = await workspace('custodian')
    assert.deepEqual([approved.reviewedBy,approved.reviewedByName,approved.reviewedByRole],[reviewer.email,reviewer.fullName,'custodian'])
    assert.equal(state.items.find(i => i._id === equipment).available,1)
    assert.equal(state.transactions.find(t => String(t.requestId) === mine).quantity,2)
    messages = (await stock('new','inbox')).messages.filter(m => m.requestId === mine)
    assert.deepEqual(messages.map(m => m.type),['Approved','Updated','Delayed'])
    assert.deepEqual(messages[0].terms,revised)
    assert.equal(messages[0].reviewerRole,'custodian')
    assert.equal((await stock('inboxOther','inbox')).messages.length,0)
    await stock('inboxOther','inbox/' + delay._id + '/read',{},404)
    await stock('admin','inbox',undefined,403)
    const read = (await stock('new','inbox/' + delay._id + '/read',{})).readAt
    assert.ok(read)
    assert.equal((await stock('new','inbox/' + delay._id + '/read',{})).readAt,read)
    const deleteDelay = 'inbox/' + delay._id + '/delete'
    await stock('inboxOther',deleteDelay,{},404)
    await stock('admin',deleteDelay,{},403)
    assert.equal((await stock('new',deleteDelay,{})).deleted,true)
    assert.equal((await stock('new',deleteDelay,{})).deleted,true)
    await stock('new','inbox/' + delay._id + '/read',{},404)
    assert.deepEqual((await stock('new','inbox')).messages.filter(m=>m.requestId === mine).map(m=>m.type),['Approved','Updated'])
    const prefix = 'requests/' + mine
    await stock('custodian',prefix + '/return',{ damaged:0,missing:0 },409)
    await stock('custodian',prefix + '/delete',{ force:true })
    assert.equal((await workspace('custodian')).requests.find(request => request._id === mine).forceDeleted,true)
    await stock('custodian',prefix + '/return',{ damaged:1,missing:0,notes:'Cracked casing' })
    await stock('custodian',prefix + '/incident',{ fineCents:1000,reason:'Incident assessed by Custodian' })
    const afterReturn = await workspace('new')
    assert.equal(afterReturn.items.find(i => i._id === equipment).available,2)
    assert.equal(afterReturn.requests.find(r => r._id === mine).fineCents,1000)
    assert.ok(afterReturn.transactions.some(t => t.requestId === mine && t.type === 'DAMAGE' && t.actorId !== t.facultyId))
    assert.deepEqual((await stock('new','inbox')).messages.filter(m => m.requestId === mine).slice(0,1).map(m => m.reviewerRole),['custodian'])
  })

  await t.test('faculty schedules preserve times and overdue inbox notices stay private and unique', async () => {
    const { id:equipment } = await stock('admin','items',{ ...details(),code:'QA-TIMED',quantity:1 })
    const terms = { start:day, startTime:'09:15', due:day, dueTime:'10:45', quantity:1, purpose:'Timed lab' }
    const submit = (changes,status) => stock('inboxOther','requests',{ itemId:equipment,...terms,...changes },status)
    await submit({ dueTime:'25:00' },400)
    await submit({ dueTime:'09:15' },400)
    await submit({ dueTime:undefined },400)
    const { id:requestId } = await submit({})
    const path = 'requests/' + requestId
    await stock('inboxOther',path + '/edit',{ ...terms, dueTime:'10:55', status:'Pending', previous:{...terms,dueTime:'11:00'} },409)
    await stock('inboxOther',path + '/edit',{ ...terms, dueTime:'10:55', status:'Pending', previous:terms })
    const modified = { ...terms,dueTime:'10:55' }
    await stock('custodian',path + '/review',{ action:'approve',previous:terms },409)
    await stock('custodian',path + '/review',{ action:'approve',previous:modified,dueTime:'11:30' })
    const confirmed = (await workspace('inboxOther')).requests.find(r => r._id === requestId)
    assert.equal(confirmed.startTime,'09:15')
    assert.equal(confirmed.dueTime,'11:30')
    assert.equal(confirmed.requested.dueTime,'10:55')
    const inbox = async actor => (await stock(actor,'inbox')).messages.filter(m => m.requestId === requestId)
    assert.deepEqual((await inbox('inboxOther')).map(m=>m.type),['Approved'])

    const requests = db.collection('StockRequests')
    const overdueAt = manilaMinute(Date.now() - 60000)
    const overdueSchedule = { due:overdueAt.slice(0,10), dueTime:overdueAt.slice(11) }
    await requests.updateOne({ _id:new ObjectId(requestId) },{ $set:overdueSchedule })
    const parallel = await Promise.all([inbox('inboxOther'),inbox('inboxOther')])
    const reminders = parallel.map(messages=>messages.filter(m=>m.type === 'Overdue'))
    assert.deepEqual(reminders.map(list=>list.length),[1,1])
    const [reminder] = reminders[0]
    assert.equal(reminders[1][0]._id,reminder._id)
    assert.equal(reminder.terms.dueTime,overdueSchedule.dueTime)
    assert.equal(reminder.reviewerRole,'system')
    assert.equal((await inbox('new')).length,0)
    await stock('new','inbox/' + reminder._id + '/read',{},404)
    await stock('inboxOther','inbox/' + reminder._id + '/read',{})
    assert.ok((await inbox('inboxOther')).find(m=>m._id === reminder._id).readAt)
    const report = await stock('admin','reports?type=borrowing&status=Overdue')
    assert.ok(report.rows.some(row=>row[1] === 'QA-TIMED' && row[6] === overdueAt.replace('T',' ')))
    assert.equal((await stock('inboxOther','inbox/' + reminder._id + '/delete',{})).deleted,true)
    assert.deepEqual((await inbox('inboxOther')).map(m=>m.type),['Approved'])
    assert.equal((await requests.findOne({_id:new ObjectId(requestId)})).status,'Borrowed')
    await stock('inboxOther',path + '/return',{ damaged:0,missing:0 })
    assert.deepEqual((await inbox('inboxOther')).map(m=>m.type),['Approved'])
  })

  await t.test('Admins confirm account lifecycle changes, revoke sessions and preserve loan history', async () => {
    const accounts = db.collection('Authentication')
    const requests = db.collection('StockRequests')
    const admin = (await call('admin','auth/session')).user
    const custodian = (await call('custodian','auth/session')).user
    const faculty = (await call('new','auth/session')).user
    const path = (id,action) => 'accounts/' + id + '/' + action
    const deactivate = path(custodian.id,'deactivate')
    const remove = path(custodian.id,'delete')
    await stock('custodian',path(faculty.id,'deactivate'),{},403)
    await stock('custodian',path(faculty.id,'delete'),{ force:true },403)
    await stock('custodian',path(faculty.id,'recovery'),{},403)
    await stock('new',remove,{},403)
    await stock('admin',path(admin.id.toUpperCase(),'deactivate'),{},409)
    await stock('admin',path(admin.id.toUpperCase(),'delete'),{},409)

    await stock('admin',path(custodian.id,'recovery'),{})
    const operationId = randomUUID()
    await stock('admin',deactivate,{ operationId })
    await stock('admin',deactivate,{ operationId })
    await stock('custodian','workspace',undefined,401)
    const state = (await workspace('admin')).accounts.find(account => account._id === custodian.id)
    assert.equal(state.active,false)
    const saved = await accounts.findOne({ username:custodian.username })
    assert.equal(saved.recoveryKey,undefined)
    assert.equal(saved.recoveryUntil,undefined)
    assert.equal(await accounts.countDocuments({ kind:'session', accountId:saved._id }),0)
    await stock('admin','accounts',{ id:custodian.id, email:custodian.email, role:custodian.role, fullName:state.fullName, active:true })
    await stock('custodian','workspace',undefined,401)
    await call('custodian','second-auth/login',{ username:custodian.username, password })
    const custodianPassword = randomUUID()
    await call('custodian','second-auth/change-password',{
      currentPassword:password,password:custodianPassword,confirmPassword:custodianPassword,
    })
    await stock('custodian','workspace',undefined,401)
    await call('custodian','second-auth/login',{ username:custodian.username,password:custodianPassword })
    assert.equal((await workspace('custodian')).user.role,'custodian')
    await stock('admin',remove,{ operationId })
    await stock('admin',remove,{ operationId })
    assert.equal(await accounts.findOne({ _id:saved._id }),null)
    assert.equal(await accounts.countDocuments({ kind:'session', accountId:saved._id }),0)
    await call('custodian','second-auth/login',{ username:custodian.username,password:custodianPassword },401)

    const { insertedId:registration } = await accounts.insertOne({
      kind:'account', username:'unapprovedqa', email:email('unapprovedqa'), pendingApproval:true, active:false,
    })
    await stock('admin',path(registration.toString(),'deactivate'),{},409)
    await stock('admin',path(registration.toString(),'delete'),{})

    const before = await workspace('admin')
    const historicalReturn = await requests.findOne({ facultyId:faculty.id,status:'Returned' })
    assert.ok(historicalReturn)
    assert.ok(before.transactions.some(record => record.facultyId === faculty.id))
    const { insertedId:borrowed } = await requests.insertOne({ facultyId:faculty.id, status:'Borrowed' })
    await stock('admin',path(faculty.id,'deactivate'),{},409)
    await stock('admin',path(faculty.id,'delete'),{},409)
    await requests.updateOne({ _id:borrowed },{ $set:{ status:'Returned', incident:'Open' } })
    await stock('admin',path(faculty.id,'delete'),{},409)
    await requests.deleteOne({ _id:borrowed })
    await stock('admin',path(faculty.id,'delete'),{})
    await stock('new','workspace',undefined,401)
    const after = await workspace('admin')
    assert.ok(after.accounts.every(account => ![faculty.id,custodian.id,registration.toString()].includes(account._id)))
    assert.deepEqual(await requests.findOne({ _id:historicalReturn._id }),historicalReturn)
    assert.deepEqual(after.requests,before.requests)
    assert.deepEqual(after.items,before.items)
    assert.deepEqual(after.transactions,before.transactions)
  })

  await t.test('force deletion keeps checked-out stock and unresolved incidents available for Admin follow-up', async () => {
    const faculty = (await call('inboxOther','auth/session')).user
    const admin = (await call('admin','auth/session')).user
    const accountPath = 'accounts/' + faculty.id + '/delete'
    const { id:equipment } = await stock('admin','items',{ ...details(), code:'QA-FORCE', quantity:4 })
    const request = quantity => stock('inboxOther','requests',{ itemId:equipment,quantity,start:day,due:day,purpose:'Robotics lab' })
    const path = (loan,action) => 'requests/' + loan + '/' + action
    const { id:removed } = await request(2)
    await stock('admin',path(removed,'review'),{ action:'approve' })
    await stock('admin',path(removed,'return'),{ damaged:0,missing:0 },409)
    await stock('inboxOther',path(removed,'delete'),{ force:true },403)
    assert.equal((await stock('admin',path(removed,'delete'),{},409)).code,'force_delete_required')
    const force = { force:true, operationId:randomUUID() }
    await stock('admin',path(removed,'delete'),force)
    await stock('admin',path(removed,'delete'),force)
    const borrowerLoan = (await workspace('inboxOther')).requests.find(loan => loan._id === removed)
    assert.deepEqual([borrowerLoan.status,borrowerLoan.forceDeleted],['Borrowed',true])
    const inbox = (await stock('inboxOther','inbox')).messages.filter(message => message.requestId === removed)
    assert.deepEqual(inbox.map(message => message.type),['Removed','Approved'])
    assert.match(inbox[0].message,/still checked out/)
    const report = await stock('admin','reports?type=borrowing')
    assert.ok(!report.rows.some(row => row[1] === 'QA-FORCE'))
    assert.equal((await stock('admin',accountPath,{},409)).code,'force_delete_required')

    const { id:active } = await request(1)
    await stock('admin',path(active,'review'),{ action:'approve' })
    const { id:pending } = await request(1)
    const before = await workspace('admin')
    await stock('admin','accounts/' + admin.id + '/delete',{ force:true },409)
    await stock('inboxOther',accountPath,{ force:true },403)
    await stock('admin',accountPath,force)
    await stock('admin',accountPath,force)
    await stock('inboxOther','workspace',undefined,401)
    const state = await workspace('admin')
    assert.ok(!state.accounts.some(account => account._id === faculty.id))
    assert.equal(state.requests.find(loan => loan._id === pending).status,'Cancelled')
    assert.equal(state.requests.find(loan => loan._id === removed).forceDeleted,true)
    for (const loanId of [removed,active]) {
      const loan = state.requests.find(loan => loan._id === loanId)
      assert.equal(loan.status,'Borrowed')
      assert.ok(loan.borrowerDeletedAt)
    }
    assert.deepEqual(state.items,before.items)
    assert.deepEqual(state.transactions,before.transactions)

    await stock('admin',path(removed,'return'),{ damaged:1,missing:0,notes:'Returned with damaged casing' })
    await stock('admin',path(removed,'return'),{ damaged:0,missing:0 },409)
    assert.equal((await workspace('admin')).requests.find(loan => loan._id === removed).incident,'Open')
    await stock('admin',path(removed,'incident'),{ fineCents:0,reason:'Wear recorded' })
    await stock('admin',path(active,'return'),{ damaged:0,missing:0 })
    const final = await workspace('admin')
    assert.ok(!final.requests.some(loan => loan._id === removed))
    assert.equal(final.requests.find(loan => loan._id === active).status,'Returned')
    const item = final.items.find(item => item._id === equipment)
    assert.deepEqual([item.available,item.borrowed,item.damaged],[3,0,1])
    assert.equal(final.transactions.filter(tx => tx.requestId === removed).length,3)
    const archived = await db.collection('StockRequests').findOne({ code:'QA-FORCE', forceDeleted:true })
    assert.equal(archived.incident,'Reviewed')
  })

  await t.test('registered email works for sign-in and rate-limited role preview still allows login', async () => {
    const audit = createAuthenticationApi({ uri,databaseName:dbName })
    app.use('/api/signin-audit',audit.api)
    t.after(() => audit.close())
    const login = { username:email('login-audit').toUpperCase(),password }
    await stock('admin','accounts',{
      username:'login-audit',email:email('login-audit'),fullName:'Login Audit',role:'faculty',active:true,password,
    })
    const preview = await call('audit','signin-audit/detect-role',login)
    assert.equal(preview.role,'faculty')
    assert.equal((await call('audit','signin-audit/session')).user,null)
    for (let i = 0; i < 14; i++) await call('audit','signin-audit/detect-role',{ username:login.username },400)
    await call('audit','signin-audit/detect-role',login,429)
    const session = await call('audit','signin-audit/login',login)
    assert.equal(session.user.username,'login-audit')
    assert.equal((await call('audit','signin-audit/session')).user.email,email('login-audit'))
  })

  if (slowCalls.length) t.diagnostic('Over three seconds: ' + slowCalls.join(', '))
  const ordered = [...timings].sort((a,b)=>a-b)
  t.diagnostic(ordered.length + ' HTTP requests; median ' + ordered[Math.floor(ordered.length/2)] + 'ms, p95 ' + ordered[Math.floor(ordered.length*.95)] + 'ms, maximum ' + ordered.at(-1) + 'ms (this connection).')
})
