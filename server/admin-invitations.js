import { randomBytes } from 'node:crypto'
import { hashPassword, normalizeEmail, normalizeUsername, sessionKey, validPassword } from './authentication-store.js'

const invitationLifetime = 30 * 60 * 1000
const invitationPrefix = 'admin-invitation:'
const invitationId = email => invitationPrefix + email
export class AdminInvitationIssueError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export function adminInvitationPath(token, recovery = false) {
  const query = new URLSearchParams({ mode:'admin-invite' })
  if (recovery) query.set('intent','recovery')
  return '/login?' + query + '#' + new URLSearchParams({ invite:token })
}

const invalidInvitation = { status:400, message:'This invitation is invalid, expired, or already used. Request a new link.' }

export async function issueAdminInvitation(accounts, { email:rawEmail, recovery = false }) {
  const email = normalizeEmail(rawEmail)
  if (!email) throw new AdminInvitationIssueError('Enter a valid recipient email address.')
  const registered = await accounts.findOne({ kind:'account',email }, {
    projection:{ _id:1,role:1,active:1,authVersion:1 },
  })
  if (recovery && (registered?.role !== 'admin' || registered.active !== true)) {
    throw new AdminInvitationIssueError('An active Admin account must already use this email for recovery.')
  }
  if (!recovery && registered) throw new AdminInvitationIssueError('An account already uses this email. Choose a different email or use recovery for an active Admin.',409)

  const token = randomBytes(32).toString('hex')
  await accounts.replaceOne({ _id:invitationId(email) },{
    _id:invitationId(email),kind:'admin-invitation',tokenHash:sessionKey(token),
    expiresAt:new Date(Date.now() + invitationLifetime),
    ...(recovery && { accountId:registered._id,accountVersion:registered.authVersion ?? null }),
  },{ upsert:true })
  return token
}

export async function redeemAdminInvitation(db, { email:rawEmail, code, username:rawUsername, password, confirmPassword } = {}) {
  const requestedEmail = normalizeEmail(rawEmail)
  if ((rawEmail !== undefined && !requestedEmail) || typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code)) return invalidInvitation
  if (!validPassword(password) || password.length < 12 || password !== confirmPassword) {
    return { status:400,message:'Enter matching passwords with 12 to 256 characters.' }
  }

  const accounts = db.collection('Authentication')
  const tokenFilter = { kind:'admin-invitation',tokenHash:sessionKey(code), ...(requestedEmail && { _id:invitationId(requestedEmail) }) }
  const invitation = await accounts.findOne({ ...tokenFilter,expiresAt:{ $gt:new Date() } })
  if (!invitation) return invalidInvitation
  const username = normalizeUsername(rawUsername)
  if (!invitation.accountId && !username) {
    return { status:400,message:'For a new account, use a username of 3–40 letters, digits, periods, underscores or hyphens, starting with a letter or digit.' }
  }

  const passwordHash = await hashPassword(password)
  try {
    return await db.client.withSession(session=>session.withTransaction(async()=>{
      const now = new Date()
      const claimed = await accounts.findOneAndDelete({ ...tokenFilter,_id:invitation._id,expiresAt:{ $gt:now } },{ session })
      if (!claimed) return invalidInvitation
      const email = claimed._id.slice(invitationPrefix.length)
      if (claimed.accountId) {
        const result = await accounts.updateOne({
          _id:claimed.accountId,kind:'account',email,role:'admin',active:true,authVersion:claimed.accountVersion,
        },{
          $set:{ passwordHash,passwordChangedAt:now,authVersion:(claimed.accountVersion ?? 0) + 1 },
          $unset:{ recoveryKey:'',recoveryUntil:'' },
        },{ session })
        if (!result.modifiedCount) return invalidInvitation
        return { status:200,message:'Admin password updated. Sign in with your new password.' }
      }

      await accounts.insertOne({ kind:'account',role:'admin',active:true,username,email,passwordHash,
        createdAt:now,passwordChangedAt:now },{ session })
      return { status:201,message:'Admin account created. Sign in with your new credentials.' }
    },{ writeConcern:{ w:'majority' } }))
  } catch (error) {
    if (error.code === 11000) return { status:409,message:'That email or username is already in use.' }
    throw error
  }
}
