import { fileURLToPath } from 'node:url'
import express from 'express'
import { overdueEmailConfig } from './overdue-reminders.js'
import { createAuthenticationApi } from './authentication-api.js'

const app = express()
app.disable('x-powered-by')

const { api, inventory, close } = createAuthenticationApi({
  uri: process.env.MONGODB_URI?.trim(),
  overdueEmail:overdueEmailConfig(process.env),
  secureCookies: process.env.NODE_ENV === 'production',
})
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const entry = fileURLToPath(new URL('../dist/index.html', import.meta.url))

app.use('/api/auth', api)
app.use('/api/inventory', inventory)
app.use(express.static(dist))
app.get(['/login', '/workspace'], (_request, response) => response.sendFile(entry))

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3001)
const server = app.listen(port, host, () => {
  console.log('Stockroom listening on ' + host + ':' + port)
})

function shutdown() {
  server.close(() => { void close() })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
