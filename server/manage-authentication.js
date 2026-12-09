import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { createAuthenticationStore, hashPassword, isRole, normalizeEmail, normalizeUsername, validPassword } from './authentication-store.js'

async function readPassword() {
  if (!process.stdin.isTTY) throw new Error('Run account creation in an interactive terminal.')
  const silentOutput = new Writable({ write(_chunk, _encoding, done) { done() } })
  const terminal = createInterface({ input: process.stdin, output: silentOutput, terminal: true })
  const controller = new AbortController()
  terminal.once('SIGINT', () => controller.abort())
  const options = { signal: controller.signal }

  try {
    process.stdout.write('Password (6 to 256 characters): ')
    const password = await terminal.question('', options)
    process.stdout.write('\nConfirm password: ')
    if (password !== await terminal.question('', options)) throw new Error('The passwords do not match.')
    if (!validPassword(password)) throw new Error('Use a password of 6 to 256 characters.')
    return password
  } finally {
    terminal.close()
    silentOutput.end()
    process.stdout.write('\n')
  }
}

async function main() {
  const [command, rawEmail, role, rawUsername] = process.argv.slice(2)
  const email = normalizeEmail(rawEmail)
  const username = normalizeUsername(rawUsername ?? email?.split('@')[0])
  if (command !== 'check' && (command !== 'create-account' || !email || !username || !isRole(role))) {
    console.error('Usage: npm run auth:create-account -- name@college.edu faculty|custodian|admin [username]')
    process.exitCode = 1
    return
  }

  const uri = process.env.MONGODB_URI?.trim()
  if (!uri) {
    console.error('Set MONGODB_URI in .env.local first.')
    process.exitCode = 1
    return
  }

  const store = createAuthenticationStore(uri)
  try {
    const collection = await store.ready()
    if (command === 'check') {
      const count = await collection.countDocuments({ kind: 'account' })
      console.log('Connected to StockRoom.Authentication. Login accounts: ' + count)
      return
    }

    let password
    try {
      password = await readPassword()
    } catch (error) {
      console.error(error.name === 'AbortError' ? 'Account creation cancelled.' : error.message)
      process.exitCode = 1
      return
    }

    await collection.insertOne({
      kind: 'account', username,
      email,
      role,
      active: true,
      passwordHash: await hashPassword(password),
      createdAt: new Date(),
    })
    console.log('Created ' + role + ' login account.')
  } catch (error) {
    console.error(error.code === 11000
      ? 'A login account already uses that email or username.'
      : 'Could not access StockRoom.Authentication. Check the URI, Atlas access, and database permissions.')
    process.exitCode = 1
  } finally {
    await store.close()
  }
}

await main()
