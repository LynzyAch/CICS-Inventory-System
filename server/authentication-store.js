import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { MongoClient } from 'mongodb'

const deriveKey = promisify(scrypt)
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const dummyHash = 'scrypt-v1:' + '0'.repeat(32) + ':' + '0'.repeat(128)
const hashPattern = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/

export const sessionDurationMs = 8 * 60 * 60 * 1000

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

export function normalizeUsername(value) {
  if (typeof value !== 'string') return null
  const username = value.trim().toLowerCase()
  return /^[a-z0-9][a-z0-9._-]{2,39}$/.test(username) ? username : null
}

export function validPassword(value) {
  return typeof value === 'string' && value.length >= 6 && value.length <= 256
}

// Assign old email-only records once. Concurrent application starts may run this together.
async function assignLegacyUsernames(collection) {
  const missing = { kind: 'account', username: { $exists: false } }
  for await (const account of collection.find(missing, { projection: { email: 1 } }).sort({ _id: 1 })) {
    const base = normalizeUsername(account.email.split('@')[0]) || 'member'
    let username = base
    for (;;) {
      try {
        await collection.updateOne({ ...missing, _id: account._id }, { $set: { username } })
        break
      } catch (error) {
        if (error.code !== 11000) throw error
        username = base.slice(0, 23) + '-' + randomBytes(8).toString('hex')
      }
    }
  }
}

export function isRole(value) {
  return value === 'faculty' || value === 'admin' || value === 'custodian'
}

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await deriveKey(password, salt, 64, scryptOptions)
  return ['scrypt-v1', salt.toString('hex'), key.toString('hex')].join(':')
}

export async function verifyPassword(password, encoded) {
  const stored = hashPattern.exec(typeof encoded === 'string' ? encoded : '')
  const [, salt, key] = stored || hashPattern.exec(dummyHash)
  const derived = await deriveKey(password, Buffer.from(salt, 'hex'), 64, scryptOptions)
  return timingSafeEqual(derived, Buffer.from(key, 'hex')) && Boolean(stored)
}

export function sessionKey(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function createAuthenticationStore(uri, databaseName = 'StockRoom') {
  let client
  let pendingConnection

  async function connect() {
    if (!uri) throw new Error('Missing MONGODB_URI')
    const nextClient = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
    try {
      await nextClient.connect()
      const collection = nextClient.db(databaseName).collection('Authentication')
      await collection.createIndexes([
        {
          name: 'auth_account_email',
          key: { email: 1 },
          unique: true,
          partialFilterExpression: { kind: 'account' },
        },
        {
          name: 'auth_account_username',
          key: { username: 1 },
          unique: true,
          partialFilterExpression: { kind: 'account', username: { $type: 'string' } },
        },
        {
          name: 'auth_invitation_token',
          key: { tokenHash: 1 },
          partialFilterExpression: { kind: 'admin-invitation' },
        },
        {
          name: 'auth_session_expiration',
          key: { expiresAt: 1 },
          expireAfterSeconds: 0,
        },
      ])
      await assignLegacyUsernames(collection)
      client = nextClient
      return collection
    } catch (error) {
      await nextClient.close().catch(() => {})
      throw error
    }
  }

  return {
    ready() {
      pendingConnection ??= connect().catch(error => {
        pendingConnection = undefined
        throw error
      })
      return pendingConnection
    },
    async database() {
      await this.ready()
      return client.db(databaseName)
    },
    async close() {
      await pendingConnection?.catch(() => {})
      await client?.close()
    },
  }
}
