import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { openApp } from './app.ts'
import { ConfigError, loadConfig } from './config.ts'
import { withWebApp } from './routes/site.ts'

// .env is read when it exists; real environment variables win over it.
if (existsSync('.env')) process.loadEnvFile('.env')

try {
  const config = loadConfig()
  const { app } = openApp(config)
  const site = withWebApp(app, { required: Boolean(process.env.SERVE_STATIC?.trim()) })
  serve({ fetch: site.fetch, port: config.port }, (info) => {
    console.log(`API listening on http://localhost:${info.port}`)
  })
} catch (error) {
  if (!(error instanceof ConfigError)) throw error
  console.error(`Cannot start: ${error.message}`)
  process.exit(1)
}
