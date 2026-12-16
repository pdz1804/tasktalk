// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUDGET, measureBundle } from '../../../scripts/check-bundle.ts'

const folders: string[] = []
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true })))

/** A build folder with an entry, its static import, the sign-in chunk and a part loaded later. */
function build(sizes: { entry: number; shared: number; signIn: number; later: number }) {
  const folder = mkdtempSync(join(tmpdir(), 'bundle-'))
  folders.push(folder)
  mkdirSync(join(folder, '.vite'))
  mkdirSync(join(folder, 'src/web/features/auth'), { recursive: true })
  writeFileSync(join(folder, 'src/web/features/auth/auth-page.tsx'), '')
  for (const [name, bytes] of Object.entries(sizes)) {
    writeFileSync(join(folder, `${name}.js`), 'x'.repeat(bytes))
  }
  writeFileSync(
    join(folder, '.vite', 'manifest.json'),
    JSON.stringify({
      'index.html': {
        file: 'entry.js',
        isEntry: true,
        imports: ['_shared.js'],
        dynamicImports: ['_later.js'],
      },
      '_shared.js': { file: 'shared.js', imports: ['index.html'] },
      'src/web/features/auth/auth-page.tsx': { file: 'signIn.js', imports: ['_shared.js'] },
      '_later.js': { file: 'later.js' },
    }),
  )
  return folder
}

const run = (folder: string) =>
  spawnSync(
    process.execPath,
    ['--import', 'tsx', resolve(process.cwd(), 'scripts/check-bundle.ts'), folder, folder],
    { encoding: 'utf8' },
  )

describe('bundle budget', () => {
  it('counts the entry, its static imports and the sign-in chunk, and nothing loaded later', () => {
    const folder = build({ entry: 10, shared: 20, signIn: 30, later: 40 })
    const report = measureBundle(folder, folder)
    expect(report.total).toBe(60)
    expect(report.chunks.find((chunk) => chunk.file === 'later.js')?.firstLoad).toBe(false)
  })

  it('passes a first load exactly at the budget, whatever is loaded later', () => {
    const result = run(build({ entry: BUDGET - 2, shared: 1, signIn: 1, later: BUDGET }))
    expect(result.status).toBe(0)
  })

  it('fails a first load over the budget', () => {
    const result = run(build({ entry: BUDGET - 1, shared: 1, signIn: 1, later: 1 }))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('1 bytes over its budget')
  })

  it('fails when the sign-in screen is not where it is counted from', () => {
    const folder = build({ entry: 1, shared: 1, signIn: 1, later: 1 })
    rmSync(join(folder, 'src/web/features/auth/auth-page.tsx'))
    const result = run(folder)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('The sign-in screen is not at')
  })

  it('never allows more than 430,000 bytes', () => {
    expect(BUDGET).toBeLessThanOrEqual(430_000)
  })
})
