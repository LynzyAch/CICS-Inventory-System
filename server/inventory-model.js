import { ObjectId } from 'mongodb'
import { manilaMinute } from '../shared/loan-status.js'

export function fail(status, message, publicCode) {
  throw Object.assign(new Error(message), { publicStatus:status, publicCode })
}

export function string(value, label, { optional = false, max = 160 } = {}) {
  if (optional && (value == null || value === '')) return ''
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.trim().length > max) {
    fail(400, 'Check the ' + label + ' field (maximum ' + max + ' characters).')
  }
  return value.trim()
}

export function integer(value, label, min = 0) {
  if (!Number.isSafeInteger(value) || value < min || value > 1000000) fail(400, 'Enter a valid ' + label + '.')
  return value
}

export function choice(value, allowed, label) {
  if (!allowed.includes(value)) fail(400, 'Choose a valid ' + label + '.')
  return value
}

export function id(value) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) fail(400, 'Invalid record reference.')
  return new ObjectId(value)
}

export function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Enter a valid calendar date.')
  const parsed = new Date(value + 'T00:00:00Z')
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(400, 'Enter a valid calendar date.')
  return value
}

function loanTime(value,label) {
  if (value == null) return undefined
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) fail(400, 'Enter a valid ' + label + ' time.')
  return value
}

export function loanDates(body, { pickupLocked = false } = {}) {
  const start = date(body.start)
  const due = date(body.due)
  const startTime = loanTime(body.startTime,'pickup')
  const dueTime = loanTime(body.dueTime,'return')
  if (!pickupLocked && Boolean(startTime) !== Boolean(dueTime)) fail(400, 'Enter both pickup and return times.')
  if (due < start || (due === start && startTime && dueTime && dueTime <= startTime)) {
    fail(400, 'Choose a return deadline after the pickup time.')
  }
  return { start, due, ...(startTime && { startTime }), ...(dueTime && { dueTime }) }
}

export function overdueLoanSchedule(now) {
  const minute = manilaMinute(now)
  const today = minute.slice(0,10)
  return { $or:[
    { due:{ $gte:'0001-01-01', $lt:today } },
    { due:today, dueTime:{ $gte:'00:00', $lte:minute.slice(11) } },
  ] }
}

export function itemState(item) {
  if (item.archived) return 'Retired'
  if (!item.available) {
    if (item.borrowed) return 'On loan'
    if (item.damaged) return 'Damaged'
    if (item.missing) return 'Missing'
    return 'Out of stock'
  }
  return item.available <= item.reorder ? 'Low stock' : 'Available'
}

export async function itemDetails(db, body, session, allowUnassignedLocation = false) {
  const category = id(body.category)
  const location = allowUnassignedLocation && !body.location ? null : id(body.location)
  if (!Array.isArray(body.suppliers) || body.suppliers.length > 50) fail(400, 'Check the suppliers.')
  const suppliers = [...new Set(body.suppliers)].map(id)
  const count = await db.collection('InventoryDirectory').countDocuments({ $or: [
    { _id: category, kind: 'category' }, { _id: location, kind: 'location' },
    { _id: { $in: suppliers }, kind: 'supplier' },
  ] }, { session })
  if (count !== 1 + Number(Boolean(location)) + suppliers.length) fail(400, 'Choose existing category, location and supplier records.')
  return {
    name: string(body.name, 'item name'), code: string(body.code, 'item code', { max: 60 }).toUpperCase(),
    description: string(body.description, 'description', { optional: true, max: 600 }),
    unit: string(body.unit, 'unit', { max: 32 }), kind: choice(body.kind, ['equipment', 'supply'], 'item type'),
    reorder: integer(body.reorder, 'reorder level'), category, location, suppliers,
  }
}

export function movement(db, session, user, item, type, quantity, remarks, extra = {}) {
  return db.collection('InventoryTransactions').insertOne({
    at: new Date(), actorId: user.id, actor: user.email, itemId: item._id,
    code: item.code, itemName: item.name, type, quantity, remarks, ...extra,
  }, { session })
}

export async function setup(db) {
  await Promise.all([
    db.collection('InventorySubmissions').createIndex({ at: 1 }),
    db.collection('InventoryItems').createIndex({ code: 1 }, { unique: true }),
    db.collection('InventoryDirectory').createIndex({ kind: 1, key: 1 }, { unique: true }),
    db.collection('StockRequests').createIndex({ facultyId: 1, createdAt: -1 }),
    db.collection('FacultyInbox').createIndex({ facultyId: 1, createdAt: -1, _id: -1 }),
    db.collection('FacultyInbox').createIndex({ facultyId:1, requestId:1, deadline:1 },
      { unique:true, partialFilterExpression:{ deadline:{ $exists:true } } }),
    db.collection('StockRequests').createIndex({ itemId: 1, status: 1 }),
    db.collection('StockRequests').createIndex({ status:1, due:1, _id:1 }),
    db.collection('InventoryTransactions').createIndex({ at: -1 }),
    db.collection('InventoryTransactions').createIndex({ facultyId: 1, at: -1 }),
  ])
}
