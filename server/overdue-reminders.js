import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { ObjectId } from 'mongodb'
import { normalizeEmail } from './authentication-store.js'
import { loanSchedule } from '../shared/loan-status.js'
import { overdueLoanSchedule } from './inventory-model.js'

const interval = 60_000
const retryDelay = 60 * interval
const placeholderDelay = 24 * retryDelay

export function overdueEmailConfig(env) {
  const service = env.EMAILJS_OVERDUE_SERVICE_ID?.trim()
  const template = env.EMAILJS_OVERDUE_TEMPLATE_ID?.trim()
  const publicKey = env.EMAILJS_OVERDUE_PUBLIC_KEY?.trim()
  const privateKey = env.EMAILJS_OVERDUE_PRIVATE_KEY?.trim()
  return service && template && publicKey && privateKey ? { service,template,publicKey,privateKey } : null
}

export async function sendOverdueEmail(config, params) {
  const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method:'POST', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(12_000),
    body:JSON.stringify({
      service_id:config.service, template_id:config.template, user_id:config.publicKey,
      accessToken:config.privateKey, template_params:params,
    }),
  })
  return response.status
}

function reminderRecipient(email) {
  const address = normalizeEmail(email)
  if (!address || !/^[a-z0-9._%+-]+@[a-z0-9.-]+$/i.test(address)) return null
  const domain = address.split('@')[1]
  return /(?:^|\.)(test|example|invalid|localhost)$/.test(domain) || /^example\.(com|net|org)$/.test(domain) ? null : address
}

export async function sendNextOverdueReminder(db, send, now = new Date()) {
  const requests = db.collection('StockRequests')
  const token = randomUUID()
  const loan = await requests.findOneAndUpdate({
    status:'Borrowed', borrowerDeletedAt:{ $exists:false },
    $and:[overdueLoanSchedule(now),
      { $or:[{ deletedAt:{ $exists:false } },{ forceDeleted:true }] },
      { $or:[
        { $expr:{ $ne:[{ $ifNull:['$overdueEmail.due',''] },'$due'] } },
        { $expr:{ $ne:[{ $ifNull:['$overdueEmail.dueTime',''] },{ $ifNull:['$dueTime',''] }] } },
        { 'overdueEmail.sentAt':{ $exists:false }, 'overdueEmail.nextAttemptAt':{ $lte:now } },
      ] },
    ],
  },[{ $set:{ overdueEmail:{ due:'$due', dueTime:{ $ifNull:['$dueTime',''] }, token, nextAttemptAt:new Date(now.getTime() + retryDelay) } } }],
  { sort:{ due:1,_id:1 }, returnDocument:'after' })
  if (!loan) return 'empty'

  const claim = { _id:loan._id, status:'Borrowed', borrowerDeletedAt:{ $exists:false }, due:loan.due, dueTime:loan.dueTime || { $in:[null,''] }, 'overdueEmail.token':token }
  async function defer(delay) {
    await requests.updateOne(claim,{ $set:{ 'overdueEmail.nextAttemptAt':new Date(now.getTime() + delay) }, $unset:{ 'overdueEmail.token':'' } })
  }
  const account = ObjectId.isValid(loan.facultyId)
    ? await db.collection('Authentication').findOne({ _id:new ObjectId(loan.facultyId), kind:'account', role:'faculty', active:true },
      { projection:{ email:1, fullName:1, username:1 } })
    : null
  const email = reminderRecipient(account?.email)
  if (!email) {
    await defer(placeholderDelay)
    return 'skipped'
  }
  if (!await requests.findOne(claim,{ projection:{ _id:1 } })) return 'skipped'
  let status
  try {
    status = await send({
      to_email:email, borrower_name:account.fullName || account.username || 'Faculty member',
      item_name:loan.itemName, item_code:loan.code, quantity:loan.quantity, due_date:loanSchedule(loan.due,loan.dueTime),
    })
  } catch {
    // Wait before retrying an unconfirmed provider response.
  }
  if (status >= 200 && status < 300) {
    await requests.updateOne(claim,{ $set:{ 'overdueEmail.sentAt':new Date() }, $unset:{ 'overdueEmail.token':'' } })
    return 'sent'
  }
  await defer(retryDelay)
  return 'deferred'
}

export async function runOverdueReminderSweep(store, config, keepRunning = () => true) {
  const db = await store.database()
  for (let i = 0; i < 20 && keepRunning(); i++) {
    const outcome = await sendNextOverdueReminder(db,params => sendOverdueEmail(config,params))
    if (outcome === 'empty') return
    if (outcome === 'deferred') {
      console.warn('Stockroom overdue email was not confirmed. It will be retried.')
      return
    }
    if (outcome === 'sent' && keepRunning()) await pause(1100)
  }
}

export function startOverdueReminders(store, config) {
  if (!config) return () => {}
  let stopped = false
  let timer
  let running
  function schedule(delay) {
    timer = setTimeout(() => { running = sweep() },delay)
    timer.unref()
  }
  async function sweep() {
    try {
      await runOverdueReminderSweep(store,config,() => !stopped)
    } catch {
      console.warn('Stockroom could not check overdue email reminders.')
    } finally {
      if (!stopped) schedule(interval)
    }
  }
  schedule(0)
  return async () => {
    stopped = true
    clearTimeout(timer)
    await running
  }
}
