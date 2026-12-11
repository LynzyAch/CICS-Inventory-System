import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import express from 'express'
import { issueAdminInvitation } from './admin-invitations.js'
import { createAuthenticationApi } from './authentication-api.js'
import { createAuthenticationStore, sessionKey } from './authentication-store.js'

const uri = process.env.MONGODB_URI?.trim()

test('Admin invitations are email-bound, expiring, one-use and able to recover an existing Admin',{ skip:!uri },async t => {
  const databaseName = 'SRqa_invite_' + randomBytes(6).toString('hex')
  const store = createAuthenticationStore(uri,databaseName)
  const auth = createAuthenticationApi({ uri,databaseName,reminderTimer:false })
  const app = express()
  app.use('/api/auth',auth.api)
  const server = app.listen(0,'127.0.0.1')
  t.after(async () => {
    try {
      await new Promise(resolve => server.close(resolve))
      await auth.close()
      const database = await store.database()
      for (const collection of await database.collections()) await collection.drop()
    } finally {
      await store.close()
    }
  })
  await once(server,'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api/auth/'
  const accounts = await store.ready()
  const email = 'new-admin@example.test'
  const username = 'invited-admin'
  const password = 'invitation-password-example'
  const replacement = 'updated-password-example'
  await accounts.insertOne({ kind:'account',role:'faculty',email:'faculty@example.test',username:'faculty',active:true })
  await assert.rejects(issueAdminInvitation(accounts,{ email:'faculty@example.test',recovery:true }),/active Admin/)
  await assert.rejects(issueAdminInvitation(accounts,{ email:'faculty@example.test' }),/already uses/)

  const superseded = await issueAdminInvitation(accounts,{ email })
  const code = await issueAdminInvitation(accounts,{ email:email.toUpperCase() })
  const tokenRecord = await accounts.findOne({ kind:'admin-invitation',tokenHash:sessionKey(code) })
  assert.ok(tokenRecord.expiresAt > new Date())
  assert.equal(JSON.stringify(tokenRecord).includes(code),false)

  async function request(path,body,cookie) {
    return fetch(base + path,{
      method:body ? 'POST' : 'GET',
      headers:{ ...(body && { 'Content-Type':'application/json' }), ...(cookie && { Cookie:cookie }) },
      body:body ? JSON.stringify(body) : undefined,
    })
  }

  const redeem = changes => request('admin-invitations/redeem',{
    email,username,code,password,confirmPassword:password,role:'faculty',...changes,
  })
  assert.equal((await redeem({ code:superseded })).status,400)
  assert.equal((await redeem({ email:'wrong@example.test' })).status,400)
  assert.equal((await redeem({ confirmPassword:replacement })).status,400)
  assert.equal((await redeem({ password:'Too_short',confirmPassword:'Too_short' })).status,400)
  assert.equal((await redeem({ username:'faculty' })).status,409)
  assert.equal(await accounts.countDocuments({ kind:'account',email }),0)

  const concurrent = await Promise.all([redeem(),redeem()])
  assert.deepEqual(concurrent.map(response=>response.status).sort(),[201,400])
  const creation = concurrent.find(response=>response.status === 201)
  assert.equal(creation.headers.get('cache-control'),'no-store')
  assert.equal(creation.headers.get('set-cookie'),null)
  const account = await accounts.findOne({ kind:'account',email })
  assert.equal(account.role,'admin')
  assert.equal(account.active,true)
  assert.notEqual(account.passwordHash,password)

  const signedIn = await request('login',{ username,password })
  assert.equal(signedIn.status,200)
  assert.equal((await signedIn.json()).user.role,'admin')
  const cookie = signedIn.headers.get('set-cookie').split(';')[0]
  await accounts.updateOne({ _id:account._id },{ $set:{ authVersion:null } })
  const recoverCode = await issueAdminInvitation(accounts,{ email,recovery:true })
  const expiredEmail = 'expired@example.test'
  const expiredCode = await issueAdminInvitation(accounts,{ email:expiredEmail })
  await accounts.updateOne({ tokenHash:sessionKey(expiredCode) },{ $set:{ expiresAt:new Date(0) } })
  assert.equal((await redeem({ email:expiredEmail,code:expiredCode,username:'expired-admin' })).status,400)
  const recover = () => redeem({ code:recoverCode,username:'different-username',password:replacement,confirmPassword:replacement })
  assert.equal((await recover()).status,200)
  assert.equal((await recover()).status,400)
  assert.equal((await (await request('session',undefined,cookie)).json()).user,null)
  assert.equal((await request('login',{ username,password })).status,401)
  const recovered = await request('login',{ username,password:replacement })
  assert.equal(recovered.status,200)
  assert.equal((await recovered.json()).user.id,account._id.toString())
})
