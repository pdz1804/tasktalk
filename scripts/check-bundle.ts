// Fails when the script a first visit must fetch grows past its budget: `npm run check:bundle`,
// after `npm run build`.
//
// The first load is the entry chunk, the chunks of the sign-in screen and everything either imports
// statically. Parts loaded with `import()` are listed but not counted. 1 KB is 1000 bytes.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The build fails above this: the measured first load plus a tenth, capped at 430,000. */
export const BUDGET = 430_000

const SIGN_IN_ROUTE = 'src/web/features/auth/auth-page.tsx'

interface ManifestChunk {
  file: string
  isEntry?: boolean
  imports?: string[]
}

export interface BundleReport {
  total: number
  chunks: { file: string; bytes: number; firstLoad: boolean }[]
}

/**
 * Reads the manifest of the build in `folder`, made from the sources in `root`, and adds up what the
 * first load fetches.
 */
export function measureBundle(folder: string, root: string): BundleReport {
  // A sign-in screen bundled into the entry has no manifest key of its own, so a renamed or moved
  // file would drop out of the count without a sign.
  if (!existsSync(join(root, SIGN_IN_ROUTE))) {
    throw new Error(
      `The sign-in screen is not at ${SIGN_IN_ROUTE}: update scripts/check-bundle.ts.`,
    )
  }
  const manifest = JSON.parse(
    readFileSync(join(folder, '.vite', 'manifest.json'), 'utf8'),
  ) as Record<string, ManifestChunk>

  const firstLoad = new Set<string>()
  const add = (key: string) => {
    const chunk = manifest[key]
    if (!chunk || firstLoad.has(key)) return
    firstLoad.add(key)
    chunk.imports?.forEach(add)
  }
  const entries = Object.keys(manifest).filter((key) => manifest[key]?.isEntry)
  if (entries.length === 0) throw new Error('The build manifest names no entry chunk.')
  entries.forEach(add)
  add(SIGN_IN_ROUTE)

  const chunks = Object.entries(manifest)
    .filter(([, chunk]) => chunk.file.endsWith('.js'))
    .map(([key, chunk]) => ({
      file: chunk.file,
      bytes: statSync(join(folder, chunk.file)).size,
      firstLoad: firstLoad.has(key),
    }))
    .sort((a, b) => Number(b.firstLoad) - Number(a.firstLoad) || b.bytes - a.bytes)
  const total = chunks.reduce((sum, chunk) => sum + (chunk.firstLoad ? chunk.bytes : 0), 0)
  return { total, chunks }
}

const invoked = process.argv[1]
if (invoked && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  const folder = process.argv[2] ?? fileURLToPath(new URL('../dist/', import.meta.url))
  const root = process.argv[3] ?? fileURLToPath(new URL('../', import.meta.url))
  const { total, chunks } = measureBundle(folder, root)
  for (const { file, bytes, firstLoad } of chunks) {
    console.log(`${firstLoad ? 'first' : 'later'}  ${String(bytes).padStart(7)}  ${file}`)
  }
  console.log(`First load: ${total} bytes of script. Budget: ${BUDGET}.`)
  if (total > BUDGET) {
    console.error(`The first load is ${total - BUDGET} bytes over its budget.`)
    process.exitCode = 1
  }
}
