import { randomBytes } from 'node:crypto'
import express from 'express'
import { describeMovement, historyGroups } from '../shared/stock-history.js'
import { deadlineReached, loanSchedule, loanStatus, manilaMinute, requestDeletionBlock } from '../shared/loan-status.js'
import { inventoryStatuses, borrowingStatuses } from '../shared/report-options.js'
import { ObjectId } from 'mongodb'
import { hashPassword, isRole, normalizeEmail, normalizeUsername, sessionKey, validPassword } from './authentication-store.js'
import { choice, date, fail, id, integer, itemDetails, itemState, loanDates, movement, overdueLoanSchedule, setup, string } from './inventory-model.js'

const accountProjection = { createdAt: 1, passwordChangedAt: 1, username: 1, pendingApproval: 1, email: 1, fullName: 1, role: 1, active: 1, employeeNo: 1 }
const optional = { optional: true, max: 600 }
const revokeAccountAccess = { $inc:{ authVersion:1 }, $unset:{ recoveryKey:'', recoveryUntil:'' } }
const undeletedRequest = { deletedAt:{ $exists:false } }
const operationalRequest = { $or:[undeletedRequest,{ forceDeleted:true }] }
const borrowedRequest = { status:'Borrowed' }
const openIncident = { status:'Returned', incident:'Open' }
const forceDeleteRequired = 'force_delete_required'

async function requireActiveAdmin(accounts, user, session) {
  // Serialize account changes if administrators try to disable each other.
  const actor = await accounts.updateOne({ _id:id(user.id), kind:'account', role:'admin', active:true },
    { $inc:{ accountManagementVersion:1 } }, { session })
  if (!actor.matchedCount) fail(403, 'An active Admin account is required.')
}

async function checkAccountLoans(db, accountId, session, includeIncidents = false) {
  const unresolved = [{ status:'Pending' }, borrowedRequest]
  if (includeIncidents) unresolved.push(openIncident)
  const loan = await db.collection('StockRequests').findOne({
    facultyId:accountId, $and:[operationalRequest,{ $or:unresolved }],
  }, { session, projection:{ status:1 } })
  const publicCode = includeIncidents ? forceDeleteRequired : undefined
  if (loan?.status === 'Returned') fail(409, 'Resolve this account’s open damage or loss incidents first.',publicCode)
  if (loan) fail(409, 'Resolve this faculty member’s open loans and requests first.',publicCode)
}

async function prepareAccountDeletion(db, accountId, user, session) {
  const requests = db.collection('StockRequests')
  const now = new Date()
  await requests.updateMany({ facultyId:accountId, status:'Pending', ...undeletedRequest }, {
    $set:{ status:'Cancelled', cancelledAt:now, cancelledBy:user.email, decision:'Borrower account deleted.' },
  },{ session })
  await requests.updateMany({
    facultyId:accountId, $and:[operationalRequest,{ $or:[borrowedRequest,openIncident] }],
  },{ $set:{ borrowerDeletedAt:now } },{ session })
}

const loanTerms = ({quantity,start,due,startTime,dueTime,purpose}) => ({quantity,start,due,purpose,
  ...(startTime && { startTime }), ...(dueTime && { dueTime }),
})
const differentTerms = (a,b) => Object.keys(a).some(key => a[key] !== b[key])

function notifyFaculty(db,session,user,loan,type,message,terms,createdAt = new Date()) {
  if (!loan.facultyId) return
  return db.collection('FacultyInbox').insertOne({
    facultyId:loan.facultyId, requestId:loan._id, itemName:loan.itemName, code:loan.code,
    type, message, requested:loan.requested || loanTerms(loan), terms, createdAt, reviewerRole:user.role,
  },{ session })
}

async function syncOverdueInbox(db,facultyId,now) {
  const loans = await db.collection('StockRequests').find({
    facultyId, ...borrowedRequest, borrowerDeletedAt:{ $exists:false },
    $and:[operationalRequest,overdueLoanSchedule(now)],
  },{ projection:{ itemName:1,code:1,due:1,dueTime:1,quantity:1 } }).toArray()
  if (!loans.length) return

  try {
    await db.collection('FacultyInbox').bulkWrite(loans.map(loan => ({ updateOne:{
      filter:{ facultyId, requestId:loan._id, deadline:loanSchedule(loan.due,loan.dueTime) },
      update:{ $setOnInsert:{
        type:'Overdue', itemName:loan.itemName, code:loan.code, createdAt:now, reviewerRole:'system',
        terms:{ quantity:loan.quantity, due:loan.due, ...(loan.dueTime && { dueTime:loan.dueTime }) },
      } },
      upsert:true,
    } })),{ ordered:false })
  } catch (error) {
    if (error.writeConcernError || !error.writeErrors?.length || error.writeErrors.some(write => write.code !== 11000)) throw error
  }
}

