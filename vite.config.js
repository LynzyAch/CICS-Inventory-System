import { defineConfig, loadEnv } from 'vite'
import { overdueEmailConfig } from './server/overdue-reminders.js'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createAuthenticationApi } from './server/authentication-api.js'

function authenticationPlugin(uri,overdueEmail) {
  function attach(server) {
    const { api, inventory, close } = createAuthenticationApi({ uri,overdueEmail })
    server.middlewares.use('/api/auth', api)
    server.middlewares.use('/api/inventory', inventory)
    server.httpServer?.once('close', () => { void close() })
  }

  return {
    name: 'stockroom-authentication',
    configureServer: attach,
    configurePreviewServer: attach,
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode,process.cwd(),['MONGODB_URI','EMAILJS_OVERDUE_'])
  return {
    plugins: [react(), tailwindcss(), authenticationPlugin(env.MONGODB_URI?.trim(),overdueEmailConfig(env))],
  }
})
