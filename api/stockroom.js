import { timingSafeEqual } from 'node:crypto'
import express from 'express'
import { createAuthenticationApi } from '../server/authentication-api.js'
import { overdueEmailConfig } from '../server/overdue-reminders.js'

const cronSecret = process.env.CRON_SECRET?.trim()
const overdueEmail = cronSecret ? overdueEmailConfig(process.env) : null
const { api, inventory, checkOverdueReminders } = createAuthenticationApi({
  uri:process.env.MONGODB_URI?.trim(),
  secureCookies:true,
  overdueEmail,
  reminderTimer:false,
})
const app = express()
app.disable('x-powered-by')
app.set('trust proxy',1)
app.use('/api/auth',api)
app.use('/api/inventory',inventory)
app.get('/api/cron/overdue',async (request,response) => {
  response.set('Cache-Control','no-store')
  if (!overdueEmail) return response.sendStatus(204)
  const expected = Buffer.from('Bearer ' + cronSecret)
  const supplied = Buffer.from(request.get('Authorization') || '')
  if (expected.length !== supplied.length || !timingSafeEqual(expected,supplied)) {
    return response.sendStatus(401)
  }
  await checkOverdueReminders()
  response.sendStatus(204)
})

export default function handler(request,response) {
  const url = new URL(request.url,'http://localhost')
  if (url.pathname === '/api/stockroom') {
    const route = url.searchParams.get('__stockroom_route')
    if (!route || !/^\/api\/(?:auth|inventory|cron)\/[a-z0-9/-]+$/i.test(route)) {
      response.statusCode = 404
      return response.end()
    }
    url.pathname = route
  }
  url.searchParams.delete('__stockroom_route')
  request.url = url.pathname + url.search
  return app(request,response)
}