export function createInventoryApi(store, sessionUser, overdueEmailEnabled = false) {
  const api = express()
  api.disable('x-powered-by')
  let initialized
  api.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    req.user = await sessionUser(req)
    if (!req.user) fail(401, 'Sign in to access the inventory.')
    if (req.method !== 'GET' && !req.is('application/json')) fail(415, 'Send a JSON request.')
    req.db = await store.database()
    initialized ??= setup(req.db).catch(error => { initialized = undefined; throw error })
    await initialized
    next()
  })
  api.use(express.json({ limit: '20kb' }))
  api.use((req, res, next) => {
    if (req.method === 'POST' && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) fail(400, 'Submit a valid form.')
    next()
  })

  function allow(...roles) {
    return (req, res, next) => {
      if (!roles.includes(req.user.role)) fail(403, 'Your account cannot perform this action.')
      next()
    }
  }
  const admin = allow('admin')
  const inventoryRoles = ['admin','custodian']
  const inventoryManager = allow(...inventoryRoles)
  const faculty = allow('faculty')

  function transaction(action, { createsRecord = false } = {}) {
    return async (req, res) => {
      const op = req.body?.operationId
      if (op !== undefined && (typeof op !== 'string' || !/^[\da-f-]{36}$/i.test(op))) fail(400, 'Invalid submission reference.')
      const key = op && [req.user.id, req.path, op].join(':')
      const receipts = req.db.collection('InventorySubmissions')
      const newId = createsRecord && (req.path === '/requests' || !req.body?.id) ? new ObjectId() : null
      const resultBody = newId ? { id: newId } : { saved: true }
      let result
      try {
        result = await req.db.client.withSession(session => session.withTransaction(async () => {
          if (key) await receipts.insertOne({ _id: key, result: resultBody, at: new Date() }, { session })
          await action(req, session, newId)
          return resultBody
        }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }))
      } catch (error) {
        if (!key || error.code !== 11000) throw error
        const previous = await receipts.findOne({ _id: key })
        if (!previous) throw error
        result = previous.result
      }
      res.json(result || { saved: true })
    }
  }

  api.get('/workspace', async ({ db, user }, res) => {
    const own = user.role === 'faculty'
    const canManageAccounts = user.role === 'admin'
    const scope = own ? { facultyId: user.id } : {}
    const requestFilter = own
      ? { ...scope, $or:[undeletedRequest,{ forceDeleted:true, status:{ $in:['Borrowed','Returned'] } }] }
      : { $or:[undeletedRequest,{ forceDeleted:true, $or:[borrowedRequest,openIncident] }] }
    const itemsFilter = own ? { archived: false, kind: 'equipment', available: { $gt: 0 } } : {}
    const [items, directory, requests, transactions, accounts, profile] = await Promise.all([
      db.collection('InventoryItems').find(itemsFilter).sort({ name: 1 }).toArray(),
      db.collection('InventoryDirectory').find(own ? { kind: { $ne: 'supplier' } } : {}).sort({ name: 1 }).toArray(),
      db.collection('StockRequests').find(requestFilter, {
        projection:own ? { overdueEmail:0 } : { 'overdueEmail.token':0, 'overdueEmail.nextAttemptAt':0 },
      }).sort({ createdAt: -1 }).toArray(),
      db.collection('InventoryTransactions').find(scope).sort({ at: -1 }).toArray(),
      canManageAccounts ? db.collection('Authentication').find({ kind:'account' },{ projection:accountProjection }).sort({ pendingApproval:-1,email:1 }).toArray() : [],
      canManageAccounts ? null : db.collection('Authentication').findOne(
        { _id:id(user.id),kind:'account',role:user.role,active:true },{ projection:accountProjection },
      ),
    ])
    res.json({ user, items:items.map(i => ({ ...i,status:itemState(i) })), directory, requests, transactions, accounts,
      ...(!canManageAccounts && { profile }), ...(!own && { overdueEmailEnabled }) })
  })

  api.get('/inbox', faculty, async ({ db, user }, res) => {
    await syncOverdueInbox(db,user.id,new Date())
    const messages = await db.collection('FacultyInbox').find({ facultyId:user.id, deletedAt:{ $exists:false } }, { projection:{ facultyId:0 } })
      .sort({ createdAt:-1, _id:-1 }).toArray()
    res.json({ messages })
  })

  api.post('/inbox/:id/read', faculty, async ({ db, params, user }, res) => {
    const message = await db.collection('FacultyInbox').findOneAndUpdate(
      { _id:id(params.id), facultyId:user.id, deletedAt:{ $exists:false } },
      [{ $set:{ readAt:{ $ifNull:['$readAt',new Date()] } } }],
      { projection:{ readAt:1 }, returnDocument:'after' },
    )
    if (!message) fail(404, 'Inbox message not found.')
    res.json({ readAt:message.readAt })
  })

  api.post('/inbox/:id/delete', faculty, async ({ db, params, user }, res) => {
    const result = await db.collection('FacultyInbox').updateOne(
      { _id:id(params.id), facultyId:user.id },
      [{ $set:{ deletedAt:{ $ifNull:['$deletedAt',new Date()] } } }],
    )
    if (!result.matchedCount) fail(404, 'Inbox message not found.')
    res.json({ deleted:true })
  })

  api.post('/profile', async ({ db, body, user }, res) => {
    const email = normalizeEmail(body.email)
    if (!email) fail(400, 'Enter a valid email address.')
    const account = await db.collection('Authentication').findOneAndUpdate(
      { _id: id(user.id), kind: 'account', role: user.role, active: true },
      { ...(user.email !== email && { $unset: { recoveryKey: '', recoveryUntil: '' } }), $set: { email, fullName: string(body.fullName, 'full name'), employeeNo: string(body.employeeNo, 'college ID', optional) } },
      { returnDocument: 'after', projection: accountProjection },
    )
    if (!account) fail(403, 'Your account cannot edit this profile.')
    res.json({ account })
  })

  api.post('/accounts', admin, transaction(async ({ db, body, user }, session, newId) => {
    const accounts = db.collection('Authentication')
    const email = normalizeEmail(body.email)
    if (!email || !isRole(body.role) || typeof body.active !== 'boolean') fail(400, 'Check the email, role and account status.')
    const username = normalizeUsername(body.username)
    if ((!body.id || body.username !== undefined) && !username) fail(400, 'Use a username of 3–40 letters, digits, periods, underscores or hyphens, starting with a letter or digit.')
    const fields = {
      ...(username && { username }), email, role: body.role, active: body.active, fullName: string(body.fullName, 'full name'),
      employeeNo: string(body.employeeNo, 'college ID', optional),
    }
    if (!body.id || body.password) {
      if (!validPassword(body.password)) fail(400, 'Use a password of 6 to 256 characters.')
      fields.passwordHash = await hashPassword(body.password)
      fields.passwordChangedAt = new Date()
    }
    if (!body.id) {
      await accounts.insertOne({ _id: newId, kind: 'account', ...fields, createdAt: new Date() }, { session })
      return
    }
    const _id = id(body.id)
    if (_id.equals(user.id) && (!fields.active || fields.role !== 'admin')) fail(409, 'Keep your own administrator account active.')
    await requireActiveAdmin(accounts,user,session)
    const existing = await accounts.findOne({ _id, kind: 'account' }, { session })
    if (!existing) fail(404, 'Account not found.')
    if ((!fields.active || fields.role !== 'faculty') && existing.role === 'faculty') {
      await checkAccountLoans(db,_id.toString(),session)
    }
    if (existing.pendingApproval && !fields.active) fail(400, 'Select a role and activate the registration to approve it.')
    if (body.approving && !existing.pendingApproval) fail(409, 'This registration has already been reviewed. Refresh the accounts list.')
    const invalidate = Boolean(fields.passwordHash || !fields.active || existing.role !== fields.role || existing.email !== email)
    const update = { $set:{ ...fields, pendingApproval:false }, ...(invalidate && revokeAccountAccess) }
    await accounts.updateOne({ _id, kind: 'account' }, update, { session })
    if (invalidate) await accounts.deleteMany({ kind: 'session', accountId: _id }, { session })
  }, { createsRecord: true }))

  function changeAccountAccess(deleteAccount) {
    return transaction(async ({ db, params, body, user }, session) => {
      const accounts = db.collection('Authentication')
      const _id = id(params.accountId)
      if (_id.equals(user.id)) fail(409, 'Keep your own administrator account active.')
      await requireActiveAdmin(accounts,user,session)

      const filter = { _id, kind:'account' }
      const account = await accounts.findOne(filter,{ session, projection:{ active:1, pendingApproval:1 } })
      if (!account) fail(404, 'Account not found.')
      if (!deleteAccount && account.pendingApproval) fail(409, 'This registration is already awaiting Admin approval.')
      if (!deleteAccount && account.active !== true) return

      if (deleteAccount && body.force === true) await prepareAccountDeletion(db,_id.toString(),user,session)
      else await checkAccountLoans(db,_id.toString(),session,deleteAccount)
      if (deleteAccount) await accounts.deleteOne(filter,{ session })
      else await accounts.updateOne(filter,{ $set:{ active:false }, ...revokeAccountAccess },{ session })
      await accounts.deleteMany({ kind:'session', accountId:_id },{ session })
    })
  }

  api.post('/accounts/:accountId/deactivate', admin, changeAccountAccess(false))
  api.post('/accounts/:accountId/delete', admin, changeAccountAccess(true))

  api.post('/accounts/:accountId/recovery', admin, async ({ db, params }, res) => {
    const code = randomBytes(16).toString('hex')
    const recoveryUntil = new Date(Date.now() + 30 * 60 * 1000)
    const account = await db.collection('Authentication').findOneAndUpdate(
      { kind: 'account', _id: id(params.accountId), active: true },
      { $set: { recoveryKey: sessionKey(code), recoveryUntil } },
      { projection: { email: 1 } },
    )
    if (!account) fail(404, 'An active account is required.')
    res.json({ code, email: account.email, recoveryUntil })
  })

  api.post('/directory', inventoryManager, async ({ db, body }, res) => {
    const kind = choice(body.kind, ['category', 'location', 'supplier'], 'record type')
    const name = string(body.name, 'name')
    const fields = { kind, name, key: name.toLowerCase() }
    const keys = { category: ['description'], location: ['roomCode'], supplier: ['contactPerson', 'phone', 'email', 'address'] }[kind]
    for (const key of keys) fields[key] = string(body[key], key, optional)
    if (fields.email && !normalizeEmail(fields.email)) fail(400, 'Enter a valid supplier email.')
    const records = db.collection('InventoryDirectory')
    if (!body.id) return res.json({ id: (await records.insertOne(fields)).insertedId })
    if (!(await records.updateOne({ _id: id(body.id), kind }, { $set: fields })).matchedCount) fail(404, 'Record not found.')
    res.json({ saved: true })
  })

  api.post('/admin-items', inventoryManager, transaction(async ({ db, body, user }, session, newId) => {
    const items = db.collection('InventoryItems')
    const item = body.id ? await items.findOne({ _id: id(body.id), archived: false }, { session }) : null
    if (body.id && !item) fail(404, 'Active item not found.')
    const balances = ['available', 'damaged', 'missing']
    if (item && [...balances, 'borrowed'].some(key => body.previous?.[key] !== (item[key] ?? 0))) {
      fail(409, 'Stock changed since this form opened. Close it and refresh inventory before editing.')
    }
    const condition = choice(body.condition, item ? [...balances, 'preserve'] : balances, 'status')
    const quantity = integer(body.quantity, 'quantity')
    const detailInput = body.inventoryDetails
    if (detailInput !== undefined && (!detailInput || typeof detailInput !== 'object' || Array.isArray(detailInput))) {
      fail(400, 'Check the item details.')
    }
    const unit = detailInput ? body.unit : choice(body.unit,['set','piece'],'unit')
    // An established supply category keeps its stock-release workflow for new records.
    let kind = item?.kind || 'equipment'
    if (!item && detailInput) {
      kind = choice(detailInput.kind,['equipment','supply'],'item type')
    } else if (!item) {
      const kinds = await items.distinct('kind',{ category:id(body.category),archived:false },{ session })
      if (kinds.length === 1 && kinds[0] === 'supply') kind = 'supply'
    }
    const inventorySettings = detailInput ? {
      location:detailInput.location, reorder:detailInput.reorder, suppliers:detailInput.suppliers,
    } : {
      location:item?.location?.toString(), reorder:item?.reorder ?? 0, suppliers:(item?.suppliers ?? []).map(String),
    }
    const fields = await itemDetails(db,{ ...body,unit,kind,...inventorySettings },session,true)
    const counts = condition === 'preserve'
      ? { available: quantity, damaged: item.damaged ?? 0, missing: item.missing ?? 0 }
      : { available: 0, damaged: 0, missing: 0, [condition]: quantity }
    const next = { ...fields, ...counts }
    const record = { ...next, _id: item?._id ?? newId }
    if (item) await items.updateOne({ _id: item._id }, { $set: next }, { session })
    else await items.insertOne({ ...record, archived: false, borrowed: 0, createdAt: new Date() }, { session })
    const delta = Object.fromEntries(balances.map(key => [key, counts[key] - (item?.[key] ?? 0)]))
    const details = balances.map(key => key + ' ' + (item?.[key] ?? 0) + ' → ' + counts[key]).join(', ')
    const type = item ? 'EDIT' : condition === 'damaged' ? 'DAMAGE' : condition === 'missing' ? 'LOSS' : 'STOCK_IN'
    const changes = Object.values(delta)
    const added = changes.reduce((sum, n) => sum + Math.max(n, 0), 0)
    const removed = changes.reduce((sum, n) => sum + Math.max(-n, 0), 0)
    await movement(db, session, user, record, type, Math.max(added, removed), details,
      { availableChange: delta.available, damagedChange: delta.damaged, missingChange: delta.missing })
  }, { createsRecord: true }))

  api.post('/items', inventoryManager, transaction(async ({ db, body, user }, session, newId) => {
    const items = db.collection('InventoryItems')
    const fields = await itemDetails(db, body, session)
    if (body.id) {
      const item = await items.findOne({ _id: id(body.id), archived: false }, { session })
      if (!item) fail(404, 'Active item not found.')
      if (item.kind !== fields.kind) fail(409, 'Item type is fixed after creation.')
      await items.updateOne({ _id: item._id }, { $set: fields }, { session })
      await movement(db, session, user, { ...item, ...fields }, 'EDIT', 0, 'Updated inventory details.')
      return
    }
    const available = integer(body.quantity, 'opening quantity')
    const item = { _id: newId, ...fields, available, borrowed: 0, damaged: 0, missing: 0, archived: false, createdAt: new Date() }
    await items.insertOne(item, { session })
    await movement(db, session, user, item, 'STOCK_IN', available, 'Opening balance')
  }, { createsRecord: true }))

  api.post('/items/:id/movement', inventoryManager, transaction(async ({ db, body, params, user }, session) => {
    const type = choice(body.type, ['STOCK_IN', 'STOCK_OUT', 'DAMAGE', 'ADJUSTMENT'], 'movement')
    const quantity = integer(body.quantity, 'quantity', 1)
    const remarks = string(body.remarks, 'reason', { max: 600 })
    const items = db.collection('InventoryItems')
    const item = await items.findOne({ _id: id(params.id), archived: false }, { session })
    if (!item) fail(404, 'Active item not found.')
    if (type === 'STOCK_OUT' && item.kind !== 'supply') fail(409, 'Release equipment through an approved faculty loan.')
    const increase = type === 'STOCK_IN' || (type === 'ADJUSTMENT' && choice(body.direction, ['increase', 'decrease'], 'adjustment direction') === 'increase')
    const delta = increase ? quantity : -quantity
    if (item.available + delta < 0) fail(409, 'There are too few available units.')
    const changes = { available: delta }
    if (type === 'DAMAGE') changes.damaged = quantity
    await items.updateOne({ _id: item._id }, { $inc: changes }, { session })
    await movement(db, session, user, item, type, quantity, remarks, { availableChange: delta })
  }))

  api.post('/items/:id/retire', inventoryManager, transaction(async ({ db, params, body, user }, session) => {
    const items = db.collection('InventoryItems')
    const _id = id(params.id)
    const item = await items.findOne({ _id, archived: false }, { session })
    if (!item) fail(404, 'Active item not found.')
    if (item.borrowed) fail(409, 'This item has an outstanding loan.')
    const reason = string(body.reason, 'reason for deleting this item', { max: 600 })
    await items.updateOne({ _id }, { $set: { archived: true, available: 0, retiredAt: new Date(), retirementReason: reason } }, { session })
    await db.collection('StockRequests').updateMany({ itemId: _id, status: 'Pending', deletedAt:{ $exists:false } }, { $set: { status: 'Rejected', decision: 'Item retired. ' + reason, reviewedBy: user.email, reviewedAt: new Date() } }, { session })
    await movement(db, session, user, item, 'RETIRE', item.available + item.damaged, reason)
  }))

  api.post('/requests', faculty, transaction(async ({ db, body, user }, session, newId) => {
    const borrower = await db.collection('Authentication').updateOne({ _id: id(user.id), kind: 'account', role: 'faculty', active: true }, { $set: { lastRequestAt: new Date() } }, { session })
    if (!borrower.matchedCount) fail(403, 'An active faculty account is required.')
    const itemId = id(body.itemId)
    const quantity = integer(body.quantity, 'quantity', 1)
    const dates = loanDates(body)
    const minute = manilaMinute()
    if (dates.start < minute.slice(0,10) || (dates.startTime && dates.start + 'T' + dates.startTime < minute)) {
      fail(400, 'Choose a pickup date and time that has not passed.')
    }
    const purpose = string(body.purpose, 'purpose', { max: 600 })
    // Touch the item so a concurrent retirement or stock change is serialized with submission.
    const item = await db.collection('InventoryItems').findOneAndUpdate(
      { _id: itemId, archived: false, kind: 'equipment', available: { $gte: quantity } },
      { $inc: { requestCount: 1 } }, { session, returnDocument: 'after' },
    )
    if (!item) fail(409, 'The requested quantity is unavailable.')
    await db.collection('StockRequests').insertOne({ _id: newId, itemId, code: item.code, itemName: item.name, facultyId: user.id, faculty: user.email,
      quantity, ...dates, purpose, unit:item.unit, requested:{ quantity, ...dates, purpose }, status: 'Pending', createdAt: new Date() }, { session })
  }, { createsRecord: true }))

  api.post('/requests/:id/review', inventoryManager, transaction(async ({ db, body, params, user }, session) => {
    const _id = id(params.id)
    const action = choice(body.action, ['approve', 'reject', 'delay'], 'decision')
    const requests = db.collection('StockRequests')
    const filter = { _id, status:'Pending', deletedAt:{ $exists:false } }
    const loan = await requests.findOne(filter, { session })
    if (!loan) fail(409, 'This request is no longer pending.')
    const before = loanTerms(loan)
    if (body.previous && differentTerms(before, body.previous)) {
      fail(409, 'The request changed. Refresh Requests & loans before reviewing.')
    }
    const now = new Date()
    const message = string(body.reason, 'message to faculty', { optional: action === 'approve', max: 600 })
    if (action === 'delay') {
      await requests.updateOne(filter, { $set: { lastDelayAt:now, requested:loan.requested || before } }, { session })
      await notifyFaculty(db,session,user,loan,'Delayed',message,before,now)
      return
    }
    const approved = action === 'approve'
    const reviewer = await db.collection('Authentication').findOne({
      _id:id(user.id), kind:'account', role:user.role, active:true,
    },{ session, projection:{ fullName:1, username:1, email:1 } })
    if (!reviewer) fail(403, 'An active staff account is required to review requests.')
    const fields = { status:approved ? 'Borrowed' : 'Rejected', reviewedAt:now, reviewedBy:reviewer.email,
      reviewedByName:reviewer.fullName || reviewer.username || reviewer.email, reviewedByRole:user.role,
      decision:message, requested:loan.requested || before,
    }
    if (approved) {
      const dates = loanDates({ ...before, ...body })
      const quantity = body.quantity === undefined ? loan.quantity : integer(body.quantity, 'approved quantity', 1)
      if (deadlineReached(dates.due,dates.dueTime,manilaMinute(now))) fail(400, 'Update the return deadline before approving an expired request.')
      const terms = { ...before, ...dates, quantity }
      const item = await db.collection('InventoryItems').findOneAndUpdate({ _id:loan.itemId, archived:false, available:{ $gte:quantity } },
        { $inc:{ available:-quantity, borrowed:quantity } }, { session })
      if (!item) fail(409, 'The approved quantity is no longer available. Reduce it or refresh the inventory.')
      Object.assign(fields,terms)
      await movement(db,session,user,item,'STOCK_OUT',quantity,'Approved faculty loan',{ requestId:_id,facultyId:loan.facultyId })
      await notifyFaculty(db,session,user,loan,'Approved',message,terms,now)
    } else await notifyFaculty(db,session,user,loan,'Rejected',message,null,now)
    await requests.updateOne(filter,{ $set:fields },{ session })
  }))

  api.post('/requests/:id/edit', allow(...inventoryRoles,'faculty'), transaction(async ({ db, params, body, user }, session) => {
    const own = user.role === 'faculty'
    const expected = choice(body.status, own ? ['Pending'] : ['Pending', 'Borrowed'], 'request status')
    const requests = db.collection('StockRequests')
    const _id = id(params.id)
    const filter = { _id, status:expected, deletedAt:{ $exists:false }, ...(own && { facultyId:user.id }) }
    const loan = await requests.findOne(filter, { session })
    if (!loan || ['start','due','startTime','dueTime','purpose'].some(key => loan[key] !== body.previous?.[key]) ||
      (body.previous?.quantity !== undefined && loan.quantity !== body.previous.quantity)) {
      fail(409, 'The request changed. Refresh Requests & loans before editing.')
    }
    const before = loanTerms(loan)
    const pending = expected === 'Pending'
    const dates = loanDates({ ...before, start:pending ? body.start : before.start, due:body.due,
      startTime:pending ? body.startTime ?? before.startTime : before.startTime, dueTime:body.dueTime ?? before.dueTime,
    },{ pickupLocked:!pending })
    const minute = manilaMinute()
    if (loanSchedule(dates.due,dates.dueTime) !== loanSchedule(loan.due,loan.dueTime) && deadlineReached(dates.due,dates.dueTime,minute)) {
      fail(400, 'Choose a future return deadline.')
    }
    if (loanSchedule(dates.start,dates.startTime) !== loanSchedule(loan.start,loan.startTime) &&
        (dates.start < minute.slice(0,10) || (dates.startTime && dates.start + 'T' + dates.startTime < minute))) {
      fail(400, 'Choose a pickup date and time that has not passed.')
    }
    const quantity = !own && expected === 'Pending' && body.quantity !== undefined ? integer(body.quantity,'proposed quantity',1) : loan.quantity
    const fields = expected === 'Pending'
      ? { ...dates, quantity, purpose:string(body.purpose,'purpose',{ max:600 }) }
      : { due:dates.due, ...(dates.dueTime && { dueTime:dates.dueTime }) }
    const terms = { ...before, ...fields }
    const facultyTerms = loan.requested || before
    const requested = own ? { ...facultyTerms, ...dates, purpose:fields.purpose } : facultyTerms
    const message = own ? '' : string(body.reason,'message to faculty',{ optional:true, max:600 })
    await requests.updateOne(filter, { $set:{ ...fields, requested } }, { session })
    if (!own && (differentTerms(terms,before) || message)) {
      await notifyFaculty(db,session,user,loan,'Updated',message,terms)
    }
  }))

  api.post('/requests/:id/cancel', faculty, transaction(async ({ db, params, user }, session) => {
    const result = await db.collection('StockRequests').updateOne(
      { _id:id(params.id), facultyId:user.id, status:'Pending', deletedAt:{ $exists:false } },
      { $set:{ status:'Cancelled', cancelledAt:new Date() } }, { session },
    )
    if (!result.matchedCount) fail(409, 'Only your own pending requests can be cancelled.')
  }))

  api.post('/requests/:id/delete', inventoryManager, transaction(async ({ db, params, body, user }, session) => {
    const requests = db.collection('StockRequests')
    const filter = { _id:id(params.id), ...undeletedRequest }
    const loan = await requests.findOne(filter,{ session })
    if (!loan) fail(404, 'Request not found.')
    const blocked = requestDeletionBlock(loan)
    if (blocked && body.force !== true) fail(409,blocked,forceDeleteRequired)
    const now = new Date()
    await requests.updateOne(filter,{
      $set:{ deletedAt:now, deletedBy:user.email, ...(blocked && { forceDeleted:true }) },
    },{ session })
    if (loan.borrowerDeletedAt) return
    if (loan.status === 'Pending') {
      await notifyFaculty(db,session,user,loan,'Removed','Staff removed this pending request. No stock was reserved.',null,now)
    } else if (blocked) {
      const message = loan.status === 'Borrowed'
        ? 'Staff removed this request. The equipment is still checked out. Contact Stockroom to record its return.'
        : 'Staff removed this request. Stockroom will continue reviewing the damage or loss incident.'
      await notifyFaculty(db,session,user,loan,'Removed',message,null,now)
    }
  }))

  api.post('/requests/:id/return', allow(...inventoryRoles,'faculty'), transaction(async ({ db, params, body, user }, session) => {
    const _id = id(params.id)
    const staffReturn = user.role !== 'faculty'
    const access = staffReturn ? {
      $or:[{ forceDeleted:true },{ borrowerDeletedAt:{ $exists:true }, ...undeletedRequest }],
    } : { facultyId:user.id, borrowerDeletedAt:{ $exists:false }, ...undeletedRequest }
    const damaged = integer(body.damaged, 'damaged quantity')
    const missing = integer(body.missing, 'missing quantity')
    const notes = string(body.notes, 'return notes', { optional: !(damaged || missing), max: 600 })
    const loan = await db.collection('StockRequests').findOneAndUpdate({ _id, ...borrowedRequest, ...access },
      { $set:{ status:'Returned', returnedAt:new Date(), damaged, missing, notes, incident:damaged + missing ? 'Open' : 'None',
        ...(staffReturn && { returnedBy:user.email }) } },{ session })
    if (!loan) fail(409,staffReturn ? 'No active deletion follow-up matches this loan.' : 'No active loan for this account matches the request.')
    const good = loan.quantity - damaged - missing
    if (good < 0) fail(400, 'Damage and loss cannot exceed the borrowed quantity.')
    const item = await db.collection('InventoryItems').findOneAndUpdate({ _id: loan.itemId, borrowed: { $gte: loan.quantity } },
      { $inc: { available: good, damaged, missing, borrowed: -loan.quantity } }, { session })
    if (!item) fail(409, 'The item balance needs review.')
    const returnRemark = staffReturn ? 'Stockroom recorded return. ' : 'Faculty return. '
    const entries = [['STOCK_IN', good, returnRemark + notes], ['DAMAGE', damaged, notes], ['LOSS', missing, notes]]
    const at = new Date()
    await db.collection('InventoryTransactions').insertMany(entries.filter(([, quantity]) => quantity > 0).map(([type, quantity, remarks]) => ({
      at, actorId: user.id, actor: user.email, itemId: item._id, code: item.code, itemName: item.name,
      requestId: _id, facultyId: loan.facultyId, type, quantity, remarks,
    })), { session })
  }))

  api.post('/requests/:id/incident', inventoryManager, transaction(async ({ db, params, body, user }, session) => {
    const amount = body.fineCents
    if (!Number.isSafeInteger(amount) || amount < 0) fail(400, 'Enter a valid fine amount.')
    const reason = string(body.reason, 'decision notes', { max: 600 })
    const result = await db.collection('StockRequests').updateOne({ _id:id(params.id), ...openIncident, ...operationalRequest },
      { $set: { fineCents: amount, fineReason: reason, incident: 'Reviewed', fineReviewedBy: user.email, fineReviewedAt: new Date() } }, { session })
    if (!result.modifiedCount) fail(409, 'This incident is no longer open.')
  }))

  api.get('/reports', inventoryManager, async ({ db, query }, res) => {
    const type = choice(query.type, ['inventory', 'borrowing', 'movements'], 'report type')
    const generatedAt = new Date()
    if (type === 'inventory') {
      const filter = {}
      const scope = choice(query.scope ?? 'all', ['all','active','archived'], 'inventory scope')
      const status = query.status ? choice(query.status, inventoryStatuses, 'inventory status') : ''
      if (scope !== 'all') filter.archived = scope === 'archived' ? true : { $ne: true }
      if (query.category) filter.category = id(query.category)
      if (query.location) filter.location = query.location === 'unassigned' ? null : id(query.location)
      const [items, directory] = await Promise.all([
        db.collection('InventoryItems').find(filter).sort({ code: 1 }).toArray(),
        db.collection('InventoryDirectory').find().toArray(),
      ])
      const refs = new Map(directory.map(r => [String(r._id), r.name]))
      const rows = items.map(i => [i.code, i.name, refs.get(String(i.category)), refs.get(String(i.location)),
        i.available, i.borrowed, i.damaged, i.missing, itemState(i)])
      return res.json({ generatedAt, columns: ['Code','Item','Category','Location','Available','Borrowed','Damaged','Missing','Status'],
        rows: status ? rows.filter(row => row[8] === status) : rows })
    }

    const range = {}
    const from = query.from ? date(query.from) : ''
    const to = query.to ? date(query.to) : ''
    if (from && to && from > to) fail(400, 'The start date must be on or before the end date.')
    if (from) range.$gte = new Date(from + 'T00:00:00+08:00')
    if (to) range.$lt = new Date(new Date(to + 'T00:00:00+08:00').getTime() + 86400000)
    const hasRange = Boolean(from || to)

    if (type === 'movements') {
      const groups = new Map(historyGroups.filter(group => group.id !== 'all').map(group => [group.id, group.label]))
      const group = query.group ? choice(query.group, [...groups.keys()], 'transaction category') : ''
      const entries = await db.collection('InventoryTransactions').find(hasRange ? { at: range } : {}).sort({ at: -1 }).toArray()
      const rows = entries.map(describeMovement).filter(entry => !group || entry.group === group).map(entry => [
        entry.at, entry.code, entry.itemName, groups.get(entry.group), entry.movement, entry.status, entry.quantity,
        entry.availableChange, entry.damagedChange, entry.missingChange, entry.actor, entry.remarks,
      ])
      return res.json({ generatedAt, columns: ['Recorded','Code','Item','Category','Transaction','Status','Quantity',
        'Available change','Damaged change','Missing change','Recorded by','Remarks'], rows })
    }

    const status = query.status ? choice(query.status, borrowingStatuses, 'borrowing status') : ''
    const minute = manilaMinute(generatedAt)
    const filter = { deletedAt:{ $exists:false }, ...(hasRange && { createdAt:range }) }
    if (status) filter.status = status === 'Overdue' ? 'Borrowed' : status
    const loans = await db.collection('StockRequests').find(filter).sort({ createdAt: -1 }).toArray()
    const rows = loans.map(r => [r.createdAt, r.code, r.itemName, r.faculty, r.quantity, loanSchedule(r.start,r.startTime), loanSchedule(r.due,r.dueTime), loanStatus(r,minute),
      r.reviewedBy, r.returnedAt, r.damaged, r.missing, r.fineCents == null ? '' : r.fineCents / 100])
    res.json({ generatedAt, columns: ['Requested','Code','Item','Faculty','Quantity','Pickup','Due','Status','Reviewed by',
      'Returned','Damaged','Missing','Fine (PHP)'], rows: status ? rows.filter(row => row[7] === status) : rows })
  })
  api.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.publicStatus) return res.status(error.publicStatus).json({ message:error.message, ...(error.publicCode && { code:error.publicCode }) })
    if (error.code === 11000) return res.status(409).json({ message: 'A record already uses that username, email, name or item code.' })
    if (error.status === 400 || error.status === 413) return res.status(error.status).json({ message: 'Check the submitted fields.' })
    console.error('Stockroom inventory unavailable:', error.name)
    res.status(503).json({ message: 'Inventory is temporarily unavailable. Refresh to check your latest records.' })
  })
  return api
}
