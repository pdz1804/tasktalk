import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { ConfigError, loadConfig } from './config.ts'

// .env is read when it exists; real environment variables win over it.
if (existsSync('.env')) process.loadEnvFile('.env')

try {
  const config = loadConfig()
  serve({ fetch: createApp({ config }).fetch, port: config.port }, (info) => {
    console.log(`API listening on http://localhost:${info.port}`)
  })
} catch (error) {
  if (!(error instanceof ConfigError)) throw error
  console.error(`Cannot start: ${error.message}`)
  process.exit(1)
}
