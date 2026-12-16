import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openApp } from '../../../src/server/app.ts'
import { withWebApp } from '../../../src/server/routes/site.ts'
import { closeDatabase } from '../../helpers/db.ts'
import { call, expectError, setup, signUp, testConfig } from './helpers.ts'

let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'tasktalk-start-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

describe('start on a database file', () => {
  it('creates the missing data folder and applies the migrations', async () => {
    const databasePath = join(folder, 'not', 'there', 'app.db')
    const { app, database } = openApp(testConfig({ DATABASE_PATH: databasePath }))
    expect(existsSync(databasePath)).toBe(true)
    await signUp(app, 'ann@example.com')
    closeDatabase(database)
  })

  it('keeps a session valid on a second app with the same file and secret', async () => {
    const config = testConfig({ DATABASE_PATH: join(folder, 'app.db') })
    const first = openApp(config)
    const { cookie } = await signUp(first.app, 'ann@example.com')
    closeDatabase(first.database)

    const second = openApp(config)
    const me = await call(second.app, 'GET', '/me', { cookie })
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ user: { email: 'ann@example.com' } })
    closeDatabase(second.database)
  })
})

describe('serving the web app', () => {
  const build = () => {
    mkdirSync(join(folder, 'assets'))
    writeFileSync(join(folder, 'index.html'), '<!doctype html><title>TaskTalk</title>')
    writeFileSync(join(folder, 'assets', 'main.js'), 'export {}')
  }

  it('serves files, falls back to index.html, and leaves /api to the API', async () => {
    build()
    const t = setup()
    const site = withWebApp(t.app, { buildDir: folder })
    const get = async (path: string) => site.fetch(new Request(`http://localhost${path}`))

    for (const path of ['/', '/inbox', '/projects/abc', '/apis']) {
      const page = await get(path)
      expect(page.status).toBe(200)
      expect(page.headers.get('content-type')).toContain('text/html')
      expect(await page.text()).toContain('TaskTalk')
    }
    const script = await get('/assets/main.js')
    expect(script.headers.get('content-type')).toContain('javascript')
    expect(await script.text()).toBe('export {}')

    expect(await (await get('/api/health')).json()).toEqual({ ok: true })
    await expectError(await get('/api/nothing'), 404, 'NOT_FOUND')
    await expectError(await get('/api'), 404, 'NOT_FOUND')
    closeDatabase(t.database)
  })

  it('answers 404 for a missing asset and for dot files, and forbids sniffing', async () => {
    build()
    writeFileSync(join(folder, '.env'), 'HIDDEN=1')
    mkdirSync(join(folder, '.well'))
    writeFileSync(join(folder, '.well', 'x.txt'), 'HIDDEN=2')
    const t = setup()
    const site = withWebApp(t.app, { buildDir: folder })
    const get = async (path: string) => site.fetch(new Request(`http://localhost${path}`))

    for (const path of ['/assets/gone.js', '/assets/', '/.env', '/%2eenv', '/.well/x.txt']) {
      const response = await get(path)
      expect(response.status, path).toBe(404)
      expect(await response.text()).not.toMatch(/HIDDEN|<title>/)
    }
    for (const path of ['/', '/inbox', '/assets/main.js', '/assets/gone.js']) {
      expect((await get(path)).headers.get('x-content-type-options'), path).toBe('nosniff')
    }
    closeDatabase(t.database)
  })

  it('never serves a file outside the build', async () => {
    build()
    const buildDir = join(folder, 'assets')
    writeFileSync(join(buildDir, 'index.html'), 'the page')
    const t = setup()
    const site = withWebApp(t.app, { buildDir })
    for (const path of ['/..%2findex.html', '/%2e%2e%2findex.html', '/..%5cindex.html', '/%']) {
      const response = await site.fetch(new Request(`http://localhost${path}`))
      expect(await response.text()).not.toContain('<title>TaskTalk</title>')
    }
    closeDatabase(t.database)
  })

  it('hands the connection details on to the API', async () => {
    build()
    const seen: unknown[] = []
    const site = withWebApp(
      {
        fetch: (_request, env) => {
          seen.push(env)
          return new Response('ok')
        },
      },
      { buildDir: folder },
    )
    const env = { incoming: { socket: { remoteAddress: '10.0.0.7' } } }
    await site.fetch(new Request('http://localhost/api/health'), env)
    expect(seen).toEqual([env])
  })

  it('serves the API alone without a build, and warns only when a build was asked for', () => {
    const api = { fetch: () => new Response() }
    const warnings: string[] = []
    const warn = (message: string) => warnings.push(message)
    expect(withWebApp(api, { buildDir: folder, warn })).toBe(api)
    expect(warnings).toEqual([])
    expect(withWebApp(api, { buildDir: folder, required: true, warn })).toBe(api)
    expect(warnings).toEqual([expect.stringContaining('npm run build')])
  })
})

async function freePort(): Promise<number> {
  const server = createServer().listen(0)
  await once(server, 'listening')
  const address = server.address()
  server.close()
  await once(server, 'close')
  return typeof address === 'object' && address ? address.port : 0
}

describe('the server process', () => {
  it('listens on PORT and creates the data folder', async () => {
    const port = await freePort()
    const databasePath = join(folder, 'data', 'app.db')
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
      cwd: fileURLToPath(new URL('../../..', import.meta.url)),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        DATABASE_PATH: databasePath,
        SESSION_SECRET: 's'.repeat(40),
      },
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    const exited = once(child, 'exit')
    try {
      await expect.poll(() => output, { timeout: 20_000 }).toContain(`localhost:${port}`)
      const health = await fetch(`http://localhost:${port}/api/health`)
      expect(await health.json()).toEqual({ ok: true })
      expect(existsSync(databasePath)).toBe(true)
    } finally {
      child.kill()
      await exited
    }
  }, 30_000)
})
