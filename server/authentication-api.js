import { createInventoryApi } from './inventory-api.js'
import { AdminInvitationIssueError, adminInvitationPath, issueAdminInvitation, redeemAdminInvitation } from './admin-invitations.js'
import { randomBytes } from 'node:crypto'
import { runOverdueReminderSweep, startOverdueReminders } from './overdue-reminders.js'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import {
  createAuthenticationStore, isRole, normalizeEmail,
  hashPassword, normalizeUsername, sessionDurationMs, sessionKey, validPassword, verifyPassword,
} from './authentication-store.js'

const cookieName = 'stockroom_session'
const accountFields = { username: 1, pendingApproval: 1, authVersion: 1, email: 1, role: 1, active: 1 }

function readSessionToken(request) {
  return request.headers.cookie?.match(/(?:^|;\s*)stockroom_session=([a-f0-9]{64})(?:;|$)/)?.[1]
}

function publicAccount(account) {
  if (account?.active !== true || !isRole(account.role)) return null
  return { id: account._id.toString(), email: account.email, username: account.username, role: account.role }
}

function requireJson(request, response, next) {
  if (!request.is('application/json')) {
    return response.status(415).json({ message: 'Send a JSON request.' })
  }
  next()
}

export function createAuthenticationApi({ uri, secureCookies = false, databaseName = 'StockRoom', overdueEmail = null, reminderTimer = true }) {
  const configured = Boolean(uri)
  const api = express()
  const store = createAuthenticationStore(uri, databaseName)
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/' }
  const credentialRate = { windowMs:15 * 60 * 1000, limit:15, standardHeaders:'draft-8', legacyHeaders:false }
  const limitLogin = rateLimit({
    ...credentialRate,
    message:{ message:'Too many sign-in attempts. Please try again later.' },
  })
  const limitRolePreview = rateLimit({
    ...credentialRate,
    message:{ message:'Role preview is temporarily unavailable. You can still sign in.' },
  })

  api.disable('x-powered-by')
  api.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  })

  async function sessionAccount(request) {
    const token = readSessionToken(request)
    if (!configured || !token) return null
    const collection = await store.ready()
    const [account] = await collection.aggregate([
      { $match: { _id: sessionKey(token), kind: 'session', expiresAt: { $gt: new Date() } } },
      { $lookup: { from: collection.collectionName, localField: 'accountId', foreignField: '_id', as: 'account' } },
      { $unwind: '$account' },
      { $match: { $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, { $ifNull: ['$account.authVersion', 0] }] } } },
      { $replaceWith: '$account' },
      { $match: { kind: 'account' } },
      { $project: accountFields },
    ]).toArray()
    return account
  }

  async function sessionUser(request) {
    return publicAccount(await sessionAccount(request))
  }

  api.get('/session', async (request, response) => {
    const user = await sessionUser(request)
    if (!user && readSessionToken(request)) response.clearCookie(cookieName, cookieOptions)
    response.json({ configured, user })
  })

  const limitRegistration = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10,
    message: { message: 'Too many registration attempts. Try again later.' },
  })
  api.post('/register', requireJson, limitRegistration, express.json({ limit: '8kb' }), async (request, response) => {
    const { email: rawEmail, username: rawUsername, password, confirmPassword } = request.body || {}
    const email = normalizeEmail(rawEmail)
    const username = normalizeUsername(rawUsername)
    if (!email || !username || !validPassword(password) || password !== confirmPassword) {
      return response.status(400).json({ message: 'Check your email, username and matching passwords (6 to 256 characters).' })
    }
    const collection = await store.ready()
    try {
      await collection.insertOne({ kind: 'account', username, email, passwordHash: await hashPassword(password),
        active: false, pendingApproval: true, createdAt: new Date() })
    } catch (error) {
      if (error.code !== 11000) throw error
      return response.status(409).json({ message: 'That email or username is already registered.' })
    }
    response.status(201).json({ message: 'Registration received. An Admin must assign your role and activate your account before you can sign in.' })
  })

  const limitAdminInvitationIssue = rateLimit({
    ...credentialRate,
    message:{ message:'Too many invitation requests. Please try again later.' },
  })
  api.post('/admin-invitations/issue',requireJson,limitAdminInvitationIssue,express.json({ limit:'8kb' }),async (request,response) => {
    const user = await sessionUser(request)
    if (!user) return response.status(401).json({ message:'Sign in as an Admin to generate an invitation.' })
    if (user.role !== 'admin') return response.status(403).json({ message:'Only Admins can generate an Admin invitation.' })
    try {
      const token = await issueAdminInvitation(await store.ready(),{ email:request.body?.email })
      response.status(201).json({ path:adminInvitationPath(token) })
    } catch (error) {
      if (!(error instanceof AdminInvitationIssueError)) throw error
      response.status(error.status).json({ message:error.message })
    }
  })

  const limitAdminInvitation = rateLimit({
    ...credentialRate,
    limit:10,
    message:{ message:'Too many invitation attempts. Please try again later.' },
  })
  api.post('/admin-invitations/redeem',requireJson,limitAdminInvitation,express.json({ limit:'8kb' }),async (request,response) => {
    if (!configured) return response.status(503).json({ message:'Admin invitations are currently unavailable.' })
    const { status,message } = await redeemAdminInvitation(await store.database(),request.body ?? {})
    response.status(status).json({ message })
  })

  const limitRecovery = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 12,
    message: { message: 'Too many recovery attempts. Try again later.' },
  })
  api.post('/reset-password', requireJson, limitRecovery, express.json({ limit: '8kb' }), async (request, response) => {
    const { email: rawEmail, code, password, confirmPassword } = request.body || {}
    const email = normalizeEmail(rawEmail)
    if (!email || typeof code !== 'string' || !/^[a-f0-9]{32}$/.test(code) || !validPassword(password) || password !== confirmPassword) {
      return response.status(400).json({ message: 'Check the email, recovery code and matching passwords.' })
    }
    const collection = await store.ready()
    const account = await collection.updateOne({
      kind: 'account', active: true, email, recoveryKey: sessionKey(code), recoveryUntil: { $gt: new Date() },
    }, {
      $set: { passwordHash: await hashPassword(password), passwordChangedAt: new Date() }, $inc: { authVersion: 1 },
      $unset: { recoveryKey: '', recoveryUntil: '' },
    })
    if (!account.modifiedCount) return response.status(400).json({ message: 'The recovery code is invalid or expired.' })
    response.json({ message: 'Password updated. Sign in with your email or username and new password.' })
  })

  async function authenticateCredentials(request, response, next) {
    if (!configured) return response.status(503).json({ message: 'Live sign-in is not configured.' })

    const identifier = request.body?.username
    const email = normalizeEmail(identifier)
    const username = normalizeUsername(identifier)
    const password = request.body?.password
    if (!(email || username) || typeof password !== 'string' || !password || password.length > 256) {
      return response.status(400).json({ message: 'Enter a valid email or username and password.' })
    }

    const collection = await store.ready()
    const account = await collection.findOne(
      { kind:'account', ...(email ? { email } : { username }) },
      { projection:{ ...accountFields, passwordHash:1 } },
    )
    const matches = await verifyPassword(password, account?.passwordHash)
    const user = publicAccount(account)
    if (matches && account.pendingApproval && !account.active) {
      return response.status(403).json({ message: 'Your registration is awaiting Admin approval.' })
    }
    if (!matches || !user) {
      return response.status(401).json({ message: 'Sign-in failed. Check your email or username and password.' })
    }

    response.locals.authentication = { collection, accountId: account._id, authVersion: account.authVersion || 0, user }
    next()
  }

  const credentials = express.json({ limit:'8kb' })

  api.post('/detect-role', requireJson,limitRolePreview,credentials,authenticateCredentials, (_request, response) => {
    response.json({ role: response.locals.authentication.user.role })
  })

  api.post('/login', requireJson,limitLogin,credentials,authenticateCredentials, async (request, response) => {
    const { collection, accountId, authVersion, user } = response.locals.authentication
    const previousToken = readSessionToken(request)
    if (previousToken) await collection.deleteOne({ _id: sessionKey(previousToken), kind: 'session' })

    const token = randomBytes(32).toString('hex')
    const issuedAt = new Date()
    await collection.insertOne({
      _id: sessionKey(token),
      kind: 'session',
      accountId, authVersion,
      createdAt: issuedAt,
      expiresAt: new Date(issuedAt.getTime() + sessionDurationMs),
    })
    response.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionDurationMs }).json({ user })
  })

  const limitPasswordChange = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10,
    message: { message: 'Too many password change attempts. Try again later.' },
  })
  api.post('/change-password', requireJson, express.json({ limit: '8kb' }), async (request, response, next) => {
    const account = await sessionAccount(request)
    if (!publicAccount(account)) return response.status(401).json({ message: 'Sign in to change your password.' })
    response.locals.passwordAccount = account
    next()
  }, limitPasswordChange, async (request, response) => {
    const { currentPassword, password, confirmPassword } = request.body || {}
    if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 256 ||
      !validPassword(password) || password !== confirmPassword) {
      return response.status(400).json({ message: 'Enter your current password and matching new passwords (6 to 256 characters).' })
    }

    const account = response.locals.passwordAccount
    const collection = await store.ready()
    const filter = { _id: account._id, kind: 'account', role: account.role, active: true, authVersion: account.authVersion ?? null }
    const stored = await collection.findOne(filter, { projection: { passwordHash: 1 } })
    if (!await verifyPassword(currentPassword, stored?.passwordHash)) {
      return response.status(400).json({ message: 'The current password is incorrect.' })
    }
    if (password === currentPassword) {
      return response.status(400).json({ message: 'Choose a new password that differs from your current password.' })
    }

    const changed = await collection.updateOne({ ...filter, passwordHash: stored.passwordHash }, {
      $set: { passwordHash: await hashPassword(password), passwordChangedAt: new Date() },
      $inc: { authVersion: 1 },
      $unset: { recoveryKey: '', recoveryUntil: '' },
    })
    if (!changed.modifiedCount) return response.status(409).json({ message: 'Your account changed. Reload the page and try again.' })
    response.clearCookie(cookieName, cookieOptions).json({ message: 'Password changed. Sign in with your new password.' })
  })

  api.post('/logout', requireJson, async (request, response) => {
    const token = readSessionToken(request)
    if (configured && token) {
      const collection = await store.ready()
      await collection.deleteOne({ _id: sessionKey(token), kind: 'session' })
    }
    response.clearCookie(cookieName, cookieOptions).status(204).end()
  })

  api.use((error, _request, response, _next) => {
    if (error.status === 400 || error.status === 413) {
      return response.status(error.status).json({ message: 'Invalid sign-in request.' })
    }
    console.error('Stockroom authentication operation failed.')
    response.status(503).json({ message: 'Sign-in is currently unavailable.' })
  })

  const remindersEnabled = Boolean(configured && overdueEmail)
  const stopReminders = startOverdueReminders(store,reminderTimer && remindersEnabled && overdueEmail)
  return {
    api,
    inventory:createInventoryApi(store,sessionUser,remindersEnabled),
    checkOverdueReminders:async () => {
      if (remindersEnabled) await runOverdueReminderSweep(store,overdueEmail)
    },
    close:async () => {
      await stopReminders()
      await store.close()
    },
  }
}
