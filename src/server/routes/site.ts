// Files are read here and not with `serveStatic` of `@hono/node-server`: with that module imported,
// `tsx watch` never starts the server when its stdin is a pipe, which is how `npm run dev` runs it
// (seen with Node 24.2.0 on Windows, which is older than `engines` allows).
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Hono } from 'hono'
import { getMimeType } from 'hono/utils/mime'

/** Where `npm run build` writes the web app, wherever the server is started from. */
export const WEB_BUILD_DIR = fileURLToPath(new URL('../../../dist', import.meta.url))

interface Api {
  fetch: (request: Request, env?: object) => Response | Promise<Response>
}

export interface WebAppOptions {
  buildDir?: string
  /** `SERVE_STATIC` is set: the operator expects a web app, so a missing build is worth a warning. */
  required?: boolean
  warn?: (message: string) => void
}

/** The path with its escapes resolved; a broken escape leaves it as it came. */
function decodePath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

const NO_SNIFF = { 'X-Content-Type-Options': 'nosniff' }

/** The file of the build at this URL path; undefined when there is none inside the build. */
async function readBuildFile(buildDir: string, path: string) {
  try {
    const file = resolve(buildDir, `.${path}`)
    // An encoded slash survives the URL parser, so `..` can still arrive here.
    if (!file.startsWith(buildDir + sep)) return undefined
    const body = new Uint8Array(await readFile(file))
    return { body, type: getMimeType(file) ?? 'application/octet-stream' }
  } catch {
    // Not a file or a folder.
    return undefined
  }
}

/**
 * Puts the built web app around the API, so one process serves both. Paths under `/api` go to the
 * API untouched; every other path is a file of the build, or `index.html` for the browser router.
 * Without a build the API is served alone.
 */
export function withWebApp(
  api: Api,
  {
    buildDir = WEB_BUILD_DIR,
    required = false,
    warn = (message) => console.warn(message),
  }: WebAppOptions = {},
): Api {
  const root = resolve(buildDir)
  const index = join(root, 'index.html')
  if (!existsSync(index)) {
    if (required) warn('SERVE_STATIC is set but there is no web build: run "npm run build".')
    return api
  }
  // The connection details travel in `env`: the rate limit of sign-in needs the caller's address.
  return new Hono()
    .all('/api', (c) => api.fetch(c.req.raw, c.env as object))
    .all('/api/*', (c) => api.fetch(c.req.raw, c.env as object))
    .get('*', async (c) => {
      const path = decodePath(new URL(c.req.url).pathname)
      // Dot files are never part of the web app, whatever the build folder happens to hold.
      const hidden = path.split(/[/\\]/).some((segment) => segment.startsWith('.'))
      const file = hidden ? undefined : await readBuildFile(root, path)
      if (file) return c.body(file.body, 200, { ...NO_SNIFF, 'Content-Type': file.type })
      // A missing asset is a stale or wrong address; the page in its place would be run as code.
      if (hidden || path.startsWith('/assets/')) return c.text('Not found', 404, NO_SNIFF)
      return c.html(await readFile(index, 'utf8'), 200, NO_SNIFF)
    })
}
