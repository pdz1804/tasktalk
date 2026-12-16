// Starts the built app for the end-to-end suite on an empty database:
//   tsx e2e/start-server.ts <port> <database> <mock|none>
import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { inspect } from 'node:util'

const [port, database, model] = process.argv.slice(2)
if (!port || !database || !model) throw new Error('Give the port, the database and the model.')

for (const suffix of ['', '-wal', '-shm']) rmSync(database + suffix, { force: true })

// Every setting is given, blank ones included: a variable that is set wins over a `.env` file, so
// a key on the developer's computer never reaches these servers.
Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: port,
  DATABASE_PATH: database,
  SERVE_STATIC: '1',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  AI_PROVIDER: model === 'mock' ? 'mock' : '',
  AI_API_KEY: '',
  AI_MODEL: '',
  AI_BASE_URL: '',
  APP_ORIGINS: '',
})

// The `model-error` script makes the server log a failure. Say so on that line, so a reader of the
// log can tell it from a real one.
const logError = console.error.bind(console)
console.error = (...parts: unknown[]) => {
  const onPurpose = parts.some(
    (part) =>
      (part as { message?: unknown } | null)?.message ===
      'The scripted provider failed on purpose.',
  )
  if (!onPurpose) return logError(...parts)
  // One line, so that the mark stands next to everything that belongs to the failure.
  const text = parts.map((part) => inspect(part, { breakLength: Infinity })).join(' ')
  logError(`expected, a test causes this on purpose: ${text}`)
}

await import('../src/server/index.ts')
